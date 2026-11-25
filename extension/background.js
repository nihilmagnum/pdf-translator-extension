const VIEWER_URL = chrome.runtime.getURL("viewer.html");
const TRANSLATE_MENU_ITEM = "translate-pdf";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: TRANSLATE_MENU_ITEM,
    title: chrome.i18n.getMessage("translatePdf"),
    contexts: ["page", "frame", "selection"],
  });
});

chrome.action.onClicked.addListener(openTranslation);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === TRANSLATE_MENU_ITEM) {
    openTranslation(tab);
  }
});

function openTranslation(tab) {
  if (!tab?.url || tab.url.startsWith(VIEWER_URL)) {
    return;
  }
  const viewerUrl = new URL(VIEWER_URL);
  viewerUrl.searchParams.set("file", tab.url);
  chrome.tabs.update(tab.id, { url: viewerUrl.href });
}
