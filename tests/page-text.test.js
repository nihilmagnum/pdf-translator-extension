import assert from "node:assert/strict";
import { test } from "node:test";
import { DocumentText, PageText } from "../extension/page-text.js";

const PAGE_HEIGHT = 800;
const VIEWPORT = { width: 600, height: PAGE_HEIGHT, transform: [1, 0, 0, -1, 0, PAGE_HEIGHT] };
const FONT_SIZE = 10;
const CHARACTER_WIDTH = 0.5;
const FONT_NAMES = new Map([["body", "NimbusRomNo9L-Regu"], ["math", "LICAEO+CMMI10"], ["extension", "CMEX10"]]);

/** A text item as getTextContent returns it: coordinates in PDF units with the y axis pointing up. */
function textItem(str, { x, y, size = FONT_SIZE, font = "body", width = str.length * CHARACTER_WIDTH * size }) {
  return { str, fontName: font, transform: [size, 0, 0, size, x, y], width, hasEOL: false };
}

/**
 * Items drawn one right after another from the left margin, unless a piece gives its own x. A piece rises above
 * the baseline as a superscript does.
 */
function lineItems(pieces, { y = 700 } = {}) {
  let x = 72;
  return pieces.map(({ str, rise = 0, ...options }) => {
    const item = textItem(str, { x, y: y + rise, ...options });
    x = item.transform[4] + item.width;
    return item;
  });
}

function textContent(items) {
  const style = { ascent: 0.8, descent: -0.2, fontFamily: "serif", vertical: false };
  return { items, styles: Object.fromEntries([...FONT_NAMES.keys()].map((font) => [font, style])) };
}

function paragraphTexts(items) {
  return PageText.fromTextContent(textContent(items), VIEWPORT, FONT_NAMES)
    .paragraphs.map((paragraph) => paragraph.text);
}

test("joins the lines of a paragraph and a word hyphenated across them", () => {
  const texts = paragraphTexts([
    textItem("Modern translation systems handle scientific docu-", { x: 72, y: 700 }),
    textItem("ments without sending their text to a remote server.", { x: 72, y: 688 }),
  ]);

  assert.deepEqual(texts, [
    "Modern translation systems handle scientific documents without sending their text to a remote server.",
  ]);
});

