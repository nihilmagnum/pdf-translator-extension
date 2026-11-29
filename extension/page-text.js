import { PromiseCache } from "./promise-cache.js";
import { Util } from "./vendor/pdfjs/pdf.min.mjs";

const DEFAULT_ASCENT = 0.8;
const SINGLE_LINE_HEIGHT = 1.2;
// Разрывы между фрагментами в em. pdf.js сам вставляет пробел в разрывы до 0.6 em, а на больших делит текст на фрагменты.
const MIN_WORD_GAP = 0.15;
const MAX_WORD_GAP = 0.6;
const MAX_ROW_GAP = 1.5;
// Строки выше и ниже, по которым видно, продолжается ли разрыв: не дальше трёх кеглей по вертикали.
const MAX_NEIGHBOUR_DISTANCE = 3;
// Насколько, в кеглях, строка абзаца может начинаться левее предыдущих, как после абзацного отступа.
const MAX_INDENT = 3;
// Начертание букв выступает за ширину знаков, которой меряется строка.
const GLYPH_OVERHANG = 0.1;
const LANGUAGE_SAMPLE_PAGES = 5;
const LANGUAGE_SAMPLE_LENGTH = 2000;
// Слово: три и больше букв подряд. Буквы, слитые с цифрами или математическими буквами (𝑥, 𝜃), как в m2c2,
// v0 или sin𝑥, это обозначения, а не слова.
const WORD = /(?<![\p{L}\p{N}])[\p{L}--[\u{1D400}-\u{1D7FF}]]{3,}(?![\p{L}\p{N}])/gv;
const MATH_FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan",
  "log", "exp", "lim", "sup", "inf", "max", "min", "arg", "det", "dim", "ker", "deg", "gcd", "lcm", "mod",
]);
// Доля символов абзаца, которую должны занимать слова, чтобы это был текст, а не формула.
const MIN_PROSE_SHARE = 0.5;
// Три буквы бывают и у обозначений вроде TKR или GeV, поэтому в тексте должно быть хотя бы одно слово длиннее.
const MIN_LONG_WORD = 4;
const HYPHENATED_END = /\p{L}[-\u00AD]$/u;
const LOWERCASE_START = /^\p{Ll}/u;

export class PageBox {
  constructor({ left, top, width, height }) {
    this.left = left;
    this.top = top;
    this.width = width;
    this.height = height;
    Object.freeze(this);
  }
}

/** Абзац страницы: текст и место, которое он занимает в единицах страницы при масштабе 1. */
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

  /** viewport должен быть с масштабом 1. */
  static fromTextContent(textContent, viewport) {
    const runs = textContent.items
      .map((item) => TextRun.fromItem(item, textContent.styles[item.fontName], viewport))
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

  /** Текст первых страниц с текстом для определения языка; пустой, если текста нет во всём документе. */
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
    return PageText.fromTextContent(await page.getTextContent(), page.getViewport({ scale: 1 }));
  }
}

/** Фрагмент текста, который PDF выводит одной командой, в координатах страницы. */
class TextRun {
  constructor({ text, left, right, top, bottom, baseline, fontSize, fontFamily, isHorizontal }) {
    this.text = text;
    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    this.baseline = baseline;
    this.fontSize = fontSize;
    this.fontFamily = fontFamily;
    this.isHorizontal = isHorizontal;
  }

  static fromItem(item, style, viewport) {
    const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform);
    const fontSize = Math.hypot(c, d);
    const ascent = style.ascent || (style.descent ? 1 + style.descent : DEFAULT_ASCENT);
    const descent = style.descent || ascent - 1;
    return new TextRun({
      text: item.str,
      left: x,
      right: x + item.width,
      top: y - fontSize * ascent,
      bottom: y - fontSize * descent,
      baseline: y,
      fontSize,
      fontFamily: style.fontFamily,
      isHorizontal: a > 0 && Math.abs(b) < 1e-3 * a && Math.abs(c) < 1e-3 * a && !style.vertical,
    });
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
    this.#mainRun = runs.reduce((longest, run) => (run.text.length > longest.text.length ? run : longest));
    this.text = runs.slice(1).reduce(
      (text, run, index) => text + (TextLine.#separated(runs[index], run) ? " " : "") + run.text,
      runs[0].text,
    );
  }

