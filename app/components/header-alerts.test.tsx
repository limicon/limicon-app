// @vitest-environment happy-dom
import { act, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { ChatMenu, NotificationBell, useAlertCounts, type AlertCounts } from "./header-alerts";

afterEach(() => vi.useRealTimers());

const post = { postId: 7, commentId: null, place: "community", excerpt: null, report: null, incident: null, actorAvatarKey: null, createdAt: "2030-01-01T10:00:00Z", read: false };
const mention = { ...post, id: 12, kind: "mention", actorName: "Ada" };
const reported = { ...post, id: 9, kind: "report", actorName: "Bo", read: true, report: { id: 3, kind: "comment", subjectName: "Cy", addressedAt: null, addressedByName: null } };

/** The bell's server: `list` is what it has, and `saved` what the page told it. */
function stubServer(list: unknown[] = [mention, reported]) {
  const saved: string[] = [];
  const server = { list, saved, fails: false };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (server.fails) return new Response(null, { status: 500 });
    if (init?.method !== "POST") return Response.json({ notifications: server.list, zone: "UTC" });
    const body = init.body as FormData;
    saved.push(`${String(body.get("intent"))} ${String(body.get("id"))}`);
    return new Response(null, { status: 204 });
  }));
  return server;
}

test("opening the bell lists what's new, says it was seen up to the newest, and clears the number", async () => {
  const server = stubServer();
  const onSeen = vi.fn();
  const { user, getByRole, findByRole } = await show(<NotificationBell count={2} onSeen={onSeen} />);
  await user.click(getByRole("button", { name: "Notifications, 2 new" }));
  const link = await findByRole("link", { name: /Ada mentioned you in a post \(new\)/ });
  expect(getByRole("link", { name: /Bo reported a comment by Cy.*Not addressed yet/ }).getAttribute("href")).toBe("/admin/reports#report-3");
  await vi.waitFor(() => expect(onSeen).toHaveBeenCalledTimes(1));
  expect(server.saved).toEqual(["seen 12"]);

  // Following one marks it read and closes the pop-up.
  await user.click(link);
  expect(server.saved).toEqual(["seen 12", "read 12"]);
  expect(getByRole("button", { name: /Notifications/ }).getAttribute("aria-expanded")).toBe("false");
});

test("Mark all as read takes the dots away only once it's saved", async () => {
  const server = stubServer();
  const { user, getByRole, findByRole, queryByRole } = await show(<NotificationBell count={0} onSeen={() => {}} />);
  await user.click(getByRole("button", { name: "Notifications" }));
  const all = await findByRole("button", { name: "Mark all as read" });
  server.fails = true;
  await user.click(all);
  await findByRole("alert");
  getByRole("link", { name: /\(new\)/ });
  server.fails = false;
  await user.click(all);
  await vi.waitFor(() => expect(queryByRole("link", { name: /\(new\)/ })).toBeNull());
  expect(server.saved.at(-1)).toBe("read-all 12");
});

test("with nothing to show the bell says so and saves nothing, and when it can't load it says that", async () => {
  const server = stubServer([]);
  const onSeen = vi.fn();
  const { user, getByRole, findByText, findByRole } = await show(<NotificationBell count={1} onSeen={onSeen} />);
  const bell = getByRole("button", { name: /Notifications/ });
  await user.click(bell);
  await findByText(/Nothing yet/);
  expect(server.saved).toEqual([]);
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(bell);
  server.fails = true;
  await user.click(bell);
  expect((await findByRole("alert")).textContent).toMatch(/Something went wrong/);
  expect(onSeen).not.toHaveBeenCalled();
});

test("the chat menu opens a dialog to find someone, and starts empty each time", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [{ id: "a", name: "Ada", avatarKey: null, isAdmin: false }] })));
  const { user, getByRole, findByRole, queryByRole } = await show(<ChatMenu count={0} />);
  const open = async () => {
    await user.click(getByRole("button", { name: "Chats" }));
    await user.click(getByRole("button", { name: "New chat" }));
    return getByRole("searchbox", { name: "To" }) as HTMLInputElement;
  };
  await user.type(await open(), "ad");
  expect((await findByRole("link", { name: /Ada/ })).getAttribute("href")).toBe("/members/chats/a");
  await user.click(getByRole("button", { name: "Cancel" }));
  expect(queryByRole("searchbox")).toBeNull();
  expect((await open()).value).toBe("");
});

test("a new group is made of the people chosen, and is started once however often it's pressed", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [{ id: "a", name: "Ada", avatarKey: null, isAdmin: false }, { id: "b", name: "Bo", avatarKey: null, isAdmin: false }] })));
  let refuse!: () => void;
  const { user, sent, getByRole, findByRole } = await show(<ChatMenu count={0} />, {
    answer: () => new Promise((resolve) => (refuse = () => resolve({ ok: false, problem: "Bo doesn't take messages." }))),
  });
  await user.click(getByRole("button", { name: "Chats" }));
  await user.click(getByRole("button", { name: "New group chat" }));
  await user.type(getByRole("textbox", { name: "Group name" }), "Dreamers");
  // Enter in the search looks for people; it doesn't start the group.
  await user.type(getByRole("searchbox", { name: "Add people" }), "o{Enter}");
  await user.click(await findByRole("button", { name: /^.*Ada$/ }));
  await user.click(getByRole("button", { name: /^.*Bo$/ }));
  await user.click(getByRole("button", { name: "Take out Ada" }));
  expect(sent).toEqual([]);
  await user.click(getByRole("button", { name: "Start group chat" }));
  await user.click(await findByRole("button", { name: "Starting…" }));
  await vi.waitFor(() => expect(sent).toEqual([{ method: "POST", path: "/members/chats", fields: [["name", "Dreamers"], ["person", "b"]] }]));
  refuse();
  expect((await findByRole("alert")).textContent).toBe("Bo doesn't take messages.");
  expect((getByRole("textbox", { name: "Group name" }) as HTMLInputElement).value).toBe("Dreamers");
});

test("the numbers are checked every 20 seconds, and a check begun before the page reloaded doesn't undo its newer ones", async () => {
  vi.useFakeTimers();
  let latest: AlertCounts = { notifications: 1, messages: 0 };
  let answer: (() => void) | null = null;
  const fetch = vi.fn(async () => {
    const body = { ...latest };
    if (answer) await new Promise<void>((resolve) => (answer = resolve));
    return Response.json(body);
  });
  vi.stubGlobal("fetch", fetch);
  const Counts = ({ loaded }: { loaded: AlertCounts }) => {
    const { counts, clearNotifications } = useAlertCounts(loaded);
    return <button type="button" onClick={clearNotifications}>{counts.notifications} and {counts.messages}</button>;
  };
  const page = render(<Counts loaded={{ notifications: 0, messages: 0 }} />);
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await wait(20_000);
  page.getByText("1 and 0");

  latest = { notifications: 1, messages: 9 };
  answer = () => {};
  await wait(20_000);
  page.rerender(<Counts loaded={{ notifications: 3, messages: 2 }} />);
  answer();
  await wait(0);
  page.getByText("3 and 2");
  act(() => page.getByRole("button").click());
  page.getByText("0 and 2");
  page.unmount();
  await wait(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});
