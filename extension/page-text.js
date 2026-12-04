import { PromiseCache } from "./promise-cache.js";
import { AnnotationMode, OPS, Util } from "./vendor/pdfjs/pdf.min.mjs";

const DEFAULT_ASCENT = 0.8;
const SINGLE_LINE_HEIGHT = 1.2;
// Gaps between runs, in em. pdf.js itself puts a space into gaps up to 0.6 em and splits text into runs at wider ones.
const MIN_WORD_GAP = 0.15;
const MAX_WORD_GAP = 0.6;
const MAX_LINE_GAP = 1.5;
// Lines above and below that show whether a gap continues: at most three font sizes away vertically.
const MAX_NEIGHBOR_DISTANCE = 3;
// How far left of the previous lines, in font sizes, a paragraph line may start, as after an indent.
const MAX_INDENT = 3;
// Glyphs stick out beyond the advance widths a line is measured by.
const GLYPH_OVERHANG = 0.1;
const LANGUAGE_SAMPLE_PAGES = 5;
const LANGUAGE_SAMPLE_LENGTH = 2000;
// A word is three or more letters in a row. Letters fused with digits or math letters (𝑥, 𝜃), as in m2c2,
// v0 or sin𝑥, are notation, not words. So is a name right before a parenthesis, as in softmax(x).
const WORD = /(?<![\p{L}\p{N}])[\p{L}--[\u{1D400}-\u{1D7FF}]]{3,}(?![\p{L}\p{N}\(])/gv;
const MATH_FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan",
  "log", "exp", "lim", "sup", "inf", "max", "min", "arg", "det", "dim", "ker", "deg", "gcd", "lcm", "mod",
]);
// Share of a paragraph's characters that words must take up for it to be text rather than a formula.
const MIN_PROSE_SHARE = 0.5;
// Notation like TKR or GeV has three letters too, so text must have at least one longer word.
const MIN_LONG_WORD = 4;
// Fonts of math letters: Computer Modern math italic and OpenType math fonts like Cambria Math or STIX Two Math.
// The name may start with the tag of a font subset, as in LICAEO+CMMI10.
const MATH_FONT = /^([A-Z]{6}\+)?CMMI|Math/u;
// TeX's math extension font of big operators, radicals and delimiters.
const MATH_EXTENSION_FONT = /^([A-Z]{6}\+)?CMEX/u;
// pdf.js gives a glyph of the math extension font that the PDF leaves without Unicode as the character of its code,
// like P for ∑. The font has no letters, so a letter in it always stands for one of these symbols.
const MATH_EXTENSION_SYMBOLS = characterMap("FGHIJKLMNOPQRSTUVWXYZapqrst", "⨆⨆∮∮⨀⨀⨁⨁⨂⨂∑∏∫⋃⋂⨄⋀⋁∑∏∫∐√√√√√");
// A script is set in a smaller font than the line and raised or lowered from its baseline, both in font sizes.
const MAX_SCRIPT_SIZE = 0.85;
const MIN_SCRIPT_SHIFT = 0.1;
// How far a radical sign or a part of a fraction may stand from the baseline of the run before it, in font sizes.
const MAX_MATH_SHIFT = 0.9;
// The shorter of a fraction's numerator and denominator is centered on the longer one, so it starts at least this
// many font sizes away from it.
const MIN_FRACTION_OFFSET = 0.3;
// A part of a fraction with several terms, like a + b, goes in parentheses.
const COMPOUND_FRACTION_PART = /[\s+\-−=·×/]/u;
// Lines of a paragraph follow one another at least and at most this many font sizes apart.
const MIN_LINE_STEP = 0.8;
const MAX_LINE_STEP = 2;
const CLOSING_PUNCTUATION = /^[.,;:)\]]/u;
const SOFT_HYPHEN = "\u00AD";
const HYPHENATED_END = /\p{L}[-\u00AD]$/u;
const WORD_BEFORE_HYPHENATED_END = /(\p{L}[\p{L}-]*)[-\u00AD]$/u;
const WORD_START = /^\p{L}[\p{L}-]*/u;
const HYPHENATED_WORD = /\p{L}+(?:-\p{L}+)+/gu;
const UPPERCASE_START = /^\p{Lu}/u;