  /** runs должны идти в порядке вывода на странице. */
  static group(runs) {
    const rows = TextLine.#rows(runs).map((each) => new TextLine(each));
    return rows.flatMap((row) => row.#splitAtGutters(rows));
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

  /** Слово набрано одним шрифтом, поэтому лежит в одном фрагменте; буквы из разных фрагментов, как Seiθ, это формула. */
  get words() {
    return this.#runs.flatMap((run) => [...run.text.matchAll(WORD)].map(([word]) => word));
  }

  /**
   * Разрыв шире пробела бывает и между колонками или ячейками таблицы, и после точки в строке, растянутой
   * выключкой по ширине. Промежуток между колонками отличает то, что он продолжается в строках выше и ниже.
   */
  #splitAtGutters(rows) {
    const parts = [[this.#runs[0]]];
    for (const run of this.#runs.slice(1)) {
      const previous = parts.at(-1).at(-1);
      if (TextLine.#gapInEm(previous, run) > MAX_WORD_GAP && this.#isGutter((previous.right + run.left) / 2, rows)) {
        parts.push([run]);
      } else {
        parts.at(-1).push(run);
      }
    }
    return parts.length === 1 ? [this] : parts.map((each) => new TextLine(each));
  }

  #isGutter(x, rows) {
    const nearby = rows.filter((row) => {
      const distance = Math.abs(row.baseline - this.baseline);
      return distance > 0.5 * this.fontSize && distance < MAX_NEIGHBOUR_DISTANCE * this.fontSize;
    });
    // Соседняя строка с ячейками таблицы сама разбита на несколько рядов на одной высоте.
    const neighbours = nearby
      .map((row) => nearby
        .filter((other) => Math.abs(other.baseline - row.baseline) < 0.5 * this.fontSize)
        .flatMap((other) => other.#runs))
      .filter((runs) => Math.min(...runs.map((run) => run.left)) < x && x < Math.max(...runs.map((run) => run.right)));
    return neighbours.length > 0 && neighbours.every((runs) => TextLine.#hasWideGapAt(runs, x));
  }

  /** Узкие просветы между символами формулы не в счёт: колонку разделяет такой же широкий разрыв. */
  static #hasWideGapAt(lineRuns, x) {
    const runs = lineRuns.toSorted((left, right) => left.left - right.left);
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

  /**
   * Конец строки определяется по геометрии: hasEOL из pdf.js стоит и после индексов внутри строки.
   * Если индекс или знак корня всё же отделился в свой ряд, следующий за ним текст возвращается в ряд перед ним.
   */
  static #rows(runs) {
    const rows = [];
    for (const run of runs.filter((each) => !each.isBlank)) {
      const row = rows.slice(-2).find((each) => TextLine.#continuesRow(each, run));
      if (row) {
        row.push(run);
      } else {
        rows.push([run]);
      }
    }
    return rows;
  }

  /**
   * По высоте фрагмент сверяется с основным текстом ряда, а не с соседом: сосед может быть индексом или чертой
   * над буквой. Назад фрагмент может начинаться до конца основного текста: так нижний индекс стоит под верхним.
   */
  static #continuesRow(row, run) {
    const main = row.reduce((longest, each) => (each.text.length > longest.text.length ? each : longest));
    const base = row.findLast((each) => Math.abs(each.baseline - main.baseline) < 0.1 * main.fontSize);
    const last = row.at(-1);
    const verticalOverlap = Math.min(main.bottom, run.bottom) - Math.max(main.top, run.top);
    return verticalOverlap > 0.5 * Math.min(main.height, run.height)
      && run.left > Math.min(last.left, base.right) - 0.5 * Math.max(last.fontSize, run.fontSize)
      && TextLine.#gapInEm(last, run) < MAX_ROW_GAP;
  }

  static #separated(previous, run) {
    return TextLine.#gapInEm(previous, run) > MIN_WORD_GAP && !/\s$/.test(previous.text) && !/^\s/.test(run.text);
  }

  static #gapInEm(previous, run) {
    return (run.left - previous.right) / Math.max(previous.fontSize, run.fontSize);
  }
}

class ParagraphDraft {
  #lines;

  constructor(line) {
    this.#lines = [line];
  }

  static group(lines) {
    const drafts = [];
    for (const line of lines) {
      const draft = drafts.at(-1);
      if (draft?.accepts(line)) {
        draft.append(line);
      } else if (draft?.#standsApartFromSecondLine(line)) {
        const continuation = new ParagraphDraft(draft.#lines.pop());
        continuation.append(line);
        drafts.push(continuation);
      } else {
        drafts.push(new ParagraphDraft(line));
      }
    }
    return drafts;
  }

  accepts(line) {
    const fontSize = this.#lines[0].fontSize;
    if (Math.abs(line.fontSize - fontSize) > 0.2 * fontSize) {
      return false;
    }
    const step = line.baseline - this.#lines.at(-1).baseline;
    if (step < 0.8 * fontSize || step > 2 * fontSize) {
      return false;
    }
    if (this.#lines.length > 1 && Math.abs(step - this.#lineStep) > 0.2 * fontSize) {
      return false;
    }
    const left = Math.min(...this.#lines.map((each) => each.left));
    const right = Math.max(...this.#lines.map((each) => each.right));
    // Так номер формулы у правого края не склеивается со следующей строкой текста.
    return line.left > left - MAX_INDENT * fontSize && Math.min(line.right, right) - Math.max(line.left, left) > 0;
  }

  append(line) {
    this.#lines.push(line);
  }

  /** Вторая строка ближе к следующей, чем к первой: первая стоит отдельно, как заголовок над абзацем. */
  #standsApartFromSecondLine(line) {
    if (this.#lines.length !== 2) {
      return false;
    }
    const [first, second] = this.#lines;
    const gapAfterFirst = second.baseline - first.baseline;
    const gapAfterSecond = line.baseline - second.baseline;
    return new ParagraphDraft(second).accepts(line) && gapAfterFirst - gapAfterSecond > 0.2 * second.fontSize;
  }

  /** Абзац из слов, а не формула или подпись из чисел и символов. */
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
    const left = Math.min(...this.#lines.map((line) => line.left));
    const right = Math.max(...this.#lines.map((line) => line.right));
    const top = Math.min(...this.#lines.map((line) => line.top));
    const bottom = Math.max(...this.#lines.map((line) => line.bottom));
    const lineHeight = this.#lines.length > 1 ? this.#lineStep : first.fontSize * SINGLE_LINE_HEIGHT;
    // Межстрочный интервал делится поровну над и под строкой, как в CSS line-height.
    const halfLeading = Math.max(0, (lineHeight - (first.bottom - first.top)) / 2);
    const overhang = GLYPH_OVERHANG * first.fontSize;
    return new Paragraph({
      text: this.#text,
      box: new PageBox({
        left: left - overhang,
        top: top - halfLeading,
        width: right - left + 2 * overhang,
        height: bottom - top + 2 * halfLeading,
      }),
      lineCount: this.#lines.length,
      fontSize: first.fontSize,
      lineHeight,
      fontFamily: first.fontFamily,
    });
  }

  get #lineStep() {
    return (this.#lines.at(-1).baseline - this.#lines[0].baseline) / (this.#lines.length - 1);
  }

  get #text() {
    return this.#lines.slice(1).reduce((text, line) => {
      const next = line.text.trim();
      return HYPHENATED_END.test(text) && LOWERCASE_START.test(next)
        ? text.slice(0, -1) + next
        : `${text} ${next}`;
    }, this.#lines[0].text.trim());
  }
}
