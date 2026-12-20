import { describe, expect, it } from "vitest";

import { blocksOf, builtInFormat, type QuestionBlock } from "~/lib/form-blocks";
import { FORMS, type FormId } from "~/lib/form-wording";

const allBlocks = (id: FormId) => FORMS[id].sections.flatMap((section) => blocksOf(id, section.items));
const question = (id: FormId, key: string) =>
  allBlocks(id).find((b): b is QuestionBlock => b.type === "question" && b.question.key === key)!;

describe("blocksOf", () => {
  it("puts a question's hint and choices in its box", () => {
    const types = question("incident", "types");
    expect(types.format).toBe("many");
    expect(types.hints.map((h) => h.key)).toEqual(["types.help"]);
    expect(types.choices.length).toBeGreaterThan(3);
    expect(types.choices.every((c) => c.key.startsWith("types."))).toBe(true);
  });

  it("keeps paragraphs in boxes of their own", () => {
    const keys = allBlocks("incident").flatMap((b) => (b.type === "text" ? [b.item.key] : []));
    expect(keys).toEqual(expect.arrayContaining(["intro", "emergency", "factual", "people.intro", "people.tags"]));
  });

  it("shows shared choices under both questions", () => {
    const a = question("incident", "affectedRoles");
    const b = question("incident", "othersRoles");
    expect(a.choices.length).toBeGreaterThan(0);
    expect(b.choices.map((c) => c.key)).toEqual(a.choices.map((c) => c.key));
    expect(a.shared && b.shared).toBe(true);
    expect(question("incident", "resolutionAttempted").choices.map((c) => c.key)).toEqual(question("incident", "resolved").choices.map((c) => c.key));
  });

  it("gives choices that come later in the wording to the question they belong to", () => {
    expect(question("session-content", "recording").choices.map((c) => c.key)).toEqual(["link", "file"]);
    expect(question("session-content", "linkLabel").choices).toEqual([]);
  });

  it("covers every item of every form exactly once, shared choices aside", () => {
    for (const id of Object.keys(FORMS) as FormId[]) {
      const keys = allBlocks(id).flatMap((b) => (b.type === "text" ? [b.item.key] : [b.question.key, ...b.hints.map((h) => h.key), ...b.choices.map((c) => c.key)]));
      const items = FORMS[id].sections.flatMap((s) => s.items.map((i) => i.key));
      expect(new Set(keys)).toEqual(new Set(items));
    }
  });
});

describe("builtInFormat", () => {
  it("defaults to a short answer", () => {
    expect(builtInFormat("incident", "placeDetails")).toBe("short");
    expect(builtInFormat("incident", "occurredOn")).toBe("date");
  });
});
