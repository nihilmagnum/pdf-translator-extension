import { readFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";

const API_URL = "https://chromewebstore.googleapis.com";
const UPLOAD_CHECK_INTERVAL_MS = 5_000;
const UPLOAD_CHECKS = 60;

/** An extension in the Chrome Web Store, updated through API v2. */
class ChromeWebStoreItem {
  #name;
  #accessToken;

  constructor({ publisherId, extensionId, accessToken }) {
    this.#name = `publishers/${publisherId}/items/${extensionId}`;
    this.#accessToken = accessToken;
  }

  /** Uploads a new version; the store may still process the package after responding, so its status is polled. */
  async upload(packageData) {
    let { uploadState } = await this.#request("POST", `${API_URL}/upload/v2/${this.#name}:upload`, {
      body: packageData,
      contentType: "application/zip",
    });
    for (let check = 0; uploadState === "IN_PROGRESS" && check < UPLOAD_CHECKS; check++) {
      await setTimeout(UPLOAD_CHECK_INTERVAL_MS);
      ({ lastAsyncUploadState: uploadState } = await this.#request("GET", `${API_URL}/v2/${this.#name}:fetchStatus`));
    }
    if (uploadState !== "SUCCEEDED") {
      throw new Error(`Upload finished with state ${uploadState}`);
    }
  }

  /** Submits the uploaded version for review; once it passes, the store publishes it. */
  async publish() {
    const { state } = await this.#request("POST", `${API_URL}/v2/${this.#name}:publish`);
    return state;
  }

  async #request(method, url, { body, contentType } = {}) {
    const headers = { Authorization: `Bearer ${this.#accessToken}` };
    if (contentType) {
      headers["Content-Type"] = contentType;
    }
    const response = await fetch(url, { method, headers, body });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${method} ${url} failed with ${response.status}: ${text}`);
    }
    return JSON.parse(text);
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return value;
}

const [packagePath] = process.argv.slice(2);
const item = new ChromeWebStoreItem({
  publisherId: requiredEnv("CWS_PUBLISHER_ID"),
  extensionId: requiredEnv("CWS_EXTENSION_ID"),
  accessToken: requiredEnv("CWS_ACCESS_TOKEN"),
});
await item.upload(await readFile(packagePath));
console.log(`Submitted for review, state: ${await item.publish()}`);
