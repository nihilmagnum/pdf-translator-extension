/** Cache of async loads by key that forgets failed ones, so the next request retries them. */
export class PromiseCache {
  #load;
  #promises = new Map();

  constructor(load) {
    this.#load = load;
  }

  get(key) {
    if (!this.#promises.has(key)) {
      const promise = this.#load(key);
      this.#promises.set(key, promise);
      promise.catch(() => this.#promises.delete(key));
    }
    return this.#promises.get(key);
  }
}
