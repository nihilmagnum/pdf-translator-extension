/** Document outline from the PDF bookmarks. */
export class OutlineTree {
  #container;
  #linkService;

  constructor(container, linkService) {
    this.#container = container;
    this.#linkService = linkService;
  }

  /** false if the document has no bookmarks. */
  async setDocument(pdfDocument) {
    const outline = await pdfDocument.getOutline();
    if (!outline?.length) {
      return false;
    }
    this.#container.replaceChildren(this.#renderItems(outline));
    return true;
  }

  #renderItems(items) {
    const list = document.createElement("ul");
    for (const item of items) {
      const entry = document.createElement("li");
      entry.append(this.#renderTitle(item));
      if (item.items.length) {
        entry.append(this.#renderItems(item.items));
      }
      list.append(entry);
    }
    return list;
  }

  #renderTitle(item) {
    if (item.url) {
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = item.title;
      return link;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.title;
    button.disabled = !item.dest;
    button.addEventListener("click", () => this.#linkService.goToDestination(item.dest));
    return button;
  }
}
