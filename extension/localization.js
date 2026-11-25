/** Язык интерфейса: язык браузера, если для него есть перевод в _locales, иначе default_locale из манифеста. */
export const UI_LANGUAGE = chrome.i18n.getMessage("uiLanguage");

const LOCALIZED_ATTRIBUTES = ["title", "aria-label"];

/** Подставляет строки интерфейса в текст элементов с data-i18n и в атрибуты по data-i18n-title и data-i18n-aria-label. */
export function localizeDocument(document) {
  document.documentElement.lang = UI_LANGUAGE;
  for (const element of document.querySelectorAll("[data-i18n]")) {
    element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
  }
  for (const attribute of LOCALIZED_ATTRIBUTES) {
    for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      element.setAttribute(attribute, chrome.i18n.getMessage(element.getAttribute(`data-i18n-${attribute}`)));
    }
  }
}
