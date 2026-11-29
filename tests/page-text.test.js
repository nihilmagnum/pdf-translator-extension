import assert from "node:assert/strict";
import { test } from "node:test";
import { DocumentText, PageText } from "../extension/page-text.js";

const PAGE_HEIGHT = 800;
const VIEWPORT = { width: 600, height: PAGE_HEIGHT, transform: [1, 0, 0, -1, 0, PAGE_HEIGHT] };
const FONT_SIZE = 10;
const CHARACTER_WIDTH = 0.5 * FONT_SIZE;

/** Фрагмент текста, как его отдаёт getTextContent: координаты в единицах PDF с осью y вверх. */
function textItem(str, { x, y, width = str.length * CHARACTER_WIDTH }) {
  return { str, fontName: "body", transform: [FONT_SIZE, 0, 0, FONT_SIZE, x, y], width, hasEOL: false };
}

function textContent(items) {
  return { items, styles: { body: { ascent: 0.8, descent: -0.2, fontFamily: "serif", vertical: false } } };
}

function paragraphTexts(items) {
  return PageText.fromTextContent(textContent(items), VIEWPORT).paragraphs.map((paragraph) => paragraph.text);
}

test("строки абзаца собираются в один абзац, а слово, перенесённое по слогам, склеивается", () => {
  const texts = paragraphTexts([
    textItem("Modern translation systems handle scientific docu-", { x: 72, y: 700 }),
    textItem("ments without sending their text to a remote server.", { x: 72, y: 688 }),
  ]);

  assert.deepEqual(texts, [
    "Modern translation systems handle scientific documents without sending their text to a remote server.",
  ]);
});

test("увеличенный интервал между строками начинает новый абзац", () => {
  const texts = paragraphTexts([
    textItem("The first paragraph describes how pages are read", { x: 72, y: 700 }),
    textItem("and how their lines are grouped into paragraphs", { x: 72, y: 688 }),
    textItem("The second paragraph starts after a wider gap", { x: 72, y: 650 }),
    textItem("between its first line and the previous one", { x: 72, y: 638 }),
  ]);

  assert.deepEqual(texts, [
    "The first paragraph describes how pages are read and how their lines are grouped into paragraphs",
    "The second paragraph starts after a wider gap between its first line and the previous one",
  ]);
});

test("заголовок не забирает первую строку абзаца под ним", () => {
  const texts = paragraphTexts([
    textItem("Why cities stay warm at night", { x: 72, y: 700 }),
    textItem("Asphalt and concrete absorb sunlight during", { x: 72, y: 684 }),
    textItem("the day and release the stored heat slowly", { x: 72, y: 672 }),
    textItem("after sunset, while open fields cool quickly.", { x: 72, y: 660 }),
  ]);

  assert.deepEqual(texts, [
    "Why cities stay warm at night",
    "Asphalt and concrete absorb sunlight during the day and release the stored heat slowly after sunset, "
      + "while open fields cool quickly.",
  ]);
});

test("колонки, выведенные построчно, не склеиваются в одну строку через промежуток между ними", () => {
  const leftColumn = [
    "Translation models work locally",
    "and keep every document private",
    "without any network requests",
  ];
  const rightColumn = [
    "Table cells stay separate when",
    "the gutter between columns runs",
    "through the neighbouring lines",
  ];
  const columnWidth = 160;
  const items = leftColumn.flatMap((left, row) => [
    textItem(left, { x: 72, y: 700 - 12 * row, width: columnWidth }),
    textItem(rightColumn[row], { x: 72 + columnWidth + FONT_SIZE, y: 700 - 12 * row, width: columnWidth }),
  ]);

  const texts = paragraphTexts(items);

  const mentions = (text, column) => column.some((line) => text.includes(line));
  assert.ok(texts.length > 0);
  assert.ok(texts.every((text) => !(mentions(text, leftColumn) && mentions(text, rightColumn))), texts.join("\n"));
});

test("формула не считается абзацем", () => {
  assert.deepEqual(paragraphTexts([textItem("f(x) = ax + b, x ∈ [0, 1]", { x: 72, y: 700 })]), []);
});

test("язык определяется по страницам с текстом, даже если перед ними идут страницы без текста", async () => {
  const prose = "Translation keeps the layout of every page intact.";
  const pages = [...Array(6).fill([]), [textItem(prose, { x: 72, y: 700 })]];
  const pdfDocument = {
    numPages: pages.length,
    getPage: async (pageNumber) => ({
      getTextContent: async () => textContent(pages[pageNumber - 1]),
      getViewport: () => VIEWPORT,
    }),
  };

  assert.equal(await new DocumentText(pdfDocument).languageSample(), prose);
});
