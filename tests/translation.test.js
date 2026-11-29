import assert from "node:assert/strict";
import { test } from "node:test";
import { DocumentTranslation, LanguagePair } from "../extension/translation.js";

const PARAGRAPHS_PER_PAGE = 2;

const documentText = {
  page: async (pageNumber) => ({
    paragraphs: Array.from({ length: PARAGRAPHS_PER_PAGE }, (_, index) => ({ text: `p${pageNumber}.${index}` })),
  }),
};

function translationWith(translator) {
  return new DocumentTranslation({ documentText, pair: new LanguagePair({ source: "en", target: "ru" }), translator });
}

test("первыми переводятся абзацы страниц, ближайших к читаемой", async () => {
  const translatedTexts = [];
  const translation = translationWith({
    translate: async (text) => {
      translatedTexts.push(text);
      return text;
    },
  });
  translation.focusOn(3);

  await Promise.all([translation.page(1), translation.page(2), translation.page(3)]);

  // Первый абзац первой страницы уходит в перевод раньше, чем остальные страницы встают в очередь.
  assert.deepEqual(translatedTexts, ["p1.0", "p3.0", "p3.1", "p2.0", "p2.1", "p1.1"]);
});

test("страница, которую не удалось перевести, переводится заново при следующем запросе", async () => {
  let failuresLeft = 1;
  const translation = translationWith({
    translate: async (text) => {
      if (failuresLeft-- > 0) {
        throw new Error("Translation failed");
      }
      return text.toUpperCase();
    },
  });

  await assert.rejects(translation.page(1), /Translation failed/);
  const translatedPage = await translation.page(1);

  assert.deepEqual(translatedPage.paragraphs.map((paragraph) => paragraph.translation), ["P1.0", "P1.1"]);
});
