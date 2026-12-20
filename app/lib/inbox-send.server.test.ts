import { afterEach, expect, test, vi } from "vitest";

import { sendInboxEmail } from "./inbox-send.server";

const email = { From: "team@limicon.org", To: "", Subject: "Hi", TextBody: "Hello" };
const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

test("a group gets an email each, with only their own address on it, and refusals are counted", async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer([{ ErrorCode: 0 }, { ErrorCode: 406 }]));
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sendInboxEmail("token", ["ada@example.org", "bo@example.org"], email)).toEqual({ refused: 1 });
  expect(fetch).toHaveBeenCalledTimes(1);
  const sent = JSON.parse(fetch.mock.calls[0]![1].body as string) as { To: string; MessageStream: string }[];
  expect(sent.map((m) => [m.To, m.MessageStream])).toEqual([["ada@example.org", "account-and-sessions"], ["bo@example.org", "account-and-sessions"]]);
});

test("one address is one email; nobody, or everyone refused, is a failure", async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer({ MessageID: "m" }));
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sendInboxEmail("token", ["ada@example.org"], email)).toEqual({ refused: 0 });
  expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toMatchObject({ To: "ada@example.org" });
  await expect(sendInboxEmail("token", [], email)).rejects.toThrow("Nobody");
  fetch.mockImplementation(async () => answer([{ ErrorCode: 406 }, { ErrorCode: 406 }]));
  await expect(sendInboxEmail("token", ["ada@example.org", "bo@example.org"], email)).rejects.toThrow("refused every");
});
