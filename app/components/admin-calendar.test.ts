import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";

import { DayView, type CalendarItem } from "./admin-calendar";

const render = (items: CalendarItem[]) =>
  renderToString(
    createElement(MemoryRouter, null, createElement(DayView, {
      day: "2027-03-17", today: "2027-03-01", zone: "America/Toronto", items, calendars: ["admin", "own"], loadedAt: new Date("2027-03-01T12:00:00Z"), onAdd: () => {}, onOpen: () => {},
    })),
  );

test("a day shows its own things beside the team's: whole days at the top, the rest by time, nothing from other days", () => {
  const html = render([
    { id: "1", calendar: "admin", title: "Planning", href: null, startsAt: "2027-03-17T13:00:00Z", endsAt: "2027-03-17T14:00:00Z" },
    { id: "2", calendar: "own", title: "Holiday", href: null, first: "2027-03-16", last: "2027-03-17" },
    { id: "3", calendar: "own", title: "Dentist", href: "https://calendar.google.com/x", startsAt: "2027-03-17T15:00:00Z", endsAt: "2027-03-17T16:00:00Z" },
    { id: "4", calendar: "own", title: "Tomorrow", href: null, startsAt: "2027-03-18T15:00:00Z", endsAt: "2027-03-18T16:00:00Z" },
  ]);
  expect(html).toContain("My Google Calendar: Dentist, 11:00");
  expect(html).toContain("Organizing Team: Planning, 9:00");
  expect(html.indexOf("Holiday")).toBeLessThan(html.indexOf("Add an event at"));
  expect(html).not.toContain("Tomorrow");
});
