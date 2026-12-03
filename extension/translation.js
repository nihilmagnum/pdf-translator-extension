import { PromiseCache } from "./promise-cache.js";

export const TranslatorAvailability = Object.freeze({
  READY: "ready",
  DOWNLOAD: "download",
  UNSUPPORTED: "unsupported",
});

export class LanguagePair {
  constructor({ source, target }) {
    this.source = source;
    this.target = target;
    Object.freeze(this);
  }

  get isSameLanguage() {
    return this.source === this.target;
  }

  async availability() {
    const status = await Translator.availability(this.#translatorOptions);
    if (status === "unavailable") {
      return TranslatorAvailability.UNSUPPORTED;
    }
    return status === "available" ? TranslatorAvailability.READY : TranslatorAvailability.DOWNLOAD;
  }

  createTranslator({ signal, onDownloadProgress }) {
    return Translator.create({
      ...this.#translatorOptions,
      signal,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => onDownloadProgress(event.loaded), { signal });
      },
    });
  }

  get #translatorOptions() {
    return { sourceLanguage: this.source, targetLanguage: this.target };
  }
}

export class TranslatedParagraph {
  constructor({ paragraph, translation }) {
    this.paragraph = paragraph;
    this.translation = translation;
    Object.freeze(this);
  }
}

export class TranslatedPage {
  constructor({ pageText, language, paragraphs }) {
    this.pageText = pageText;
    this.language = language;
    this.paragraphs = paragraphs;
    Object.freeze(this);
  }
}

/** Translation of a document for one language pair. */
export class DocumentTranslation {
  #documentText;
  #pair;
  #translator;
  #abortController = new AbortController();
  #pages = new PromiseCache((pageNumber) => this.#translatePage(pageNumber));
  #queue = [];
  #isTranslatingQueue = false;
  #focusPageNumber = 1;

  constructor({ documentText, pair, translator }) {
    this.#documentText = documentText;
    this.#pair = pair;
    this.#translator = translator;
  }

  static async start(documentText, pair, { signal, onDownloadProgress }) {
    const translator = await pair.createTranslator({ signal, onDownloadProgress });
    return new DocumentTranslation({ documentText, pair, translator });
  }

  get pair() {
    return this.#pair;
  }

  page(pageNumber) {
    return this.#pages.get(pageNumber);
  }

  /** The page being read: paragraphs of it and of the pages nearest to it are translated first. */
  focusOn(pageNumber) {
    this.#focusPageNumber = pageNumber;
  }

  stop() {
    this.#abortController.abort();
    this.#translator.destroy();
  }

  async #translatePage(pageNumber) {
    const pageText = await this.#documentText.page(pageNumber);
    const queuedPage = new QueuedPage(pageNumber, pageText.paragraphs);
    if (!queuedPage.isComplete) {
      this.#queue.push(queuedPage);
      this.#translateQueue();
    }
    return new TranslatedPage({
      pageText,
      language: this.#pair.target,
      paragraphs: await queuedPage.translatedParagraphs,
    });
  }

  async #translateQueue() {
    if (this.#isTranslatingQueue) {
      return;
    }
    this.#isTranslatingQueue = true;
    try {
      while (this.#queue.length > 0) {
        const queuedPage = this.#nearestQueuedPage();
        try {
          const { text } = queuedPage.nextParagraph;
          queuedPage.addTranslation(await this.#translator.translate(text, { signal: this.#abortController.signal }));
          if (queuedPage.isComplete) {
            this.#dequeue(queuedPage);
          }
        } catch (error) {
          this.#dequeue(queuedPage);
          queuedPage.fail(error);
        }
      }
    } finally {
      this.#isTranslatingQueue = false;
    }
  }

  #nearestQueuedPage() {
    const distance = (queuedPage) => Math.abs(queuedPage.pageNumber - this.#focusPageNumber);
    return this.#queue.reduce((nearest, queuedPage) => {
      return distance(queuedPage) < distance(nearest) ? queuedPage : nearest;
    });
  }

  #dequeue(queuedPage) {
    this.#queue.splice(this.#queue.indexOf(queuedPage), 1);
  }
}

/** A page in the translation queue. */
class QueuedPage {
  #paragraphs;
  #translatedParagraphs = [];
  #completion = Promise.withResolvers();

  constructor(pageNumber, paragraphs) {
    this.pageNumber = pageNumber;
    this.#paragraphs = paragraphs;
    if (this.isComplete) {
      this.#completion.resolve(this.#translatedParagraphs);
    }
  }

  get translatedParagraphs() {
    return this.#completion.promise;
  }

  get nextParagraph() {
    return this.#paragraphs[this.#translatedParagraphs.length];
  }

  get isComplete() {
    return this.#translatedParagraphs.length === this.#paragraphs.length;
  }

  addTranslation(translation) {
    this.#translatedParagraphs.push(new TranslatedParagraph({ paragraph: this.nextParagraph, translation }));
    if (this.isComplete) {
      this.#completion.resolve(this.#translatedParagraphs);
    }
  }

  fail(error) {
    this.#completion.reject(error);
  }
}

export class LanguageDetection {
  /** Language code of the text, or null if the language is unclear or can't be detected. */
  static async detect(text, { signal }) {
    if (!("LanguageDetector" in self) || await LanguageDetector.availability() === "unavailable") {
      return null;
    }
    let detector;
    try {
      detector = await LanguageDetector.create({ signal });
    } catch (error) {
      // The detection model isn't downloaded yet, and Chrome may not allow the download without a user action.
      if (error.name === "NotAllowedError") {
        return null;
      }
      throw error;
    }
    try {
      const [best] = await detector.detect(text, { signal });
      return best && best.detectedLanguage !== "und" ? best.detectedLanguage : null;
    } finally {
      detector.destroy();
    }
  }
}
