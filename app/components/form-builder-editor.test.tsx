// @vitest-environment happy-dom
import { useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";

import type { AddedQuestion, AddedSection, conditionSources } from "~/lib/form-builder";
import { show } from "../test/dom";
import { moved, QuestionList, SectionEditor } from "./form-builder-editor";

const question = (id: string, change: Partial<AddedQuestion> = {}): AddedQuestion => ({ id, kind: "short", label: `Question ${id}`, help: "", required: false, options: [], ...change });
beforeEach(() => {
  vi.stubGlobal("confirm", () => true);
});

async function list(start: AddedQuestion[], errors: Record<string, string> = {}) {
  let now = start;
  function Page() {
    const [questions, setQuestions] = useState(start);
    now = questions;
    return <QuestionList questions={questions} errors={errors} onChange={setQuestions} />;
  }
  return { ...(await show(<Page />)), now: () => now };
}

test("moving swaps neighbors and leaves the list it was given alone", () => {
  const letters = ["a", "b", "c"];
  expect(moved(letters, 1, -1)).toEqual(["b", "a", "c"]);
  expect(moved(letters, 1, 1)).toEqual(["a", "c", "b"]);
  expect(letters).toEqual(["a", "b", "c"]);
});

test("questions are added open for writing, moved and deleted", async () => {
  const { user, now, getByRole } = await list([question("a"), question("b")]);
  expect((getByRole("button", { name: "Move “Question a” up" }) as HTMLButtonElement).disabled).toBe(true);
  await user.click(getByRole("button", { name: "Move “Question a” down" }));
  expect(now().map((q) => q.id)).toEqual(["b", "a"]);
  await user.click(getByRole("button", { name: "Delete the question “Question b”" }));
  await user.click(getByRole("button", { name: "+ Add a question here" }));
  await user.type(getByRole("textbox", { name: "Question:" }), "Why?");
  expect(now().map((q) => q.label)).toEqual(["Question a", "Why?"]);
});

test("changing a question's format keeps its choices between formats with choices, and drops them otherwise", async () => {
  const options = [{ key: "x", label: "Yes" }, { key: "y", label: "No" }];
  const { user, now, getByRole } = await list([question("a", { kind: "one", options, required: true })]);
  await user.click(getByRole("button", { name: /Edit question/ }));
  const format = getByRole("combobox", { name: "Format:" });
  await user.selectOptions(format, "dropdown");
  expect(now()[0]).toMatchObject({ kind: "dropdown", options });
  await user.selectOptions(format, "text");
  // Text has no answer, so it can't need one.
  expect(now()[0]).toMatchObject({ kind: "text", options: [], required: false });
  await user.selectOptions(format, "many");
  expect(now()[0]!.options).toEqual([{ key: expect.any(String), label: "" }]);
});

test("Enter in a choice adds the next one and puts the cursor in it", async () => {
  const { user, now, getByRole } = await list([question("a", { kind: "one", options: [{ key: "x", label: "Yes" }] })]);
  await user.click(getByRole("button", { name: /Edit question/ }));
  await user.type(getByRole("textbox", { name: "Option 1" }), "{Enter}");
  await vi.waitFor(() => expect(document.activeElement).toBe(getByRole("textbox", { name: "Option 2" })));
  await user.keyboard("No");
  await user.click(getByRole("button", { name: "Move option 2 up" }));
  expect(now()[0]!.options.map((o) => o.label)).toEqual(["No", "Yes"]);
});

test("a question with a problem stays open, whether the problem is its own or one of its choices'", async () => {
  const { getByRole } = await list([question("a", { kind: "one", options: [{ key: "x", label: "" }] })], { "x.label": "Write this choice." });
  expect((getByRole("button", { name: "Done editing “Question a”" }) as HTMLButtonElement).disabled).toBe(true);
  expect(getByRole("textbox", { name: "Option 1" }).getAttribute("aria-invalid")).toBe("true");
});

test("a section's condition starts over when it follows another question, and one whose question is gone says so", async () => {
  const sources = [
    { field: "f1", label: "Coming?", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
    { field: "f2", label: "Staying?", options: [{ value: "all", label: "All week" }] },
  ] as unknown as ReturnType<typeof conditionSources>;
  const start: AddedSection = { id: "s", heading: "Travel", intro: "", showIf: { field: "deleted", values: ["1"] }, questions: [] };
  let now = start;
  function Page() {
    const [section, setSection] = useState(start);
    now = section;
    return <SectionEditor section={section} sources={sources} errors={{}} first last onMove={() => {}} onRemove={() => {}} onChange={(change) => setSection({ ...section, ...change })} />;
  }
  const { user, getByRole } = await show(<Page />);
  const when = getByRole("combobox", { name: "Show this section" });
  getByRole("option", { name: "A question that's gone", selected: true });
  await user.selectOptions(when, "f1");
  await user.click(getByRole("checkbox", { name: "Yes" }));
  await user.click(getByRole("checkbox", { name: "No" }));
  await user.click(getByRole("checkbox", { name: "Yes" }));
  expect(now.showIf).toEqual({ field: "f1", values: ["no"] });
  await user.selectOptions(when, "f2");
  expect(now.showIf).toEqual({ field: "f2", values: [] });
  await user.selectOptions(when, "");
  expect(now.showIf).toBeNull();
});
