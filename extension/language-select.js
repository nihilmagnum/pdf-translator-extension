import { UI_LANGUAGE } from "./localization.js";
import { TRANSLATABLE_LANGUAGES } from "./translation.js";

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
