/** Interface language: the browser language if _locales translates it, otherwise the manifest's default_locale. */
export const UI_LANGUAGE = chrome.i18n.getMessage("uiLanguage");

const LOCALIZED_ATTRIBUTES = ["title", "aria-label"];

/** Fills in interface strings for data-i18n elements and the data-i18n-title and data-i18n-aria-label attributes. */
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