export class PageBox {
  constructor({ left, top, width, height }) {
    this.left = left;
    this.top = top;
    this.width = width;
    this.height = height;
    Object.freeze(this);
  }
}

/** A page paragraph: its text and the area it takes up in page units at scale 1. */
export class Paragraph {
  constructor({ text, box, lineCount, fontSize, lineHeight, fontFamily }) {
    this.text = text;
    this.box = box;
    this.lineCount = lineCount;
    this.fontSize = fontSize;
    this.lineHeight = lineHeight;
    this.fontFamily = fontFamily;
    Object.freeze(this);
  }
}

export class PageText {
  constructor({ width, height, paragraphs }) {
    this.width = width;
    this.height = height;
    this.paragraphs = paragraphs;
    Object.freeze(this);
  }

  /** viewport must be at scale 1; fontNames maps the fontName of a text item to the name of its font in the PDF. */
  static fromTextContent(textContent, viewport, fontNames) {
    const runs = textContent.items
      .map((item) => TextRun.fromItem(item, {
        style: textContent.styles[item.fontName],
        fontName: fontNames.get(item.fontName) ?? "",
        viewport,
      }))
      .filter((run) => run.isHorizontal);
    const paragraphs = ParagraphDraft.group(TextLine.group(runs))
      .filter((draft) => draft.isProse)
      .map((draft) => draft.toParagraph());
    return new PageText({ width: viewport.width, height: viewport.height, paragraphs });
  }

  get plainText() {
    return this.paragraphs.map((paragraph) => paragraph.text).join("\n");
  }
}

export class DocumentText {
  #pdfDocument;
  #pages = new PromiseCache((pageNumber) => this.#readPage(pageNumber));

  constructor(pdfDocument) {
    this.#pdfDocument = pdfDocument;
  }

  page(pageNumber) {
    return this.#pages.get(pageNumber);
  }

  /** Text of the first pages that have text, for language detection; empty if the document has no text at all. */
  async languageSample() {
    let text = "";
    let sampledPages = 0;
    for (let pageNumber = 1; pageNumber <= this.#pdfDocument.numPages; pageNumber++) {
      const { plainText } = await this.page(pageNumber);
      if (plainText) {
        text += `${plainText}\n`;
        sampledPages++;
      }
      if (sampledPages === LANGUAGE_SAMPLE_PAGES || text.length >= LANGUAGE_SAMPLE_LENGTH) {
        break;
      }
    }
    return text.slice(0, LANGUAGE_SAMPLE_LENGTH).trim();
  }

  async #readPage(pageNumber) {
    const page = await this.#pdfDocument.getPage(pageNumber);
    const [textContent, fontNames] = await Promise.all([page.getTextContent(), DocumentText.#fontNamesOf(page)]);
    return PageText.fromTextContent(textContent, page.getViewport({ scale: 1 }), fontNames);
  }

  /** The document must be loaded with fontExtraProperties: fonts come without their names otherwise. */
  static async #fontNamesOf(page) {
    // Fonts reach the page's common objects as its operators are read, and only those that the operators set.
    const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
    const loadedNames = [
      ...new Set(argsArray.filter((_, index) => fnArray[index] === OPS.setFont).map(([loadedName]) => loadedName)),
    ];
    const fonts = await Promise.all(
      loadedNames.map((loadedName) => new Promise((resolve) => page.commonObjs.get(loadedName, resolve))),
    );
    // A font that failed to load comes as an error message, without a name.
    return new Map(loadedNames
      .map((loadedName, index) => [loadedName, fonts[index].name])
      .filter(([, name]) => name));
  }
}

/** A piece of text that the PDF draws with one command, in page coordinates. */
class TextRun {
  constructor({ text, left, right, top, bottom, baseline, fontSize, fontFamily, isHorizontal, inMathFont }) {
    this.text = text;
    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    this.baseline = baseline;
    this.fontSize = fontSize;
    this.fontFamily = fontFamily;
    this.isHorizontal = isHorizontal;
    this.inMathFont = inMathFont;
  }

