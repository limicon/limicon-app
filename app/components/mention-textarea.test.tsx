// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { MentionTextarea } from "./mention-textarea";

const ada = { id: "a", name: "Ada Lovelace", avatarKey: null };
const adam = { id: "m", name: "Adam Bo", avatarKey: null };

/** A search that answers with `people`, or as each request is let go by hand. */
function stubSearch(people = [ada, adam]) {
  const search = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ people }));
  vi.stubGlobal("fetch", search);
  return search;
}

async function box(props: Partial<Parameters<typeof MentionTextarea>[0]> = {}, busy = false) {
  const submitted = vi.fn();
  const page = await show(
    <form onSubmit={(event) => { event.preventDefault(); submitted([...new FormData(event.currentTarget)]); }}>
      <MentionTextarea name="body" id="body" label="Comment" canMentionEveryone={false} className="" {...props} />
      <button type="submit" disabled={busy}>Send</button>
    </form>,
  );
  const text = page.getByRole("combobox", { name: "Comment" }) as HTMLTextAreaElement;
  const tags = () => new FormData(page.container.querySelector("form")!).getAll(props.mentionName ?? "mention");
  return { ...page, text, tags, submitted };
}

test("choosing a suggestion with the keyboard writes the full name, and tags them while it's in the text", async () => {
  const search = stubSearch();
  const { user, text, tags, findByRole, queryByRole } = await box();
  await user.type(text, "Hi @ada");
  await findByRole("option", { name: /Ada Lovelace/ });
  expect(search.mock.calls.at(-1)![0]).toBe("/members/community/mentions?q=ada");
  await user.keyboard("{ArrowDown}");
  expect(text.getAttribute("aria-activedescendant")).toBe((await findByRole("option", { name: /Adam/ })).id);
  // Past the last one comes the first.
  await user.keyboard("{ArrowDown}{Enter}");
  expect(text.value).toBe("Hi @Ada Lovelace ");
  expect(tags()).toEqual(["a"]);
  expect(queryByRole("listbox")).toBeNull();

  await user.type(text, "{Backspace}{Backspace}");
  expect(tags()).toEqual([]);
  await user.type(text, "e");
  expect(tags()).toEqual(["a"]);
});

test("a click on a suggestion chooses it, and Escape closes the list without choosing", async () => {
  stubSearch();
  const { user, text, tags, findByRole, queryByRole } = await box();
  await user.type(text, "@ada");
  await findByRole("option", { name: /Adam/ });
  await user.keyboard("{Escape}");
  expect(queryByRole("listbox")).toBeNull();
  expect(text.value).toBe("@ada");

  await user.type(text, "m");
  await user.click(await findByRole("option", { name: /Adam/ }));
  expect(text.value).toBe("@Adam Bo ");
  expect(tags()).toEqual(["m"]);
});

test("a slow answer to earlier letters never replaces the newer one", async () => {
  const answers: Record<string, (people: unknown[]) => void> = {};
  vi.stubGlobal("fetch", vi.fn((url: string, { signal }: RequestInit) =>
    new Promise((resolve, reject) => {
      answers[new URL(url, "http://x").searchParams.get("q")!] = (people) => resolve(Response.json({ people }));
      signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })));
  const { user, text, findByRole, queryByRole } = await box();
  await user.type(text, "@a");
  await vi.waitFor(() => expect(answers.a).toBeDefined());
  await user.type(text, "dam");
  await vi.waitFor(() => expect(answers.adam).toBeDefined());
  answers.adam!([adam]);
  await findByRole("option", { name: /Adam/ });
  answers.a!([ada]);
  await Promise.resolve();
  expect(queryByRole("option", { name: /Ada Lovelace/ })).toBeNull();
});

test("@everyone is offered to admins alone, and isn't posted as a person", async () => {
  stubSearch([]);
  const admin = await box({ canMentionEveryone: true });
  await admin.user.type(admin.text, "@every");
  await admin.user.click(await admin.findByRole("option", { name: /@everyone/ }));
  expect(admin.text.value).toBe("@everyone ");
  expect(admin.tags()).toEqual([]);
  admin.unmount();

  const search = stubSearch([]);
  const member = await box();
  await member.user.type(member.text, "@every");
  await vi.waitFor(() => expect(search).toHaveBeenCalled());
  expect(member.queryByRole("option")).toBeNull();
});

test("given the people to suggest, it asks no server", async () => {
  const search = stubSearch();
  const { user, text, tags, findByRole } = await box({ people: [{ id: "l", name: "Lin Ø" }], mentionName: "person" });
  await user.type(text, "@li");
  await findByRole("option", { name: "Lin Ø" });
  await user.keyboard("{Tab}");
  expect(tags()).toEqual(["l"]);
  expect(search).not.toHaveBeenCalled();
});

test("teams with someone on them are offered, and one isn't posted as a person", async () => {
  const { user, text, tags, findByRole } = await box({ people: [{ id: "l", name: "Lin", teams: ["tech"] }] });
  await user.type(text, "@team");
  await user.click(await findByRole("option", { name: /@Tech Team/ }));
  expect(text.value).toBe("@Tech Team ");
  expect(tags()).toEqual([]);
});

test("Enter sends a comment with words or a picture, and Shift+Enter starts a line", async () => {
  const { user, text, submitted, unmount } = await box({ submitOnEnter: true });
  await user.type(text, "  {Enter}");
  expect(submitted).not.toHaveBeenCalled();
  await user.type(text, "One{Shift>}{Enter}{/Shift}two{Enter}");
  expect(submitted).toHaveBeenCalledTimes(1);
  expect(submitted.mock.calls[0]![0]).toEqual([["body", "  One\ntwo"]]);
  unmount();

  const picture = await box({ submitOnEnter: true, canSendEmpty: true });
  await picture.user.type(picture.text, "{Enter}");
  expect(picture.submitted).toHaveBeenCalledTimes(1);
});

test("Enter doesn't send while a comment is on its way, or while the keyboard is composing a word", async () => {
  const sending = await box({ submitOnEnter: true, defaultValue: "Hello" }, true);
  await sending.user.type(sending.text, "{Enter}");
  expect(sending.submitted).not.toHaveBeenCalled();
  sending.unmount();

  const { text, submitted } = await box({ submitOnEnter: true, defaultValue: "こん" });
  fireEvent.keyDown(text, { key: "Enter", isComposing: true });
  expect(submitted).not.toHaveBeenCalled();
});

test("a tag that works turns blue as it's written, and goes back once its name is broken", async () => {
  stubSearch();
  const { user, text, container, findByRole } = await box({ canMentionEveryone: true });
  const blue = () => [...container.querySelectorAll(".tag-typed")].map((tag) => tag.textContent);
  await user.type(text, "Hi @ada");
  expect(blue()).toEqual([]);
  await user.click(await findByRole("option", { name: /Ada Lovelace/ }));
  expect(blue()).toEqual(["@Ada Lovelace"]);
  await user.type(text, "and @everyone");
  expect(blue()).toEqual(["@Ada Lovelace", "@everyone"]);
  // The colored copy says exactly what the box does.
  expect(container.querySelector(".tags-over")!.textContent!.replace("\u200b", "")).toBe(text.value);

  await user.clear(text);
  await user.type(text, "@Ada Lovelac");
  expect(blue()).toEqual([]);
  expect(text.classList.contains("tags-colored")).toBe(false);
});
