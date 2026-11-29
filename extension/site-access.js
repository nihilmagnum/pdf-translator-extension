/** Доступ расширения к сайту, с которого открыт PDF: без него просмотрщик не может скачать файл. */
export class SiteAccess {
  #origins;

  constructor(url) {
    this.host = url.host;
    this.#origins = [SiteAccess.#originPattern(url)];
  }

  isGranted() {
    return chrome.permissions.contains({ origins: this.#origins });
  }

  /** Chrome показывает запрос разрешения только в ответ на действие пользователя. */
  request() {
    return chrome.permissions.request({ origins: this.#origins });
  }

  /** Шаблон без порта охватывает все порты хоста. */
  static #originPattern(url) {
    return url.protocol === "file:" ? "file:///*" : `${url.protocol}//${url.hostname}/*`;
  }
}

/** Просьба разрешить доступ к сайту, с кнопкой, в ответ на которую Chrome спросит разрешение. */
export class SiteAccessPrompt {
  #controls;

  constructor(controls) {
    this.#controls = controls;
  }

  /** Ждёт, пока доступ не будет разрешён. */
  async obtain(siteAccess) {
    if (await siteAccess.isGranted()) {
      return;
    }
    const { root, message, allow } = this.#controls;
    message.textContent = chrome.i18n.getMessage("siteAccessNeeded", siteAccess.host);
    root.hidden = false;
    const granted = Promise.withResolvers();
    const listening = new AbortController();
    allow.addEventListener("click", async () => {
      if (await siteAccess.request()) {
        granted.resolve();
      }
    }, { signal: listening.signal });
    await granted.promise;
    listening.abort();
    root.hidden = true;
  }
}
