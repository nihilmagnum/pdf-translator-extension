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
