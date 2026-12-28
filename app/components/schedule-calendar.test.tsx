// @vitest-environment happy-dom
import { expect, test } from "vitest";

import type { ScheduledSession } from "../lib/schedule.server";
import { show } from "../test/dom";
import { MonthView, ThreeDayView } from "./schedule-calendar";

const session = (title: string, startsAt: string): ScheduledSession => ({
  id: crypto.randomUUID(), title, sessionTypes: ["dialog"], startsAt: new Date(startsAt), endsAt: new Date(Date.parse(startsAt) + 3600_000), timeZone: "UTC",
  city: null, hosts: ["Ada"], imageKey: null, hostAvatarKey: null, hostName: "Ada", eventImageKey: null, recurring: false, yearRound: false, description: null, descriptionDoc: null, myRsvp: null,
});
const month = () => show(
  <MonthView zone="UTC" date="2027-03-01" today="2027-03-01" sessions={[session("Opening", "2027-03-19T16:00:00Z"), session("Closing", "2027-03-20T16:00:00Z")]} />,
);

test("a date's pop-up stays open while someone presses its words, and closes when they go elsewhere", async () => {
  const page = await month();
  await page.user.click(page.getByRole("button", { name: /^Friday, March 19/ }));
  const popup = page.getByRole("dialog", { name: /March 19/ });
  expect(popup.textContent).toContain("Opening");

  await page.user.click(page.getByText("1 session", { selector: "[role=dialog] p" }));
  expect(page.queryByRole("dialog", { name: /March 19/ })).toBe(popup);

  await page.user.click(page.getByRole("button", { name: /^Saturday, March 20/ }));
  expect(page.getAllByRole("dialog").map((d) => d.textContent)).toEqual([expect.stringContaining("Closing")]);
});

test("Escape closes a date's pop-up and goes back to its date, without opening it again", async () => {
  const page = await month();
  const date = page.getByRole("button", { name: /^Friday, March 19/ });
  await page.user.click(date);
  await page.user.click(page.getByText("1 session", { selector: "[role=dialog] p" }));
  await page.user.keyboard("{Escape}");
  expect(page.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(date);
});

test("an all-day event is named under its date in 3 Day, not drawn over the hours", async () => {
  const retreat = { ...session("Retreat", "2027-03-19T00:00:00Z"), endsAt: new Date("2027-03-20T00:00:00Z"), meeting: { href: null, link: null, allDay: true } };
  const page = await show(<ThreeDayView zone="UTC" date="2027-03-19" today="2027-03-01" sessions={[retreat, session("Opening", "2027-03-19T16:00:00Z")]} />);
  expect(page.getByRole("heading", { level: 3, name: /Mar 19/ }).textContent).toContain("Retreat");
  expect(page.getAllByRole("listitem").map((item) => item.textContent).join()).not.toContain("Retreat");
});
