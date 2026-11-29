const VIEWER_URL = chrome.runtime.getURL("viewer.html");
const TRANSLATE_MENU_ITEM = "translate-pdf";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: TRANSLATE_MENU_ITEM,
    title: chrome.i18n.getMessage("translatePdf"),
    contexts: ["page", "frame", "selection"],
  });
});

chrome.action.onClicked.addListener((tab) => openTranslation(tab));

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === TRANSLATE_MENU_ITEM && tab) {
    openTranslation(tab, info.frameId);
  }
});

async function openTranslation(tab, clickedFrameId) {
  if (tab.url?.startsWith(VIEWER_URL)) {
    return;
  }
  const pdfUrl = await findPdf(tab.id, clickedFrameId);
  if (!pdfUrl) {
    await reportNoPdf(tab);
    return;
  }
  const viewerUrl = new URL(VIEWER_URL);
  viewerUrl.searchParams.set("file", pdfUrl);
  await chrome.tabs.update(tab.id, { url: viewerUrl.href });
}

/** Адрес PDF во фрейме, где открыли меню, во вкладке целиком или единственного PDF на странице. */
async function findPdf(tabId, clickedFrameId) {
  let frames;
  try {
    frames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => (document.contentType === "application/pdf" ? location.href : null),
    });
  } catch {
    // Chrome не пускает расширения на служебные страницы, а без доступа к файлам и на file://.
    return null;
  }
  const pdfFrames = frames.filter(({ result }) => result);
  // Меню поверх PDF во фрейме может прийти от внутреннего фрейма встроенного просмотрщика, куда расширение не пускают.
  const pdfFrame = pdfFrames.find(({ frameId }) => frameId === clickedFrameId)
    ?? pdfFrames.find(({ frameId }) => frameId === 0)
    ?? (pdfFrames.length === 1 ? pdfFrames[0] : null);
  return pdfFrame?.result ?? null;
}

async function reportNoPdf(tab) {
  const fileAccessNeeded = tab.url?.startsWith("file:") && !await chrome.extension.isAllowedFileSchemeAccess();
  await Promise.all([
    chrome.action.setBadgeText({ tabId: tab.id, text: "!" }),
    chrome.action.setTitle({
      tabId: tab.id,
      title: chrome.i18n.getMessage(fileAccessNeeded ? "allowFileAccess" : "noPdfOnPage"),
    }),
  ]);
}
