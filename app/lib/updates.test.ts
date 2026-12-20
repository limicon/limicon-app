import { describe, expect, test } from "vitest";

import { plainToRichText } from "./rich-text";
import { checkComment, checkPostForm, checkTemplate, checkTemplateName, COMMENT_MAX, POST_TITLE_MAX, TEMPLATE_NAME_MAX } from "./updates";

const form = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe("checkPostForm", () => {
  test("accepts a title and body", () => {
    const body = JSON.stringify(plainToRichText("Hello"));
    expect(checkPostForm(form({ title: " News ", body }))).toMatchObject({ ok: true, title: "News" });
  });

  test("needs a title and some writing", () => {
    expect(checkPostForm(form({ title: "", body: "" }))).toMatchObject({
      ok: false,
      errors: { title: "Give the post a title.", body: "Write something in the post." },
    });
  });
});

describe("templates", () => {
  test("need some writing, but not a title for the post", () => {
    const body = JSON.stringify(plainToRichText("Hello"));
    expect(checkTemplate(form({ title: " ", body }))).toMatchObject({ ok: true, title: "" });
    expect(checkTemplate(form({ title: "News", body: "" }))).toMatchObject({ ok: false });
    expect(checkTemplate(form({ title: "x".repeat(POST_TITLE_MAX + 1), body }))).toMatchObject({ ok: false });
  });

  test("need a name that isn't too long", () => {
    expect(checkTemplateName("  Weekly \n news ")).toEqual({ ok: true, name: "Weekly news" });
    expect(checkTemplateName("  ")).toMatchObject({ ok: false });
    expect(checkTemplateName("x".repeat(TEMPLATE_NAME_MAX + 1))).toMatchObject({ ok: false });
  });
});

describe("checkComment", () => {
  test("trims and limits comments", () => {
    expect(checkComment("  Nice  ")).toEqual({ ok: true, body: "Nice" });
    expect(checkComment("   ")).toMatchObject({ ok: false });
    expect(checkComment("   ", true)).toEqual({ ok: true, body: "" });
    expect(checkComment("x".repeat(COMMENT_MAX + 1))).toMatchObject({ ok: false });
  });
});
