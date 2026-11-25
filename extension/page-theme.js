const DARK_PAGES_KEY = "darkPages";

/** Тёмное оформление страниц: по умолчанию как в системе, кнопка переключает его вручную. */
export class PageTheme {
  #root;
  #button;
  #systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  constructor({ root, button }) {
    this.#root = root;
    this.#button = button;
    this.#button.addEventListener("click", () => this.#toggle());
    this.#systemDark.addEventListener("change", () => this.#render());
    this.#render();
  }

  get isDark() {
    const chosen = localStorage.getItem(DARK_PAGES_KEY);
    return chosen === null ? this.#systemDark.matches : chosen === "true";
  }

  #toggle() {
    localStorage.setItem(DARK_PAGES_KEY, String(!this.isDark));
    this.#render();
  }

  #render() {
    const isDark = this.isDark;
    this.#root.classList.toggle("darkPages", isDark);
    this.#button.setAttribute("aria-pressed", String(isDark));
    this.#button.title = chrome.i18n.getMessage(isDark ? "lightPages" : "darkPages");
  }
}
