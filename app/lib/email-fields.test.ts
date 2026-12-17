import { describe, expect, test } from "vitest";

import { fillDoc, fillText, unknownFields } from "./email-fields";
import type { RichDoc } from "./rich-text";

describe("email fields", () => {
  test("fill known fields, whatever their case and spacing, and leave others as typed", () => {
    expect(fillText("Hi {First  Name}, see {link} {nope} {", { "first name": "Ada", link: "https://x" })).toBe("Hi Ada, see https://x {nope} {");
  });

  test("fill a document's text and link addresses, keeping its marks", () => {
    const doc: RichDoc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hi {first name}", marks: [{ type: "bold" }, { type: "link", attrs: { href: "https://x/{first name}" } }] }] }],
    };
    expect(fillDoc(doc, { "first name": "Ada" })).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hi Ada", marks: [{ type: "bold" }, { type: "link", attrs: { href: "https://x/Ada" } }] }] }],
    });
  });

  test("name fields the email doesn't fill in, once each", () => {
    expect(unknownFields("{first name} {Frist name} {frist  name} {first Name}", ["first name"])).toEqual(["{Frist name}"]);
  });
});
