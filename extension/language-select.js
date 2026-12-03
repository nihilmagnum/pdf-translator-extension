// Languages that Chrome's built-in translator has models for.
const TRANSLATABLE_LANGUAGES = [
  "ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "hr", "hu", "id", "it", "ja",
  "kn", "ko", "lt", "mr", "nl", "no", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "ta", "te", "th", "tr", "uk",
  "vi", "zh", "zh-Hant",
];

import { UI_LANGUAGE } from "./localization.js";

/** Translation language for a browser locale, with the script where the translator has variants, like zh-Hant. */
export function translatableLanguage(locale) {
  const { language, script } = new Intl.Locale(locale).maximize();
  const languageWithScript = `${language}-${script}`;
  return TRANSLATABLE_LANGUAGES.includes(languageWithScript) ? languageWithScript : language;
}

/** Drop-down list of translation languages. */
export class LanguageSelect {
  static #names = new Intl.DisplayNames([UI_LANGUAGE], { type: "language" });

  #select;

  constructor(select) {
    this.#select = select;
    const options = TRANSLATABLE_LANGUAGES
      .map((code) => LanguageSelect.#option(code))
      .sort((left, right) => left.text.localeCompare(right.text, UI_LANGUAGE));
    this.#select.append(...options);
  }

  /** An empty string until a language is chosen. */
  get value() {
    return this.#select.value;
  }

  set value(code) {
    if (!code) {
      this.#select.value = "";
      return;
    }
    if (![...this.#select.options].some((option) => option.value === code)) {
      this.#select.append(LanguageSelect.#option(code));
    }
    this.#select.value = code;
  }

  onChange(listener) {
    this.#select.addEventListener("change", () => listener(this.value));
  }

  static #option(code) {
    const name = LanguageSelect.#names.of(code);
    return new Option(name.charAt(0).toLocaleUpperCase(UI_LANGUAGE) + name.slice(1), code);
  }
}