  static fromItem(item, { style, fontName, viewport }) {
    const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform);
    const fontSize = Math.hypot(c, d);
    const ascent = style.ascent || (style.descent ? 1 + style.descent : DEFAULT_ASCENT);
    const descent = style.descent || ascent - 1;
    return new TextRun({
      text: TextRun.#textOf(item.str, fontName),
      left: x,
      right: x + item.width,
      top: y - fontSize * ascent,
      bottom: y - fontSize * descent,
      baseline: y,
      fontSize,
      fontFamily: style.fontFamily,
      isHorizontal: a > 0 && Math.abs(b) < 1e-3 * a && Math.abs(c) < 1e-3 * a && !style.vertical,
      inMathFont: MATH_FONT.test(fontName),
    });
  }

  static #textOf(str, fontName) {
    if (MATH_EXTENSION_FONT.test(fontName)) {
      return [...str].map((character) => MATH_EXTENSION_SYMBOLS.get(character) ?? character).join("");
    }
    // Letters of a math font next to each other make up one name or a product, as in PE: pdf.js puts a space between
    // them where they are set apart, as in P E.
    return MATH_FONT.test(fontName) ? str.replace(/(?<=\p{L}) (?=\p{L})/gu, "") : str;
  }

  withText(text) {
    return new TextRun({ ...this, text });
  }

  get isBlank() {
    return this.text.trim() === "";
  }

  get height() {
    return this.bottom - this.top;
  }
}

class TextLine {
  #runs;
  #mainRun;

  constructor(runs) {
    this.#runs = runs;
    this.#mainRun = TextLine.#mainRunOf(runs);
    this.text = TextLine.#textOf(this.#writtenRuns());
  }

