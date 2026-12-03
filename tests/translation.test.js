import assert from "node:assert/strict";
import { test } from "node:test";
import { DocumentTranslation, LanguagePair, translatableLanguage } from "../extension/translation.js";

const PARAGRAPHS_PER_PAGE = 2;

const documentText = {
  page: async (pageNumber) => ({
    paragraphs: Array.from({ length: PARAGRAPHS_PER_PAGE }, (_, index) => ({ text: `p${pageNumber}.${index}` })),
  }),
};

function translationWith(translator) {
  return new DocumentTranslation({ documentText, pair: new LanguagePair({ source: "en", target: "ru" }), translator });
}

test("translates paragraphs of the pages nearest to the one being read first", async () => {
  const translatedTexts = [];
  const translation = translationWith({
    translate: async (text) => {
      translatedTexts.push(text);
      return text;
    },
  });
  translation.focusOn(3);

  await Promise.all([translation.page(1), translation.page(2), translation.page(3)]);

  // The first paragraph of page 1 goes to the translator before the other pages join the queue.
  assert.deepEqual(translatedTexts, ["p1.0", "p3.0", "p3.1", "p2.0", "p2.1", "p1.1"]);
});

test("translates a page again on the next request after it failed", async () => {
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

test("picks Traditional Chinese for a browser in Taiwan", () => {
  assert.equal(translatableLanguage("zh-TW"), "zh-Hant");
});
