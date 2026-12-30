import { describe, expect, test } from "vitest";

import { joinPath } from "./attendance";
import { allowedReturn, CLEAR_RETURN_COOKIES, emailCallbackUrl, returnPath } from "./sign-in-return";

const ID = "0f8e2a3c-1b2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("allowedReturn", () => {
  test.each([
    "/liminal",
    "/liminal/about",
    "/liminal/host",
    "/liminal/host/new",
    "/liminal/members",
    `/liminal/events/${ID}`,
    `/liminal/host/${ID}`,
    `/members/schedule/${ID}/join`,
    "/members/incident",
    "/app",
  ])("allows %s", (path) => {
    expect(allowedReturn(path)).toBe(path);
  });

  test.each([
    // Other sites, and ways of writing them that browsers accept.
    "https://evil.example/liminal",
    "//evil.example",
    "//evil.example/liminal",
    "/\\evil.example",
    "/liminal\\evil.example",
    "/liminal//evil.example",
    "/liminal@evil.example",
    "/liminal.evil.example",
    "javascript:alert(1)",
    // The site's other pages, and ways of climbing to them.
    "/",
    "/admin",
    "/members",
    "/sign-out",
    "/members/incident/../../admin",
    "/members/incident?sent=1",
    "/liminal/../admin",
    "/liminal/%2e%2e/admin",
    `/members/schedule/${ID}`,
    `/members/schedule/${ID}/join/../../../../admin`,
    "/members/schedule/../join",
    "/members/schedule/not-an-id/join",
    // Liminal's addresses that aren't pages to come back to.
    "/liminal/sign-in",
    "/liminal/handoff",
    "/liminal/handoff/start",
    "/liminal/host/people",
    "/liminal/events/not-an-id",
    // Extras around an allowed page.
    "/liminal?next=//evil.example",
    "/liminal#x",
    "/liminal/",
    " /liminal",
    "/liminal\n",
    "/liminal\r\nSet-Cookie: a=b",
    `/members/schedule/${ID}/join\n`,
    `/members/schedule/${ID}/join?x=1`,
    "",
  ])("refuses %j", (value) => {
    expect(allowedReturn(value)).toBeNull();
  });

  test("refuses what isn't text, such as a missing field or a file", () => {
    for (const value of [null, undefined, 1, ["/liminal"], new File([], "/liminal")]) expect(allowedReturn(value)).toBeNull();
  });
});

describe("returnPath", () => {
  test("goes on to a Liminal Calendar page or a session's Join link, Liminal first", () => {
    expect(returnPath("a=1; liminal_return=%2Fliminal%2Fmembers")).toBe("/liminal/members");
    expect(returnPath(`join_return=${ID}`)).toBe(joinPath(ID));
    expect(returnPath(`join_return=${ID}; liminal_return=%2Fliminal`)).toBe("/liminal");
  });

  test("goes on to the Incident Report form", () => {
    expect(returnPath("a=1; join_return=incident; b=2")).toBe("/members/incident");
  });

  test("goes nowhere in particular without a cookie, or with one naming another page", () => {
    expect(returnPath(null)).toBeNull();
    expect(returnPath("liminal_return=; join_return=")).toBeNull();
    expect(returnPath("liminal_return=https%3A%2F%2Fexample.org; join_return=/admin")).toBeNull();
  });
});

test("an emailed link's callback carries an allowed page, or an empty one", () => {
  const callback = (to: string | null) => emailCallbackUrl("https://limicon.example/sign-in?join=x", to);
  expect(callback("/liminal/members")).toBe("https://limicon.example/auth/callback?next=/liminal/members");
  expect(callback(null)).toBe("https://limicon.example/auth/callback?next=");
  expect(callback("/admin")).toBe("https://limicon.example/auth/callback?next=");
});

test("clearing covers both cookies", () => {
  expect(CLEAR_RETURN_COOKIES.map((cookie) => cookie.split("=")[0])).toEqual(["liminal_return", "join_return"]);
  for (const cookie of CLEAR_RETURN_COOKIES) expect(cookie).toContain("Max-Age=0");
});
