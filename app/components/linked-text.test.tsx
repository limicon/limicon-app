// @vitest-environment happy-dom
import { expect, test } from "vitest";

import { show } from "../test/dom";
import { FaqAnswer } from "./faq-answer";
import { MentionText } from "./mention-text";
import { RichText } from "./rich-text";
import { Words } from "./words";

const ada = { id: "a", name: "Ada" };
const said = (text: string, marks?: { type: "link"; attrs: { href: string } }[]) => ({
  type: "doc" as const,
  content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text, ...(marks ? { marks } : {}) }] }],
});

test("a comment's pasted address opens in a new tab, and its tags still link to profiles", async () => {
  const { getAllByRole } = await show(<MentionText body="@Ada see https://medium.com/@Ada." mentions={[ada]} />);
  const [tag, address, ...more] = getAllByRole("link") as HTMLAnchorElement[];
  expect(tag!.getAttribute("href")).toBe("/members/people/a");
  expect([address!.getAttribute("href"), address!.target, address!.rel]).toEqual(["https://medium.com/@Ada", "_blank", "noopener noreferrer"]);
  expect(more).toEqual([]);
});

test("formatted text links the addresses in it, but not one already in a link", async () => {
  const typed = await show(<RichText doc={said("See https://x.org/a")} />);
  expect(typed.getByRole("link", { name: "https://x.org/a" })).toBeTruthy();
  typed.unmount();
  const linked = await show(<RichText doc={said("https://x.org/a", [{ type: "link", attrs: { href: "https://x.org/b" } }])} />);
  expect((linked.getAllByRole("link") as HTMLAnchorElement[]).map((a) => a.getAttribute("href"))).toEqual(["https://x.org/b"]);
  linked.unmount();
  const inside = await show(<RichText doc={said("https://x.org/a")} inLink />);
  expect(inside.queryByRole("link")).toBeNull();
});

test("admins' own words link web and email addresses", async () => {
  const words = await show(<p><Words text="Sent to {email}. Read www.limicon.org or write to team@limicon.org" email="ada@x.org" /></p>);
  expect((words.getAllByRole("link") as HTMLAnchorElement[]).map((a) => a.getAttribute("href"))).toEqual(["https://www.limicon.org", "mailto:team@limicon.org"]);
  expect(words.getByText("ada@x.org").tagName).toBe("STRONG");
  words.unmount();
  const faq = await show(<FaqAnswer text={"One\n\nhttps://x.org"} />);
  expect(faq.getByRole("link", { name: "https://x.org" })).toBeTruthy();
});
