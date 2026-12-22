import { expect, test } from "vitest";

import type { RichDoc } from "./rich-text";
import { lastUpdatedLabel, withoutUpdatedLine } from "./site-documents.server";

const line = (...texts: string[]) => ({ type: "paragraph", content: texts.map((text) => ({ type: "text", text })) });

test("the date under a policy is the day in Toronto, not in UTC", () => {
  expect(lastUpdatedLabel(new Date("2027-03-02T03:30:00Z"))).toBe("Last updated 1 March 2027");
  expect(lastUpdatedLabel(new Date("2027-03-02T05:30:00Z"))).toBe("Last updated 2 March 2027");
});

test("a typed-in Last updated line goes, however it's formatted, but a sentence that mentions one stays", () => {
  const kept = line("We say when this was last updated below.");
  const doc = { type: "doc", content: [line("LAST ", "updated: May 2020"), kept, line(" Last updated 1 June")] } as unknown as RichDoc;
  expect(withoutUpdatedLine(doc)).toEqual({ type: "doc", content: [kept] });
  // A policy that was only that line is still a document.
  expect(withoutUpdatedLine({ type: "doc", content: [line("Last updated today")] } as unknown as RichDoc)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
});
