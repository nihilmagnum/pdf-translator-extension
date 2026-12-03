import { PromiseCache } from "./promise-cache.js";

// Languages that Chrome's built-in translator has models for.
export const TRANSLATABLE_LANGUAGES = [
  "ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "hr", "hu", "id", "it", "ja",
  "kn", "ko", "lt", "mr", "nl", "no", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "ta", "te", "th", "tr", "uk",
  "vi", "zh", "zh-Hant",
];

/** Translation language for a browser locale, with the script where the translator has variants, like zh-Hant. */
export function translatableLanguage(locale) {
  const { language, script } = new Intl.Locale(locale).maximize();
  const languageWithScript = `${language}-${script}`;
  return TRANSLATABLE_LANGUAGES.includes(languageWithScript) ? languageWithScript : language;
}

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
