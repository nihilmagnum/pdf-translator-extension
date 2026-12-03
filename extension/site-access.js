/** The extension's access to the site the PDF comes from: without it the viewer can't download the file. */
export class SiteAccess {
  #origins;

  constructor(url) {
    this.host = url.host;
    this.#origins = [SiteAccess.#originPattern(url)];
  }

  isGranted() {
    return chrome.permissions.contains({ origins: this.#origins });
  }

  /** Chrome shows the permission prompt only in response to a user action. */
  request() {
    return chrome.permissions.request({ origins: this.#origins });
  }

  /** A pattern without a port covers all ports of the host. */
  static #originPattern(url) {
    return url.protocol === "file:" ? "file:///*" : `${url.protocol}//${url.hostname}/*`;
  }
}

/** A request to allow access to the site, with a button that makes Chrome ask for the permission. */
export class SiteAccessPrompt {
  #controls;

  constructor(controls) {
    this.#controls = controls;
  }

  /** Waits until access is granted. */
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
