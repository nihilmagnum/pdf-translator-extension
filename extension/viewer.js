import { getDocument, getPdfFilenameFromUrl, GlobalWorkerOptions, PasswordResponses } from "./vendor/pdfjs/pdf.min.mjs";
import { EventBus, PDFLinkService, PDFViewer, RenderingStates } from "./vendor/pdfjs/pdf_viewer.mjs";
import { BuiltInLanguageDetector, BuiltInTranslator, TranslatorLibraryDownloadingError } from "./built-in-ai.js";
import { ImageRegions } from "./image-regions.js";
import { LanguageSelect } from "./language-select.js";
import { localizeDocument } from "./localization.js";
import { DocumentText } from "./page-text.js";
import { PageTheme } from "./page-theme.js";
import { PasswordDialog } from "./password-dialog.js";
import { Sidebar } from "./sidebar.js";
import { SiteAccess, SiteAccessPrompt } from "./site-access.js";
import { TranslationLayer } from "./translation-layer.js";
import { DocumentTranslation, LanguagePair, translatableLanguage, TranslatorAvailability } from "./translation.js";
import { ViewerToolbar } from "./viewer-toolbar.js";

const PDFJS_URL = new URL("vendor/pdfjs/", import.meta.url);
const TARGET_LANGUAGE_KEY = "targetLanguage";

GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", PDFJS_URL).href;

class PasswordNotEnteredError extends Error {
  constructor() {
    super("The password was not entered");
    this.name = "PasswordNotEnteredError";
  }
}

