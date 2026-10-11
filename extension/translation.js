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
        monitor.addEventListener("downloadprogress", (event) => onDownloadProgress(event.loaded));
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

/** Перевод документа на одну пару языков. */
export class DocumentTranslation {
  #documentText;
  #pair;
  #translator;
  #abortController;
  #pages = new Map();

  constructor({ documentText, pair, translator, abortController }) {
    this.#documentText = documentText;
    this.#pair = pair;
    this.#translator = translator;
    this.#abortController = abortController;
  }

  static async start(documentText, pair, { onDownloadProgress }) {
    const abortController = new AbortController();
    const translator = await pair.createTranslator({ signal: abortController.signal, onDownloadProgress });
    return new DocumentTranslation({ documentText, pair, translator, abortController });
  }

  get pair() {
    return this.#pair;
  }

  page(pageNumber) {
    if (!this.#pages.has(pageNumber)) {
      this.#pages.set(pageNumber, this.#translatePage(pageNumber));
    }
    return this.#pages.get(pageNumber);
  }

  stop() {
    this.#abortController.abort();
    this.#translator.destroy();
  }

  async #translatePage(pageNumber) {
    const pageText = await this.#documentText.page(pageNumber);
    const paragraphs = [];
    for (const paragraph of pageText.paragraphs) {
      const translation = await this.#translator.translate(paragraph.text, { signal: this.#abortController.signal });
      paragraphs.push(new TranslatedParagraph({ paragraph, translation }));
    }
    return new TranslatedPage({ pageText, language: this.#pair.target, paragraphs });
  }
}

export class LanguageDetection {
  /** Код языка текста или null, если язык неясен либо определить его нельзя. */
  static async detect(text) {
    if (!("LanguageDetector" in self) || await LanguageDetector.availability() === "unavailable") {
      return null;
    }
    let detector;
    try {
      detector = await LanguageDetector.create();
    } catch (error) {
      // Модель определения ещё не скачана, а качать её без действия пользователя Chrome может не разрешить.
      if (error.name === "NotAllowedError") {
        return null;
      }
      throw error;
    }
    try {
      const [best] = await detector.detect(text);
      return best && best.detectedLanguage !== "und" ? best.detectedLanguage : null;
    } finally {
      detector.destroy();
    }
  }
}
