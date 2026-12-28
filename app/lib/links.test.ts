import { expect, test } from "vitest";

import { splitLinks } from "./links";

const links = (text: string) => splitLinks(text).flatMap(({ text, href }) => (href ? [[text, href]] : []));

test("finds web and email addresses, and keeps every character", () => {
  const text = "See https://docs.google.com/d/1?a=b#c, http://x.org or www.limicon.org.\nWrite to team@limicon.org!";
  expect(links(text)).toEqual([
    ["https://docs.google.com/d/1?a=b#c", "https://docs.google.com/d/1?a=b#c"],
    ["http://x.org", "http://x.org"],
    ["www.limicon.org", "https://www.limicon.org"],
    ["team@limicon.org", "mailto:team@limicon.org"],
  ]);
  expect(splitLinks(text).map((p) => p.text).join("")).toBe(text);
});

test("leaves the sentence's punctuation out of the address, but not the address's own brackets", () => {
  expect(links("(https://x.org/a).")).toEqual([["https://x.org/a", "https://x.org/a"]]);
  expect(links("https://en.wikipedia.org/wiki/Knot_(unit)")[0]![0]).toBe("https://en.wikipedia.org/wiki/Knot_(unit)");
  expect(links("(see https://en.wikipedia.org/wiki/Knot_(unit), maybe)")[0]![0]).toBe("https://en.wikipedia.org/wiki/Knot_(unit)");
});

test("an address holding @ is one link, not an email address", () => {
  expect(links("https://medium.com/@ada/post")).toEqual([["https://medium.com/@ada/post", "https://medium.com/@ada/post"]]);
});

test("leaves ordinary text alone, and links only to the web and email", () => {
  for (const text of ["", "e.g. this/that, 10:30", "https://", "https://...", "www.", "javascript:alert(1)", "Hi @Ada Lovelace"]) {
    expect(links(text)).toEqual([]);
  }
  expect(splitLinks("Hello")).toEqual([{ text: "Hello" }]);
});

test("a very long run of letters is read quickly", () => {
  const started = performance.now();
  splitLinks("a".repeat(100_000));
  splitLinks(`https://x.org/${")".repeat(20_000)}`);
  expect(performance.now() - started).toBeLessThan(1000);
});
