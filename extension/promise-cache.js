/** Кэш асинхронных загрузок по ключу, который забывает неудачные, чтобы следующий запрос их повторил. */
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