  /** runs must be in the order they are drawn on the page. */
  static group(runs) {
    const lines = TextLine.#joinIntoLines(runs);
    return lines.flatMap((line) => line.#splitAtGutters(lines));
  }

  get fontSize() {
    return this.#mainRun.fontSize;
  }

  get fontFamily() {
    return this.#mainRun.fontFamily;
  }

  get baseline() {
    return this.#mainRun.baseline;
  }

  get left() {
    return Math.min(...this.#runs.map((run) => run.left));
  }

  get right() {
    return Math.max(...this.#runs.map((run) => run.right));
  }

  get top() {
    return Math.min(...this.#runs.map((run) => run.top));
  }

  get bottom() {
    return Math.max(...this.#runs.map((run) => run.bottom));
  }

  /**
   * How far math sticks out above the line's text, as a radical sign or a numerator does. Fonts of math symbols give
   * the height of their tallest glyphs, so runs are measured in the proportions of the line's text instead.
   */
  get heightAboveText() {
    const main = this.#mainRun;
    const ascent = (main.baseline - main.top) / main.fontSize;
    return Math.max(...this.#runs.map((run) => main.top - (run.baseline - ascent * run.fontSize)));
  }

  /** How far math sticks out below the line's text, as a subscript or a denominator does. */
  get depthBelowText() {
    const main = this.#mainRun;
    const descent = (main.bottom - main.baseline) / main.fontSize;
    return Math.max(...this.#runs.map((run) => run.baseline + descent * run.fontSize - main.bottom));
  }

  /**
   * A word is set in one font and so lies in one run; letters from different runs, like Seiθ, are a formula.
   * So are letters of a math font, even when they make up a name like lrate.
   */
  get words() {
    return this.#runs
      .filter((run) => !run.inMathFont)
      .flatMap((run) => [...run.text.matchAll(WORD)].map(([word]) => word));
  }

  /** The runs, with those set off the baseline between runs on it written so that plain text keeps them apart. */
  #writtenRuns() {
    return consecutiveGroups(this.#runs, (previous, run) => this.#isOffBaseline(previous) === this.#isOffBaseline(run))
      .flatMap((runs) => (this.#isOffBaseline(runs[0]) ? this.#writeOffBaseline(runs) : runs));
  }

  /** A fraction as one run with a slash, scripts in Unicode script characters where they all have one. */
  #writeOffBaseline(runs) {
    const denominatorStart = runs.findIndex((_, index) => index > 0 && this.#startsDenominator(runs, index));
    if (denominatorStart > 0) {
      return [TextLine.#fractionRun(runs.slice(0, denominatorStart), runs.slice(denominatorStart))];
    }
    return consecutiveGroups(runs, (previous, run) => this.#scriptOf(previous) === this.#scriptOf(run))
      .flatMap((scriptRuns) => this.#scriptOf(scriptRuns[0]).write(scriptRuns));
  }

  /**
   * A run that goes back under the runs before it starts a denominator. A subscript goes back under a superscript
   * too, but it starts where the superscript does.
   */
  #startsDenominator(runs, index) {
    const fontSize = this.#mainRun.fontSize;
    const run = runs[index];
    return run.left < runs[index - 1].right - MIN_WORD_GAP * fontSize
      && Math.abs(run.left - runs[0].left) > MIN_FRACTION_OFFSET * fontSize;
  }

  /** The fraction as one run, as 1/√dₖ. */
  static #fractionRun(numerator, denominator) {
    const parts = [numerator, denominator].map((partRuns) => {
      const text = TextLine.#textOf(partRuns);
      return COMPOUND_FRACTION_PART.test(text) ? `(${text})` : text;
    });
    const runs = [...numerator, ...denominator];
    return new TextRun({
      ...numerator[0],
      text: parts.join("/"),
      left: Math.min(...runs.map((run) => run.left)),
      right: Math.max(...runs.map((run) => run.right)),
    });
  }

  #isOffBaseline(run) {
    return this.#scriptOf(run) !== null;
  }

  /** Superscript or subscript the run is set as, or null if it is set on the line's baseline. */
  #scriptOf(run) {
    const main = this.#mainRun;
    if (run.fontSize > MAX_SCRIPT_SIZE * main.fontSize) {
      return null;
    }
    const rise = (main.baseline - run.baseline) / main.fontSize;
    if (rise > MIN_SCRIPT_SHIFT) {
      return Script.SUPERSCRIPT;
    }
    return rise < -MIN_SCRIPT_SHIFT ? Script.SUBSCRIPT : null;
  }

  #splitAtGutters(lines) {
    const parts = [[this.#runs[0]]];
    for (const run of this.#runs.slice(1)) {
      const previous = parts.at(-1).at(-1);
      // A gap wider than a space occurs both between columns or table cells and after a period in a line stretched
      // by justification. A gap between columns is the one that continues in the lines above and below.
      if (TextLine.#gapInEm(previous, run) > MAX_WORD_GAP && this.#isGutter((previous.right + run.left) / 2, lines)) {
        parts.push([run]);
      } else {
        parts.at(-1).push(run);
      }
    }
    return parts.length === 1 ? [this] : parts.map((partRuns) => new TextLine(partRuns));
  }

  #isGutter(x, lines) {
    const nearby = lines.filter((line) => {
      const distance = Math.abs(line.baseline - this.baseline);
      return distance > 0.5 * this.fontSize && distance < MAX_NEIGHBOR_DISTANCE * this.fontSize;
    });
    // A neighboring row of table cells is itself split into several lines at the same height.
    const neighborRows = nearby
      .map((line) => nearby
        .filter((other) => Math.abs(other.baseline - line.baseline) < 0.5 * this.fontSize)
        .flatMap((other) => other.#runs))
      .filter((runs) => Math.min(...runs.map((run) => run.left)) < x && x < Math.max(...runs.map((run) => run.right)));
    return neighborRows.length > 0 && neighborRows.every((runs) => TextLine.#hasWideGapAt(runs, x));
  }

  /** Narrow gaps between the symbols of a formula don't count: columns are separated by an equally wide gap. */
  static #hasWideGapAt(rowRuns, x) {
    const runs = rowRuns.toSorted((left, right) => left.left - right.left);
    let reached = runs[0];
    for (const run of runs.slice(1)) {
      if (reached.right < x && x < run.left) {
        return TextLine.#gapInEm(reached, run) > MAX_WORD_GAP;
      }
      if (run.right > reached.right) {
        reached = run;
      }
    }
    return false;
  }

  static #joinIntoLines(runs) {
    const runsByLine = [];
    for (const run of runs) {
      if (run.isBlank) {
        continue;
      }
      // The end of a line is found from geometry: pdf.js also sets hasEOL after sub- and superscripts inside
      // a line. If a script or a radical sign still ends up in a line of its own, the text after it returns
      // to the line before it.
      const lineRuns = runsByLine.slice(-2).find((recentLineRuns) => TextLine.#continuesLine(recentLineRuns, run));
      if (lineRuns) {
        lineRuns.push(run);
      } else {
        runsByLine.push([run]);
      }
    }
    return runsByLine.map((lineRuns) => new TextLine(lineRuns));
  }

  static #continuesLine(lineRuns, run) {
    const main = TextLine.#mainRunOf(lineRuns);
    const base = lineRuns.findLast((lineRun) => Math.abs(lineRun.baseline - main.baseline) < 0.1 * main.fontSize);
    const last = lineRuns.at(-1);
    const gap = TextLine.#gapInEm(last, run);
    // A radical sign or a part of a fraction may stand too far from the baseline to overlap the line's text, but it
    // follows right where the line has got to and close to the run before it.
    if (gap > -MIN_WORD_GAP && gap < MAX_WORD_GAP
      && Math.abs(run.baseline - last.baseline) < MAX_MATH_SHIFT * Math.max(last.fontSize, run.fontSize)) {
      return true;
    }
    // A run is matched by height against the main text of the line, not against its neighbor, which may be
    // a script or a bar over a letter.
    const verticalOverlap = Math.min(main.bottom, run.bottom) - Math.max(main.top, run.top);
    // A run may start before the line has got to its end only under a script or an accent, as a subscript under
    // a superscript or a letter under its hat. Text drawn over a line, like a hidden label, starts anywhere.
    const goesUnder = last !== base || [...last.text].length === 1;
    const earliestStart = goesUnder ? Math.min(last.left, base.right) : base.right;
    return verticalOverlap > 0.5 * Math.min(main.height, run.height)
      && run.left > earliestStart - 0.5 * Math.max(last.fontSize, run.fontSize)
      && gap < MAX_LINE_GAP;
  }

  /**
   * The longest run on the baseline that takes up most of the line: it sets the line's baseline and font.
   * Math in scripts, as in Rᵈᵐᵒᵈᵉˡ, may have more letters than the line's text.
   */
  static #mainRunOf(runs) {
    const width = (baselineRuns) => baselineRuns.reduce((total, run) => total + run.right - run.left, 0);
    const mainBaselineRuns = [...Map.groupBy(runs, (run) => Math.round(run.baseline)).values()]
      .reduce((widest, baselineRuns) => (width(baselineRuns) > width(widest) ? baselineRuns : widest));
    return mainBaselineRuns.reduce((longest, run) => (run.text.length > longest.text.length ? run : longest));
  }

  /** Text of runs that follow one another, with a space where the gap between them is as wide as one. */
  static #textOf(runs) {
    return runs.slice(1).reduce(
      (text, run, index) => text + (TextLine.#separated(runs[index], run) ? " " : "") + run.text,
      runs[0].text,
    );
  }

  static #separated(previous, run) {
    return TextLine.#gapInEm(previous, run) > MIN_WORD_GAP
      && !/\s$/.test(previous.text)
      && !/^\s/.test(run.text)
      && !CLOSING_PUNCTUATION.test(run.text);
  }

  static #gapInEm(previous, run) {
    return (run.left - previous.right) / Math.max(previous.fontSize, run.fontSize);
  }
}

/** Characters that have Unicode superscript or subscript forms, with those forms. */
class Script {
  static SUPERSCRIPT = new Script(
    " 0123456789+-−=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW",
    " ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ",
  );

  static SUBSCRIPT = new Script(" 0123456789+-−=()aehijklmnoprstuvx", " ₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ");

  #forms;

  constructor(characters, forms) {
    this.#forms = characterMap(characters, forms);
  }

  /** The script's runs in script characters; as they are if a character, like the point in 0.5, has no such form. */
  write(runs) {
    const texts = runs.map((run) => [...run.text].map((character) => this.#forms.get(character)));
    return texts.flat().includes(undefined) ? runs : runs.map((run, index) => run.withText(texts[index].join("")));
  }
}

class ParagraphDraft {
  #lines;
  #conventions;

  constructor(line, conventions) {
    this.#lines = [line];
    this.#conventions = conventions;
  }

  static group(lines) {
    const conventions = new PageConventions(lines);
    const drafts = [];
    for (const line of lines) {
      const draft = drafts.at(-1);
      if (draft?.accepts(line)) {
        draft.append(line);
      } else if (draft?.#standsApartFromSecondLine(line)) {
        const continuation = new ParagraphDraft(draft.#lines.pop(), conventions);
        continuation.append(line);
        drafts.push(continuation);
      } else {
        drafts.push(new ParagraphDraft(line, conventions));
      }
    }
    return drafts;
  }

  accepts(line) {
    const fontSize = this.#lines[0].fontSize;
    if (Math.abs(line.fontSize - fontSize) > 0.2 * fontSize) {
      return false;
    }
    const previous = this.#lines.at(-1);
    const step = line.baseline - previous.baseline;
    if (step < MIN_LINE_STEP * fontSize || step > MAX_LINE_STEP * fontSize || !this.#fitsStep(previous, line, step)) {
      return false;
    }
    // The second line may start further right than the first, as under a hanging label. Later lines start where
    // the line above does, give or take an indent, unless the paragraph is centered: a line further right, like
    // a table's header under its caption, belongs to something else.
    if (this.#lines.length > 1 && line.left - previous.left > MAX_INDENT * fontSize && !this.#centers(line)) {
      return false;
    }
    const left = this.#left;
    const right = this.#right;
    // This keeps an equation number at the right margin from merging with the next line of text.
    return line.left > left - MAX_INDENT * fontSize && Math.min(line.right, right) - Math.max(line.left, left) > 0;
  }

  /**
   * Lines of a paragraph are evenly spaced. TeX moves a line further down only as far as math sticking out of it
   * or out of the line above needs.
   */
  #fitsStep(previous, line, step) {
    const fontSize = this.#lines[0].fontSize;
    const room = previous.depthBelowText + line.heightAboveText + 0.2 * fontSize;
    if (this.#lines.length > 1) {
      const extraStep = step - this.#lineStep;
      return extraStep > -0.2 * fontSize && extraStep < room;
    }
    // The second line is checked against other lines of its font size on the page. Those may be set looser, as rows
    // of a table are, so only a step wider than theirs sets a line apart, as after a heading.
    const usualStep = this.#conventions.usualStep(line.fontSize);
    return usualStep === null || step - usualStep < room;
  }

  #centers(line) {
    return Math.abs(line.left + line.right - this.#left - this.#right) / 2 < line.fontSize;
  }

  append(line) {
    this.#lines.push(line);
  }

  /** The second line is closer to the next one than to the first, so the first stands alone, like a heading. */
  #standsApartFromSecondLine(line) {
    if (this.#lines.length !== 2) {
      return false;
    }
    const [first, second] = this.#lines;
    const gapAfterFirst = second.baseline - first.baseline;
    const gapAfterSecond = line.baseline - second.baseline;
    return new ParagraphDraft(second, this.#conventions).accepts(line)
      && gapAfterFirst - gapAfterSecond > 0.2 * second.fontSize;
  }

  /** A paragraph of words, not a formula or a label of numbers and symbols. */
  get isProse() {
    const words = this.#lines
      .flatMap((line) => line.words)
      .filter((word) => !MATH_FUNCTIONS.has(word.toLowerCase()));
    const wordLetters = words.reduce((total, word) => total + word.length, 0);
    return words.some((word) => word.length >= MIN_LONG_WORD)
      && wordLetters >= MIN_PROSE_SHARE * this.#text.replace(/\s/gu, "").length;
  }

  toParagraph() {
    const [first] = this.#lines;
    const lineHeight = this.#lines.length > 1 ? this.#lineStep : first.fontSize * SINGLE_LINE_HEIGHT;
    // Line spacing is split equally above and below the line, as with CSS line-height.
    const halfLeading = Math.max(0, (lineHeight - (first.bottom - first.top)) / 2);
    const overhang = GLYPH_OVERHANG * first.fontSize;
    return new Paragraph({
      text: this.#text,
      box: new PageBox({
        left: this.#left - overhang,
        top: this.#top - halfLeading,
        width: this.#right - this.#left + 2 * overhang,
        height: this.#bottom - this.#top + 2 * halfLeading,
      }),
      lineCount: this.#lines.length,
      fontSize: first.fontSize,
      lineHeight,
      fontFamily: first.fontFamily,
    });
  }

  get #left() {
    return Math.min(...this.#lines.map((line) => line.left));
  }

  get #right() {
    return Math.max(...this.#lines.map((line) => line.right));
  }

  get #top() {
    return Math.min(...this.#lines.map((line) => line.top));
  }

  get #bottom() {
    return Math.max(...this.#lines.map((line) => line.bottom));
  }

  get #lineStep() {
    return (this.#lines.at(-1).baseline - this.#lines[0].baseline) / (this.#lines.length - 1);
  }

  get #text() {
    return this.#lines.slice(1).reduce((text, line) => {
      const next = line.text.trim();
      if (HYPHENATED_END.test(text) && WORD_START.test(next)) {
        return this.#keepsHyphen(text, next) ? text + next : text.slice(0, -1) + next;
      }
      // A URL breaks after a slash.
      return text.endsWith("/") ? text + next : `${text} ${next}`;
    }, this.#lines[0].text.trim());
  }

  /**
   * A hyphen at the end of a line looks the same whether it breaks a word or belongs to a compound. A word with
   * another hyphen, like English-to-German, is a compound, since it breaks only at its hyphens. So is a word that
   * goes on with a capital letter or that the page writes with a hyphen inside a line.
   */
  #keepsHyphen(text, next) {
    if (text.endsWith(SOFT_HYPHEN)) {
      return false;
    }
    const [, before] = text.match(WORD_BEFORE_HYPHENATED_END);
    const [after] = next.match(WORD_START);
    return before.includes("-")
      || after.includes("-")
      || UPPERCASE_START.test(after)
      || this.#conventions.hyphenates(`${before}-${after}`);
  }
}

/** How a page is set, as its lines show: the usual step between lines and the words written with a hyphen. */
class PageConventions {
  #usualSteps;
  #hyphenatedWords;

  constructor(lines) {
    this.#usualSteps = PageConventions.#usualStepsOf(lines);
    this.#hyphenatedWords = new Set(lines
      .flatMap((line) => line.text.match(HYPHENATED_WORD) ?? [])
      .map((word) => word.toLowerCase()));
  }

  /** The usual step between lines of the font size, or null if the page has no such lines one under another. */
  usualStep(fontSize) {
    return this.#usualSteps.get(Math.round(fontSize)) ?? null;
  }

  /** Whether the page writes the word with a hyphen inside a line, as with sequence-aligned. */
  hyphenates(word) {
    return this.#hyphenatedWords.has(word.toLowerCase());
  }

  static #usualStepsOf(lines) {
    const stepsBySize = new Map();
    lines.slice(1).forEach((line, index) => {
      const previous = lines[index];
      const size = Math.round(line.fontSize);
      const step = line.baseline - previous.baseline;
      if (size === Math.round(previous.fontSize)
        && step >= MIN_LINE_STEP * line.fontSize && step <= MAX_LINE_STEP * line.fontSize) {
        stepsBySize.set(size, [...(stepsBySize.get(size) ?? []), step]);
      }
    });
    // A step only grows, where a paragraph starts or TeX makes room for math, so the usual one is the lower median.
    return new Map([...stepsBySize].map(([size, steps]) => [size, lowerMedian(steps)]));
  }
}

/** Maps each of the characters to the character at the same place in the replacements. */
function characterMap(characters, replacements) {
  const replacementList = [...replacements];
  return new Map([...characters].map((character, index) => [character, replacementList[index]]));
}

/** The items split where two neighbors don't belong together, in order. */
function consecutiveGroups(items, belongTogether) {
  return items.reduce((groups, item, index) => {
    if (index > 0 && belongTogether(items[index - 1], item)) {
      groups.at(-1).push(item);
    } else {
      groups.push([item]);
    }
    return groups;
  }, []);
}

function lowerMedian(values) {
  return values.toSorted((left, right) => left - right)[Math.floor((values.length - 1) / 2)];
}
