import { OutlineTree } from "./outline.js";
import { ThumbnailList } from "./thumbnails.js";

/** Sidebar with page thumbnails and the outline. */
export class Sidebar {
  #controls;
  #thumbnails;
  #outline;

  constructor(controls, { pdfViewer, linkService, eventBus }) {
    this.#controls = controls;
    this.#thumbnails = new ThumbnailList(controls.thumbnailsView, { pdfViewer, eventBus });
    this.#outline = new OutlineTree(controls.outlineView, linkService);
    controls.toggle.addEventListener("click", () => this.#toggle());
    controls.thumbnailsTab.addEventListener("click", () => this.#showView(controls.thumbnailsTab));
    controls.outlineTab.addEventListener("click", () => this.#showView(controls.outlineTab));
  }

  async setDocument(pdfDocument) {
    const [, hasOutline] = await Promise.all([
      this.#thumbnails.setDocument(pdfDocument),
      this.#outline.setDocument(pdfDocument),
    ]);
    this.#controls.outlineTab.hidden = !hasOutline;
  }

  #toggle() {
    const { root, toggle } = this.#controls;
    root.hidden = !root.hidden;
    toggle.setAttribute("aria-expanded", String(!root.hidden));
  }

  #showView(selectedTab) {
    const { thumbnailsTab, outlineTab, thumbnailsView, outlineView } = this.#controls;
    thumbnailsTab.setAttribute("aria-pressed", String(selectedTab === thumbnailsTab));
    outlineTab.setAttribute("aria-pressed", String(selectedTab === outlineTab));
    thumbnailsView.hidden = selectedTab !== thumbnailsTab;
    outlineView.hidden = selectedTab !== outlineTab;
  }
}
