import { getPdfFilenameFromUrl } from "./vendor/pdfjs/pdf.min.mjs";
import { DownloadManager } from "./vendor/pdfjs/pdf_viewer.mjs";

const MIN_ZOOM_PERCENT = 25;
const MAX_ZOOM_PERCENT = 500;
const FIT_PAGE = "page-fit";
const FIT_WIDTH = "page-width";
const FITTING_SCALES = new Set(["auto", FIT_PAGE, FIT_WIDTH]);

/** Панель просмотрщика: номер страницы, масштаб и скачивание. */
export class ViewerToolbar {
  #controls;
  #pdfViewer;
  #downloadManager = new DownloadManager();
  #pdfDocument = null;
  #url = null;

  constructor(controls, { pdfViewer, eventBus }) {
    this.#controls = controls;
    this.#pdfViewer = pdfViewer;

    eventBus.on("pagesinit", () => {
      this.#pdfViewer.currentScaleValue = "auto";
    });
    eventBus.on("pagechanging", ({ pageNumber }) => {
      controls.pageNumber.value = String(pageNumber);
    });
    eventBus.on("scalechanging", ({ scale, presetValue }) => this.#renderScale(scale, presetValue));
    // Подогнанный масштаб пересчитывается и при изменении окна, и при открытии боковой панели.
    new ResizeObserver(() => this.#refit()).observe(controls.viewerContainer);

    controls.pageNumber.addEventListener("change", () => this.#goToTypedPage());
    controls.zoomValue.addEventListener("change", () => this.#zoomToTypedValue());
    controls.zoomIn.addEventListener("click", () => this.#pdfViewer.increaseScale());
    controls.zoomOut.addEventListener("click", () => this.#pdfViewer.decreaseScale());
    controls.fit.addEventListener("click", () => this.#toggleFit());
    controls.download.addEventListener("click", () => this.#download());
  }

  setDocument(pdfDocument, url) {
    this.#pdfDocument = pdfDocument;
    this.#url = url;
    this.#controls.pageCount.textContent = String(pdfDocument.numPages);
    this.#controls.navigation.disabled = false;
    this.#controls.download.disabled = false;
  }

  #goToTypedPage() {
    const pageNumber = Number.parseInt(this.#controls.pageNumber.value, 10);
    if (pageNumber >= 1 && pageNumber <= this.#pdfViewer.pagesCount) {
      this.#pdfViewer.currentPageNumber = pageNumber;
    }
    this.#controls.pageNumber.value = String(this.#pdfViewer.currentPageNumber);
  }

  #zoomToTypedValue() {
    const percent = Number.parseInt(this.#controls.zoomValue.value, 10);
    if (Number.isNaN(percent)) {
      this.#renderScale(this.#pdfViewer.currentScale, this.#pdfViewer.currentScaleValue);
      return;
    }
    this.#pdfViewer.currentScale = Math.min(Math.max(percent, MIN_ZOOM_PERCENT), MAX_ZOOM_PERCENT) / 100;
  }

  #toggleFit() {
    this.#pdfViewer.currentScaleValue = this.#pdfViewer.currentScaleValue === FIT_PAGE ? FIT_WIDTH : FIT_PAGE;
  }

  #refit() {
    const scaleValue = this.#pdfViewer.currentScaleValue;
    if (FITTING_SCALES.has(scaleValue)) {
      this.#pdfViewer.currentScaleValue = scaleValue;
    }
  }

  #renderScale(scale, presetValue) {
    const fitsPage = presetValue === FIT_PAGE;
    this.#controls.zoomValue.value = `${Math.round(scale * 100)}%`;
    this.#controls.fit.classList.toggle("fitsPage", fitsPage);
    this.#controls.fit.title = chrome.i18n.getMessage(fitsPage ? "fitWidth" : "fitPage");
  }

  async #download() {
    const data = await this.#pdfDocument.getData();
    this.#downloadManager.download(data, this.#url, getPdfFilenameFromUrl(this.#url));
  }
}