test("starts a new paragraph after a wider line gap", () => {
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

test("keeps a heading from taking the first line of the paragraph below it", () => {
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

test("keeps columns drawn line by line from joining across the gap between them", () => {
  const leftColumn = [
    "Translation models work locally",
    "and keep every document private",
    "without any network requests",
  ];
  const rightColumn = [
    "Table cells stay separate when",
    "the gutter between columns runs",
    "through the neighboring lines",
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

test("doesn't take a formula for a paragraph", () => {
  assert.deepEqual(paragraphTexts([textItem("f(x) = ax + b, x ∈ [0, 1]", { x: 72, y: 700 })]), []);
});

test("doesn't take a formula with named functions for a paragraph", () => {
  assert.deepEqual(paragraphTexts([textItem("Attention(Q, K, V) = softmax(QKT/√dk)V", { x: 72, y: 700 })]), []);
});

test("doesn't take a formula with names set in a math font for a paragraph", () => {
  const items = lineItems([
    { str: "lrate", font: "math" },
    { str: " = min(" },
    { str: "step_num", font: "math" },
    { str: ", " },
    { str: "warmup_steps", font: "math" },
    { str: ")" },
  ]);

  assert.deepEqual(paragraphTexts(items), []);
});

test("writes scripts in Unicode where each of their characters has a script form", () => {
  const items = lineItems([
    { str: "Training used β" },
    { str: "1", size: 7, rise: -1.5 },
    { str: " = 0.9 and ϵ = 10" },
    { str: "−", size: 7, rise: 3.6 },
    { str: "9", size: 7, rise: 3.6 },
    { str: ", and the rate grows with d" },
    { str: "−", size: 7, rise: 3.6 },
    { str: "0", size: 7, rise: 3.6 },
    { str: ".", size: 7, rise: 3.6 },
    { str: "5", size: 7, rise: 3.6 },
    { str: "model", size: 7, rise: -2.9 },
    { str: " during warmup." },
  ]);

  assert.deepEqual(paragraphTexts(items), [
    "Training used β₁ = 0.9 and ϵ = 10⁻⁹, and the rate grows with d−0.5model during warmup.",
  ]);
});

test("keeps a radical sign raised above its line in place", () => {
  const items = [
    ...lineItems([{ str: "We compute the dot products of the query with all keys," }], { y: 700 }),
    ...lineItems([
      { str: "divide each by " },
      { str: "√", rise: 7.8, font: "extension" },
      { str: "d", font: "math" },
      { str: "k", font: "math", size: 7, rise: -1.5 },
      { str: ", and apply a softmax to obtain the" },
    ], { y: 689 }),
    ...lineItems([{ str: "weights on the values." }], { y: 678 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "We compute the dot products of the query with all keys, divide each by √dₖ, and apply a softmax to obtain the "
      + "weights on the values.",
  ]);
});

test("writes an inline fraction with a slash", () => {
  const items = lineItems([
    { str: "Attention differs only by the scaling factor of " },
    { str: "1", size: 7, rise: 3.9, x: 317.5 },
    { str: "√", size: 7, rise: 1.2, x: 312 },
    { str: "d", size: 7, rise: -4.2, font: "math" },
    { str: "k", size: 5, rise: -5.3, font: "math" },
    { str: ". Additive attention is slower.", x: 322 },
  ]);

  assert.deepEqual(paragraphTexts(items), [
    "Attention differs only by the scaling factor of 1/√dk. Additive attention is slower.",
  ]);
});

test("keeps a paragraph whole when a line with a fraction pushes the next line down", () => {
  const items = [
    ...lineItems([{ str: "The two most commonly used attention functions are additive" }], { y: 711 }),
    ...lineItems([
      { str: "and dot-product attention, scaled by " },
      { str: "1", size: 7, rise: 3.9, x: 262.5 },
      { str: "√", size: 7, rise: 1.2, x: 257 },
      { str: "d", size: 7, rise: -4.2, font: "math" },
      { str: "k", size: 5, rise: -5.3, font: "math" },
      { str: ". Additive attention uses", x: 267 },
    ], { y: 700 }),
    ...lineItems([{ str: "a feed-forward network with a single hidden layer." }], { y: 686.8 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "The two most commonly used attention functions are additive and dot-product attention, scaled by 1/√dk. "
      + "Additive attention uses a feed-forward network with a single hidden layer.",
  ]);
});

test("keeps in its paragraph a line that has more letters in scripts than on its baseline", () => {
  const items = [
    ...lineItems([{ str: "The projections are parameter matrices of every attention head" }], { y: 700 }),
    ...lineItems([
      { str: "and " },
      { str: "W", font: "math" },
      { str: "O", font: "math", size: 7, rise: 3.6 },
      { str: " ∈ R" },
      { str: "hd", font: "math", size: 7, rise: 3.6 },
      { str: "v", font: "math", size: 5, rise: 2.6 },
      { str: "×", size: 7, rise: 3.6 },
      { str: "d", font: "math", size: 7, rise: 3.6 },
      { str: "model", size: 5, rise: 2.6 },
      { str: "." },
    ], { y: 688 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "The projections are parameter matrices of every attention head and Wᴼ ∈ Rhdv×dmodel.",
  ]);
});

test("keeps a heading apart from a one-line paragraph below it", () => {
  const items = [
    ...lineItems([{ str: "Multi-head attention allows the model to attend to information" }], { y: 700 }),
    ...lineItems([{ str: "from different representation subspaces at different positions," }], { y: 689 }),
    ...lineItems([{ str: "which a single attention head cannot do because of averaging." }], { y: 678 }),
    ...lineItems([{ str: "3.2.3 Applications of Attention in our Model" }], { y: 650 }),
    ...lineItems([{ str: "The Transformer uses attention in three different ways:" }], { y: 631 }),
  ];

  assert.deepEqual(paragraphTexts(items).slice(1), [
    "3.2.3 Applications of Attention in our Model",
    "The Transformer uses attention in three different ways:",
  ]);
});

test("keeps text drawn over a heading out of it", () => {
  const items = [
    textItem("Attention Visualizations", { x: 107, y: 700, size: 12 }),
    textItem("Input-Input Layer5", { x: 106, y: 698, size: 16 }),
  ];

  assert.deepEqual(paragraphTexts(items), ["Attention Visualizations", "Input-Input Layer5"]);
});

test("keeps a letter drawn after its accent in the line", () => {
  const items = lineItems([
    { str: "The score of the best span " },
    { str: "ˆ", x: 211 },
    { str: "s", font: "math", x: 207 },
    { str: " is compared with the score of no answer." },
  ]);

  assert.deepEqual(paragraphTexts(items), ["The score of the best span ˆs is compared with the score of no answer."]);
});

test("keeps the header of a table from joining the caption above it", () => {
  const items = [
    textItem("Table 4: The Transformer generalizes well to English constituency parsing (Results", { x: 72, y: 700 }),
    textItem("are on Section 23 of WSJ)", { x: 72, y: 689 }),
    textItem("Parser", { x: 200, y: 677 }),
    textItem("Training", { x: 330, y: 677 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "Table 4: The Transformer generalizes well to English constituency parsing (Results are on Section 23 of WSJ)",
    "Parser",
    "Training",
  ]);
});

test("keeps the hyphen of a compound broken across lines", () => {
  const items = [
    textItem("We translate from English-", { x: 72, y: 700 }),
    textItem("to-German and compare sequence-", { x: 72, y: 689 }),
    textItem("aligned models with other sequence-aligned ones and docu-", { x: 72, y: 678 }),
    textItem("ments of the Berkeley-", { x: 72, y: 667 }),
    textItem("Parser corpus.", { x: 72, y: 656 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "We translate from English-to-German and compare sequence-aligned models with other sequence-aligned ones and "
      + "documents of the Berkeley-Parser corpus.",
  ]);
});

test("joins a URL broken after a slash", () => {
  const items = [
    textItem("The code we used to train our models is available at https://github.com/", { x: 72, y: 700 }),
    textItem("tensorflow/tensor2tensor for everyone.", { x: 72, y: 689 }),
  ];

  assert.deepEqual(paragraphTexts(items), [
    "The code we used to train our models is available at https://github.com/tensorflow/tensor2tensor for everyone.",
  ]);
});

test("writes the symbols of TeX's math extension font that come as letters", () => {
  const items = lineItems([
    { str: "Their dot product is " },
    { str: "P", font: "extension" },
    { str: " of the products of the components, with mean zero." },
  ]);

  assert.deepEqual(paragraphTexts(items), ["Their dot product is ∑ of the products of the components, with mean zero."]);
});

test("joins letters of a math font that pdf.js sets apart", () => {
  const items = lineItems([
    { str: "For any fixed offset, the encoding " },
    { str: "P E", font: "math" },
    { str: " is a linear function of the position." },
  ]);

  assert.deepEqual(paragraphTexts(items), ["For any fixed offset, the encoding PE is a linear function of the position."]);
});

test("samples the language from pages with text even when pages without text come first", async () => {
  const prose = "Translation keeps the layout of every page intact.";
  const pages = [...Array(6).fill([]), [textItem(prose, { x: 72, y: 700 })]];
  const pdfDocument = {
    numPages: pages.length,
    getPage: async (pageNumber) => ({
      getTextContent: async () => textContent(pages[pageNumber - 1]),
      getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
      getViewport: () => VIEWPORT,
    }),
  };

  assert.equal(await new DocumentText(pdfDocument).languageSample(), prose);
});
