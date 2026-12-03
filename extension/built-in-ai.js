import { TranslatorAvailability } from "./translation.js";

export class TranslatorLibraryDownloadingError extends Error {
  constructor() {
    super("The translator library is still downloading");
    this.name = "TranslatorLibraryDownloadingError";
  }
}

/** Chrome's built-in on-device translator. */
export class BuiltInTranslator {
  static async availability(pair) {
    const status = await Translator.availability(BuiltInTranslator.#options(pair));
    if (status === "unavailable") {
      return TranslatorAvailability.UNSUPPORTED;
    }
    return status === "available" ? TranslatorAvailability.READY : TranslatorAvailability.DOWNLOAD;
  }

  static async create(pair, { signal, onDownloadProgress }) {
    try {
      return await Translator.create({
        ...BuiltInTranslator.#options(pair),
        signal,
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", (event) => onDownloadProgress(event.loaded), { signal });
        },
      });
    } catch (error) {
      // On first use Chrome downloads the translator library in the background and can't create a translator before.
      throw error.name === "NotSupportedError" ? new TranslatorLibraryDownloadingError() : error;
    }
  }

  static #options(pair) {
    return { sourceLanguage: pair.source, targetLanguage: pair.target };
  }
}

/** Chrome's built-in on-device language detector. */
export class BuiltInLanguageDetector {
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
