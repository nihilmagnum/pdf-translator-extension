const MIN_FONT_FIT = 0.4;
const FONT_FIT_STEPS = 6;

/** Layer over a viewer page in which paragraphs are replaced with their translation. */
export class TranslationLayer {
  #element;
  #fittedWidth = 0;
  // Lines wrap differently at another scale, so the font size is fitted again for each page width.
  #resizeObserver = new ResizeObserver(() => this.#fitFonts());

  constructor(translatedPage) {
    this.#element = document.createElement("div");
    this.#element.className = "translationLayer";
    this.#element.lang = translatedPage.language;
    this.#element.dir = new Intl.Locale(translatedPage.language).getTextInfo().direction;
    this.#element.append(...translatedPage.paragraphs.map(
      (translatedParagraph) => TranslationLayer.#renderParagraph(translatedPage.pageText, translatedParagraph),
    ));
    this.#resizeObserver.observe(this.#element);
  }

  attachTo(pageElement) {
    if (this.#element.parentElement !== pageElement) {
      pageElement.append(this.#element);
    }
  }

  remove() {
    this.#resizeObserver.disconnect();
    this.#element.remove();
  }

  #fitFonts() {
    const width = this.#element.clientWidth;
    if (width === 0 || width === this.#fittedWidth) {
      return;
    }
    this.#fittedWidth = width;
    for (const paragraphElement of this.#element.children) {
      TranslationLayer.#fitFont(paragraphElement);
    }
  }

  /** Coordinates and font size are fractions of the page, so the layer scales with it. */
  static #renderParagraph(pageText, { paragraph, translation }) {
    const element = document.createElement("div");
    element.className = "translatedParagraph";
    element.classList.toggle("singleLine", paragraph.lineCount === 1);
    element.textContent = translation;
    const { box } = paragraph;
    Object.assign(element.style, {
      left: TranslationLayer.#percent(box.left, pageText.width),
      top: TranslationLayer.#percent(box.top, pageText.height),
      width: TranslationLayer.#percent(box.width, pageText.width),
      height: TranslationLayer.#percent(box.height, pageText.height),
      lineHeight: String(paragraph.lineHeight / paragraph.fontSize),
      fontFamily: paragraph.fontFamily,
    });
    element.style.setProperty("--font-size", String(paragraph.fontSize / pageText.width));
    return element;
  }

  /** A translation is usually longer: shrinks the font until the text fits the original paragraph's area. */
  static #fitFont(element) {
    element.style.removeProperty("--fit");
    if (!TranslationLayer.#overflows(element)) {
      return;
    }
    let fits = MIN_FONT_FIT;
    let overflows = 1;
    for (let step = 0; step < FONT_FIT_STEPS; step++) {
      const fit = (fits + overflows) / 2;
      element.style.setProperty("--fit", String(fit));
      if (TranslationLayer.#overflows(element)) {
        overflows = fit;
      } else {
        fits = fit;
      }
    }
    element.style.setProperty("--fit", String(fits));
  }

  static #overflows(element) {
    return element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1;
  }

  static #percent(value, total) {
    return `${(value / total) * 100}%`;
  }
}
