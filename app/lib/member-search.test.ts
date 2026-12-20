import { describe, expect, test } from "vitest";

import { EXACT_WORDS_MAX, searchWords, wholeWordPatterns } from "./member-search";

describe("exact-word search", () => {
  test("splits a search into lower-cased words, each once, without the punctuation around them", () => {
    expect(searchWords('  "Regenerative" farming, FARMING  c++ C# ')).toEqual(["regenerative", "farming", "c++", "c#"]);
    expect(searchWords("…")).toEqual([]);
    expect(searchWords(Array.from({ length: 20 }, (_, i) => `w${i}`).join(" "))).toHaveLength(EXACT_WORDS_MAX);
  });

  test("matches each word whole, escaping regular-expression characters", () => {
    expect(wholeWordPatterns("farm c++")).toEqual([
      "(^|[^[:alnum:]_])farm($|[^[:alnum:]_])",
      "(^|[^[:alnum:]_])c\\+\\+($|[^[:alnum:]_])",
    ]);
  });
});
