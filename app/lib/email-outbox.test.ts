import { describe, expect, test } from "vitest";

import { choiceForNotification, firstNameOrThere, retryDelayMinutes, wantsEmail } from "./email-outbox";

describe("automated email rules", () => {
  test("a member is emailed only about what they ticked, while email notifications are on", () => {
    expect(wantsEmail({ emailNotifications: true, emailNotify: ["mention"] }, "mention")).toBe(true);
    expect(wantsEmail({ emailNotifications: true, emailNotify: ["mention"] }, "reply")).toBe(false);
    expect(wantsEmail({ emailNotifications: false, emailNotify: ["mention"] }, "mention")).toBe(false);
  });

  test("only notifications members can choose in Settings are emailed", () => {
    expect(choiceForNotification("everyone")).toBe("everyone");
    expect(choiceForNotification("comment")).toBe("comment");
    expect(choiceForNotification("report")).toBeNull();
    expect(choiceForNotification("incident")).toBeNull();
  });

  test("a failed email waits longer each try", () => {
    expect([1, 2, 3, 4].map(retryDelayMinutes)).toEqual([1, 4, 16, 64]);
  });

  test("a blank first name reads as “there”", () => {
    expect(firstNameOrThere("  ")).toBe("there");
    expect(firstNameOrThere(null)).toBe("there");
    expect(firstNameOrThere(" Ada ")).toBe("Ada");
  });
});
