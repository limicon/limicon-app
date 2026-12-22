// @vitest-environment happy-dom
import { act, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { LIKE, type Reactions } from "~/lib/reactions";
import { show } from "../test/dom";
import { ReactionBar } from "./reaction-bar";

afterEach(() => vi.useRealTimers());

const none: Reactions = { counts: [], mine: null };
const bar = (reactions: Reactions, answer?: () => unknown, props: { compact?: boolean; readOnly?: boolean } = {}) =>
  show(<ReactionBar action="/members/community" fields={{ post: "7" }} who="/who?post=7" about="Ada's post" reactions={reactions} {...props} />, { answer });
const emoji = (sent: { fields: [string, string][] }[]) => sent.map((post) => Object.fromEntries(post.fields));

test("Like shows straight away, before the server answers, and goes back with the reason if it's refused", async () => {
  let refuse!: () => void;
  const { user, sent, getByRole, findByRole } = await bar(none, () => new Promise((resolve) => (refuse = () => resolve({ ok: false, problem: "That post is gone." }))));
  await user.click(getByRole("button", { name: "Like Ada's post" }));
  expect(getByRole("button", { name: /take back your reaction to Ada's post/ }).getAttribute("aria-pressed")).toBe("true");
  getByRole("button", { name: new RegExp(`Reactions to Ada's post: ${LIKE} 1`) });
  await vi.waitFor(() => expect(emoji(sent)).toEqual([{ intent: "react", post: "7", emoji: LIKE }]));
  refuse();
  expect((await findByRole("alert")).textContent).toBe("That post is gone.");
  getByRole("button", { name: "Like Ada's post" });
});

test("choosing the reaction already given takes it back, and the focus returns to the button that opened them", async () => {
  const { user, sent, getByRole, queryByRole } = await bar({ counts: [{ emoji: LIKE, count: 2 }], mine: LIKE });
  const more = getByRole("button", { name: "Choose a reaction to Ada's post" });
  await user.click(more);
  const quick = getByRole("group", { name: "Reactions" }).querySelector<HTMLButtonElement>("[aria-pressed=true]")!;
  quick.focus();
  await user.keyboard("{Enter}");
  expect(queryByRole("group", { name: "Reactions" })).toBeNull();
  expect(document.activeElement).toBe(more);
  await vi.waitFor(() => expect(emoji(sent)).toEqual([{ intent: "react", post: "7", emoji: "" }]));
});

test("resting the mouse opens the reactions; passing over, or a finger's tap, doesn't", async () => {
  vi.useFakeTimers();
  const { container, queryByRole, unmount } = await bar(none);
  const box = container.querySelector("div.relative")!;
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const open = () => queryByRole("group", { name: "Reactions" }) !== null;
  fireEvent.pointerEnter(box, { pointerType: "mouse" });
  wait(200);
  fireEvent.pointerLeave(box, { pointerType: "mouse" });
  wait(1000);
  fireEvent.pointerEnter(box, { pointerType: "touch" });
  wait(1000);
  expect(open()).toBe(false);
  fireEvent.pointerEnter(box, { pointerType: "mouse" });
  wait(400);
  expect(open()).toBe(true);
  fireEvent.pointerLeave(box, { pointerType: "mouse" });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("who reacted is listed on request, and a failure can be tried again", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValue(Response.json({ people: [{ id: "b", name: "Bo", avatarKey: null, emoji: "🎉" }] }));
  vi.stubGlobal("fetch", fetch);
  const { user, getByRole, findByText, findByRole, queryByRole } = await bar({ counts: [{ emoji: "🎉", count: 1 }], mine: null }, undefined, { readOnly: true });
  // Only the reactions so far: nothing to react with.
  expect(queryByRole("button", { name: /Choose a reaction/ })).toBeNull();
  const who = getByRole("button", { name: /See who reacted/ });
  await user.click(who);
  await findByText(/couldn't load who reacted/);
  await user.click(getByRole("button", { name: "Close" }));
  await user.click(who);
  expect((await findByRole("link", { name: "Bo" })).getAttribute("href")).toBe("/members/people/b");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/who?post=7", "/who?post=7"]);
});

test("resting the mouse on a reaction names three who gave it, and the rest take a click", async () => {
  const people = ["Ada", "Bo", "Cy", "Di", "Ed"].map((name) => ({ id: name, name, avatarKey: null, emoji: name === "Bo" ? "❤️" : LIKE }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people })));
  const { user, getByText, findByRole, getByRole, queryByRole } = await bar({ counts: [{ emoji: LIKE, count: 4 }, { emoji: "❤️", count: 1 }], mine: null }, undefined, { readOnly: true });
  // Found first, as the list behind the names has the same emojis.
  const [like, love, total] = [getByText(LIKE), getByText("❤️"), getByText("5")];
  fireEvent.pointerEnter(like, { pointerType: "mouse" });
  expect((await findByRole("tooltip")).textContent).toBe("Ada, Cy, Di +1 more");
  fireEvent.pointerEnter(love, { pointerType: "mouse" });
  await vi.waitFor(() => expect(getByRole("tooltip").textContent).toBe("Bo"));
  fireEvent.pointerEnter(total, { pointerType: "mouse" });
  await vi.waitFor(() => expect(getByRole("tooltip").textContent).toBe("Ada, Bo, Cy +2 more"));
  await user.click(getByRole("button", { name: "+2 more" }));
  expect(queryByRole("tooltip")).toBeNull();
  await findByRole("link", { name: "Ed" });
});
