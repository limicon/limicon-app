import { describe, expect, test } from "vitest";

import { canResubscribe, describeStopped } from "./email-suppressions";

describe("stopped emails", () => {
  test("read as what stopped and why", () => {
    expect(describeStopped([{ stream: "updates", reason: "unsubscribe" }, { stream: "account-and-sessions", reason: "bounce" }])).toEqual([
      "New posts in Announcements: unsubscribed",
      "Tickets, hosting and emails from the team: their address bounced",
    ]);
  });

  test("can be started again unless the person marked one as spam", () => {
    expect(canResubscribe({ stream: "newsletters", reason: "unsubscribe" })).toBe(true);
    expect(canResubscribe({ stream: "newsletters", reason: "bounce" })).toBe(true);
    expect(canResubscribe({ stream: "newsletters", reason: "spam" })).toBe(false);
  });
});
