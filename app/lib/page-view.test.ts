import { expect, test } from "vitest";

import { arrivedFrom, routePattern, widthOf } from "./page-view";

test("a screen that isn't offered Immersive is small, and tablets and computers aren't", () => {
  expect([widthOf(true, 390), widthOf(false, 820), widthOf(false, 1440)]).toEqual(["small", "medium", "large"]);
});

test("a page's pattern hides whose page it was, and leaves the fixed parts alone", () => {
  expect(routePattern("/", {})).toBe("/");
  expect(routePattern("/members/people/3f2a/", { profileId: "3f2a" })).toBe("/members/people/:profileId");
  expect(routePattern("/members/feedback/host/3f2a", { kind: "host", sessionId: "3f2a" })).toBe("/members/feedback/:kind/:sessionId");
  expect(routePattern("/members/forms/forms", { slug: "forms" })).toBe("/members/forms/:slug");
  expect(routePattern("/caf%C3%A9", { slug: "café" })).toBe("/:slug");
});

test("where a visitor came from is kept only as a kind of place", () => {
  const from = (referrer: string) => arrivedFrom(referrer, "app.example");
  expect(from("https://app.example/faq")).toBe("limicon");
  expect(from("https://www.limicon.org/")).toBe("limicon");
  expect(from("https://www.google.co.uk/")).toBe("search");
  expect(from("https://mail.google.com/mail/u/0")).toBe("email");
  expect(from("https://l.facebook.com/l.php")).toBe("social");
  expect(from("https://accounts.google.com/")).toBe("other");
  expect(from("https://notgoogle.example/")).toBe("other");
  expect(from("")).toBe("other");
});
