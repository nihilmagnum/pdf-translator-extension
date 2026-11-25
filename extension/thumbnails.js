const THUMBNAIL_WIDTH = 108;

/** Список миниатюр страниц: рисует их по мере прокрутки и подсвечивает текущую страницу. */
export class ThumbnailList {
  #container;
  #pdfViewer;
  #pdfDocument = null;
  #thumbnails = [];
  #byElement = new Map();
  #current = null;
  #renderQueue = Promise.resolve();
  #observer;

  constructor(container, { pdfViewer, eventBus }) {
    this.#container = container;
    this.#pdfViewer = pdfViewer;
    this.#observer = new IntersectionObserver((entries) => this.#renderVisible(entries), {
      root: container,
      rootMargin: "300px 0px",
    });
    eventBus.on("pagechanging", ({ pageNumber }) => this.#highlight(pageNumber));
  }

  async setDocument(pdfDocument) {
    this.#pdfDocument = pdfDocument;
    // Размеры остальных страниц неизвестны до отрисовки, поэтому заглушки берут пропорции первой.
    const { width, height } = (await pdfDocument.getPage(1)).getViewport({ scale: 1 });
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
      const thumbnail = new Thumbnail(pageNumber, width / height, () => {
        this.#pdfViewer.currentPageNumber = pageNumber;
      });
      this.#thumbnails.push(thumbnail);
      this.#byElement.set(thumbnail.element, thumbnail);
      this.#container.append(thumbnail.element);
      this.#observer.observe(thumbnail.element);
    }
    this.#highlight(this.#pdfViewer.currentPageNumber);
  }

  #renderVisible(entries) {
    for (const entry of entries.filter((each) => each.isIntersecting)) {
      this.#observer.unobserve(entry.target);
      const thumbnail = this.#byElement.get(entry.target);
      // Миниатюры рисуются по одной, чтобы не отнимать воркер PDF.js у страниц просмотрщика.
      this.#renderQueue = this.#renderQueue
        .then(() => thumbnail.render(this.#pdfDocument))
        .catch((error) => console.error(error));
    }
  }

  #highlight(pageNumber) {
    if (this.#current) {
      this.#current.isCurrent = false;
    }
    this.#current = this.#thumbnails[pageNumber - 1] ?? null;
    if (this.#current) {
      this.#current.isCurrent = true;
      this.#current.element.scrollIntoView({ block: "nearest" });
    }
  }
}

class Thumbnail {
  #pageNumber;
  #image;

  constructor(pageNumber, aspectRatio, onSelect) {
    this.#pageNumber = pageNumber;
    this.element = document.createElement("button");
    this.element.type = "button";
    this.element.className = "thumbnail";
    this.element.title = chrome.i18n.getMessage("pageTitle", String(pageNumber));
    this.#image = document.createElement("img");
    this.#image.className = "thumbnailImage";
    this.#image.alt = "";
    this.#image.style.aspectRatio = String(aspectRatio);
    const label = document.createElement("span");
    label.className = "thumbnailLabel";
    label.textContent = String(pageNumber);
    this.element.append(this.#image, label);
    this.element.addEventListener("click", onSelect);
  }

  set isCurrent(isCurrent) {
    this.element.toggleAttribute("aria-current", isCurrent);
  }

  async render(pdfDocument) {
    const page = await pdfDocument.getPage(this.#pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (THUMBNAIL_WIDTH * window.devicePixelRatio) / width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    // Картинка вместо холста: сотни отрисованных холстов держали бы в памяти несжатые пиксели.
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    this.#image.src = URL.createObjectURL(blob);
    this.#image.style.aspectRatio = String(width / height);
  }
}