class PdfTranslatorViewer {
  #controls = PdfTranslatorViewer.#findControls();
  #eventBus = new EventBus();
  #linkService = new PDFLinkService({ eventBus: this.#eventBus });
  #pdfViewer = new PDFViewer({
    container: this.#controls.container,
    eventBus: this.#eventBus,
    linkService: this.#linkService,
    // Tracks where images are on the page, which lets dark pages keep images in their original colors.
    imagesRightClickMinSize: 0,
  });
  #toolbar = new ViewerToolbar(this.#controls.toolbar, { pdfViewer: this.#pdfViewer, eventBus: this.#eventBus });
  #sidebar = new Sidebar(this.#controls.sidebar, {
    pdfViewer: this.#pdfViewer,
    linkService: this.#linkService,
    eventBus: this.#eventBus,
  });
  #sourceLanguage = new LanguageSelect(this.#controls.sourceLanguage);
  #targetLanguage = new LanguageSelect(this.#controls.targetLanguage);
  #passwordDialog = new PasswordDialog(this.#controls.passwordDialog);
  #siteAccessPrompt = new SiteAccessPrompt(this.#controls.siteAccess);
  #documentText = null;
  #translationPreparation = null;
  #translation = null;
  #layers = new Map();
  #pendingPages = 0;
  #failedPages = new Map();
  #showsTranslation = false;

  constructor() {
    this.#linkService.setViewer(this.#pdfViewer);
    new PageTheme({ root: document.body, button: this.#controls.pageTheme });
    this.#targetLanguage.value = PdfTranslatorViewer.#preferredTargetLanguage();

    this.#eventBus.on("pagerendered", ({ source, pageNumber, isDetailView }) => {
      if (!isDetailView) {
        ImageRegions.attachTo(source);
        this.#reportFailures(this.#showPageTranslation(pageNumber));
      }
    });
    this.#eventBus.on("pagechanging", ({ pageNumber }) => this.#translation?.focusOn(pageNumber));

    this.#controls.showOriginal.addEventListener("click", () => this.#showOriginal());
    this.#controls.showTranslation.addEventListener("click", () => this.#reportFailures(this.#showTranslation()));
    this.#sourceLanguage.onChange(() => this.#reportFailures(this.#changeLanguages()));
    this.#targetLanguage.onChange((code) => {
      localStorage.setItem(TARGET_LANGUAGE_KEY, code);
      this.#reportFailures(this.#changeLanguages());
    });
  }

  async open(file) {
    try {
      const url = new URL(file);
      // The viewer downloads the PDF again, which needs access to the site it comes from.
      await this.#siteAccessPrompt.obtain(new SiteAccess(url));
      this.#setStatus(chrome.i18n.getMessage("loadingPdf"));
      await this.#load(url.href);
    } catch (error) {
      if (error instanceof PasswordNotEnteredError) {
        this.#setStatus(chrome.i18n.getMessage("passwordNotEntered"));
        return;
      }
      console.error(error);
      this.#setStatus(chrome.i18n.getMessage("openFailed", error.message));
      return;
    }
    this.#setStatus("");
    this.#reportFailures(this.#translateDocument());
  }

  async #load(url) {
    const pdfDocument = await this.#loadDocument(url);
    const { info, contentDispositionFilename } = await pdfDocument.getMetadata();
    const filename = contentDispositionFilename || getPdfFilenameFromUrl(url);
    this.#pdfViewer.setDocument(pdfDocument);
    this.#linkService.setDocument(pdfDocument);
    this.#toolbar.setDocument(pdfDocument, { url, filename });
    this.#sidebar.setDocument(pdfDocument).catch((error) => console.error(error));
    this.#documentText = new DocumentText(pdfDocument);
    document.title = info?.Title?.trim() || filename;
    this.#controls.title.textContent = document.title;
  }

  async #loadDocument(url) {
    const loadingTask = getDocument({
      url,
      withCredentials: true,
      cMapUrl: new URL("cmaps/", PDFJS_URL).href,
      iccUrl: new URL("iccs/", PDFJS_URL).href,
      standardFontDataUrl: new URL("standard_fonts/", PDFJS_URL).href,
      wasmUrl: new URL("wasm/", PDFJS_URL).href,
      // Keeps the names of fonts, by which page text tells formulas from prose.
      fontExtraProperties: true,
    });
    let passwordNotEntered = false;
    loadingTask.onPassword = async (updatePassword, reason) => {
      const message = reason === PasswordResponses.INCORRECT_PASSWORD ? "wrongPassword" : "enterPassword";
      const password = await this.#passwordDialog.ask(chrome.i18n.getMessage(message));
      if (password === null) {
        passwordNotEntered = true;
        loadingTask.destroy();
      } else {
        updatePassword(password);
      }
    };
    try {
      return await loadingTask.promise;
    } catch (error) {
      throw passwordNotEntered ? new PasswordNotEnteredError() : error;
    }
  }

  async #translateDocument() {
    const sample = await this.#documentText.languageSample();
    if (!sample) {
      this.#setStatus(chrome.i18n.getMessage("noTextLayer"));
      return;
    }
    this.#controls.translationControls.disabled = false;
    await this.#showTranslation();
  }

  async #showTranslation() {
    this.#showsTranslation = true;
    this.#renderMode();
    if (!this.#translation && !this.#translationPreparation) {
      await this.#startTranslation();
    }
  }

  #showOriginal() {
    this.#showsTranslation = false;
    this.#renderMode();
  }

  async #changeLanguages() {
    this.#translationPreparation?.abort();
    this.#translationPreparation = null;
    this.#stopTranslation();
    await this.#showTranslation();
  }

  async #startTranslation() {
    const preparation = new AbortController();
    this.#translationPreparation = preparation;
    let translation;
    try {
      translation = await this.#prepareTranslation(preparation.signal);
    } finally {
      if (this.#translationPreparation === preparation) {
        this.#translationPreparation = null;
      }
    }
    if (!translation) {
      return;
    }
    translation.focusOn(this.#pdfViewer.currentPageNumber);
    this.#translation = translation;
    this.#renderProgress();
    for (let index = 0; index < this.#pdfViewer.pagesCount; index++) {
      if (this.#pdfViewer.getPageView(index).renderingState === RenderingStates.FINISHED) {
        this.#reportFailures(this.#showPageTranslation(index + 1));
      }
    }
  }

  /** Translation for the selected languages, or null if there can be none: the reason is already shown then. */
  async #prepareTranslation(signal) {
    // Chrome downloads models only in response to a user action, which lasts a few seconds.
    const userActivated = navigator.userActivation.isActive;
    if (!this.#sourceLanguage.value) {
      this.#setStatus(chrome.i18n.getMessage("detectingLanguage"));
      const sample = await this.#documentText.languageSample();
      const detectedLanguage = await BuiltInLanguageDetector.detect(sample, { signal });
      signal.throwIfAborted();
      this.#sourceLanguage.value = detectedLanguage;
    }
    const pair = this.#selectedPair;
    if (!pair.source) {
      this.#declineTranslation(chrome.i18n.getMessage(userActivated ? "detectionFailed" : "clickToDetectLanguage"));
      return null;
    }
    if (pair.isSameLanguage) {
      this.#declineTranslation(chrome.i18n.getMessage("alreadyInTargetLanguage"));
      return null;
    }
    const availability = await BuiltInTranslator.availability(pair);
    signal.throwIfAborted();
    if (availability === TranslatorAvailability.UNSUPPORTED) {
      this.#declineTranslation(chrome.i18n.getMessage("pairUnsupported"));
      return null;
    }
    if (availability === TranslatorAvailability.DOWNLOAD && !navigator.userActivation.isActive) {
      this.#declineTranslation(chrome.i18n.getMessage("clickToDownloadModel"));
      return null;
    }

    this.#setStatus(chrome.i18n.getMessage("preparingTranslator"));
    let translator;
    try {
      translator = await BuiltInTranslator.create(pair, {
        signal,
        onDownloadProgress: (loaded) => {
          this.#setStatus(chrome.i18n.getMessage("downloadingModel", String(Math.round(loaded * 100))));
        },
      });
    } catch (error) {
      if (error instanceof TranslatorLibraryDownloadingError) {
        this.#declineTranslation(chrome.i18n.getMessage("translatorStillDownloading"));
        return null;
      }
      throw error;
    }
    return new DocumentTranslation({ documentText: this.#documentText, pair, translator });
  }

  #stopTranslation() {
    this.#translation?.stop();
    this.#translation = null;
    this.#failedPages.clear();
    for (const layer of this.#layers.values()) {
      layer.remove();
    }
    this.#layers.clear();
  }

  async #showPageTranslation(pageNumber) {
    const translation = this.#translation;
    if (!translation) {
      return;
    }
    this.#pendingPages++;
    this.#renderProgress();
    try {
      const translatedPage = await translation.page(pageNumber);
      if (translation !== this.#translation) {
        return;
      }
      this.#failedPages.delete(pageNumber);
      if (!this.#layers.has(pageNumber)) {
        this.#layers.set(pageNumber, new TranslationLayer(translatedPage));
      }
      this.#layers.get(pageNumber).attachTo(this.#pdfViewer.getPageView(pageNumber - 1).div);
    } catch (error) {
      if (translation !== this.#translation) {
        return;
      }
      console.error(error);
      this.#failedPages.set(pageNumber, error);
    } finally {
      this.#pendingPages--;
      this.#renderProgress();
    }
  }

  #declineTranslation(message) {
    this.#showsTranslation = false;
    this.#renderMode();
    this.#setStatus(message);
  }

  #renderMode() {
    this.#controls.container.classList.toggle("showsOriginal", !this.#showsTranslation);
    this.#controls.showOriginal.setAttribute("aria-pressed", String(!this.#showsTranslation));
    this.#controls.showTranslation.setAttribute("aria-pressed", String(this.#showsTranslation));
  }

  #renderProgress() {
    if (!this.#translation) {
      return;
    }
    if (this.#pendingPages > 0) {
      this.#setStatus(chrome.i18n.getMessage("translating"));
      return;
    }
    const [failure] = this.#failedPages.values();
    this.#setStatus(failure ? chrome.i18n.getMessage("translationFailed", failure.message) : "");
  }

  #setStatus(message) {
    this.#controls.status.textContent = message;
  }

  #reportFailures(promise) {
    promise.catch((error) => {
      if (error.name === "AbortError") {
        return;
      }
      console.error(error);
      this.#setStatus(chrome.i18n.getMessage("translationFailed", error.message));
    });
  }

  get #selectedPair() {
    return new LanguagePair({ source: this.#sourceLanguage.value, target: this.#targetLanguage.value });
  }

  static #findControls() {
    const byId = (id) => document.getElementById(id);
    const container = byId("viewer-container");
    return {
      container,
      title: byId("title"),
      status: byId("status"),
      translationControls: byId("translation-controls"),
      sourceLanguage: byId("source-language"),
      targetLanguage: byId("target-language"),
      showOriginal: byId("show-original"),
      showTranslation: byId("show-translation"),
      pageTheme: byId("page-theme"),
      passwordDialog: {
        dialog: byId("password-dialog"),
        prompt: byId("password-prompt"),
        input: byId("password"),
      },
      siteAccess: {
        root: byId("site-access"),
        message: byId("site-access-message"),
        allow: byId("site-access-allow"),
      },
      toolbar: {
        viewerContainer: container,
        navigation: byId("navigation"),
        pageNumber: byId("page-number"),
        pageCount: byId("page-count"),
        zoomOut: byId("zoom-out"),
        zoomValue: byId("zoom-value"),
        zoomIn: byId("zoom-in"),
        fit: byId("fit"),
        download: byId("download"),
      },
      sidebar: {
        root: byId("sidebar"),
        toggle: byId("sidebar-toggle"),
        thumbnailsTab: byId("thumbnails-tab"),
        outlineTab: byId("outline-tab"),
        thumbnailsView: byId("thumbnails"),
        outlineView: byId("outline"),
      },
    };
  }

  static #preferredTargetLanguage() {
    return localStorage.getItem(TARGET_LANGUAGE_KEY) ?? translatableLanguage(navigator.language);
  }
}

localizeDocument(document);
new PdfTranslatorViewer().open(new URLSearchParams(location.search).get("file"));
