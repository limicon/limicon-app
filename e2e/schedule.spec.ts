import { expect, test } from "@playwright/test";

import { createAccount, expectNews, giveTicket, newEmail, publishSession, rsvpTo, setName, signIn, withDb } from "./support";

// A member in London, looking at sessions a Toronto host entered.
test.use({ timezoneId: "Europe/London" });

test("members browse, search and open sessions in their own time zone, and see new ones appear", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await setName(email, "Ada", `Lovelace-${run}`);

  // 12:00 in Toronto on 17 March 2027 (daylight time) is 16:00 in London (still GMT).
  const id = await publishSession({
    hostEmail: email,
    title: `Thresholds ${run}`,
    startsAt: "2027-03-17T16:00:00Z",
    minutes: 90,
    timeZone: "America/Toronto",
    meetingLink: "https://zoom.us/j/123",
  });
  await publishSession({
    hostEmail: email,
    title: `Games ${run}`,
    types: ["fun"],
    startsAt: "2027-03-18T16:00:00Z",
    minutes: 60,
    timeZone: "America/Toronto",
  });

  // My Schedule shows only this test's sessions, not everything earlier runs left in the database.
  await page.goto("/members/schedule?view=mine");
  // The page learns the browser's zone on its first visit.
  await expect(page.getByText("Times are shown in Europe/London")).toBeVisible();
  await expect(page.getByRole("list", { name: "Session type colors" })).toContainText("Dialog/Inquiry");

  // Search and filters start closed, so the schedule comes first. Search by host name.
  const filters = page.getByRole("group").filter({ hasText: "Search and filters" });
  await expect(page.getByLabel("Search")).toBeHidden();
  await page.getByText("Search and filters").click();
  await page.getByLabel("Search").fill(`lovelace-${run}`);
  await page.getByRole("button", { name: "Search" }).click();
  const thresholds = page.getByRole("article", { name: `Thresholds ${run}` });
  await expect(thresholds).toContainText("4:00");
  await expect(thresholds).toContainText("5:30 PM");
  await expect(thresholds).toContainText(`With Ada Lovelace-${run}`);
  await expect(page.getByRole("heading", { name: "Wednesday, March 17" })).toBeVisible();

  // Filter by session type.
  await page.getByLabel("Session type", { exact: true }).selectOption("Fun!");
  await expect(page.getByRole("article", { name: `Games ${run}` })).toBeVisible();
  await expect(thresholds).toHaveCount(0);
  // Filters stay open while applied, and say how many.
  await expect(filters).toContainText("(2 applied)");

  // A session's page shows its Join link, and the host's own time beside the viewer's.
  await page.goto(`/members/schedule/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: `Thresholds ${run}` })).toBeVisible();
  await expect(page.getByText(/Wednesday, March 17.*4:00.*5:30\sPM GMT/)).toBeVisible();
  await expect(page.getByText(/Host's time: .*12:00.*1:30\sPM EDT/)).toBeVisible();
  await expect(page.getByRole("link", { name: `Join Thresholds ${run}` })).toHaveAttribute("href", new RegExp(`/members/schedule/${id}/join$`));
  // Sessions default to recordings shared with this edition's members.
  await expect(page.getByText(/^Recorded, shared with Limicon \d{4} members$/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit this session" })).toBeVisible();

  // A session published while the schedule is open appears without a reload (CAL-4).
  await page.goto(`/members/schedule?q=${run}`);
  await expect(page.getByRole("article", { name: `Thresholds ${run}` })).toBeVisible();
  await publishSession({
    hostEmail: email,
    title: `Arrived later ${run}`,
    startsAt: "2027-03-19T16:00:00Z",
    minutes: 60,
    timeZone: "America/Toronto",
  });
  await expectNews(page, () => expect(page.getByRole("article", { name: `Arrived later ${run}` })).toBeVisible({ timeout: 1000 }));

  // The schedule names its zone, and Settings is where members change it.
  await expect(page.getByLabel("Show times in")).toHaveCount(0);
});

test("members pick their time zone in Settings, or follow their device's", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await publishSession({
    hostEmail: email,
    title: `Zoned ${run}`,
    startsAt: "2027-03-17T16:00:00Z",
    minutes: 60,
    timeZone: "UTC",
  });
  // React reports a page whose text differs between the server and the browser, such as "GMT" and "GMT+0".
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const save = async (zone: string) => {
    await page.goto("/members/settings");
    await page.getByLabel("Show times in").selectOption(zone);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Show times in")).toHaveValue(zone);
    await page.goto(`/members/schedule?q=${run}`);
  };

  await page.goto("/members/settings");
  await expect(page.getByLabel("Show times in")).toHaveValue("");
  await save("Asia/Tokyo");
  await expect(page.getByText("Times are shown in Asia/Tokyo")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Thursday, March 18" })).toBeVisible();

  await save("");
  await expect(page.getByText("Times are shown in Europe/London (GMT).")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wednesday, March 17" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("members RSVP in one click and find those sessions, and their own, on My Schedule", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  // Another member hosts the sessions this one RSVPs to: hosts are going without RSVPing.
  const otherHost = newEmail();
  await createAccount(otherHost);
  await signIn(page, request, email);
  await giveTicket(email);
  const session = (title: string, startsAt: string, hostEmail = otherHost) =>
    publishSession({ hostEmail, title, startsAt, minutes: 60, timeZone: "UTC" });
  const id = await session(`Going ${run}`, "2027-03-17T16:00:00Z");
  await session(`Not going ${run}`, "2027-03-18T16:00:00Z");
  await session(`Hosting ${run}`, "2027-03-19T16:00:00Z", email);

  await page.goto(`/members/schedule?q=${run}`);
  const going = page.getByRole("article", { name: `Going ${run}` });
  await going.getByRole("button", { name: `RSVP for Going ${run}` }).click();
  await expect(going.getByText("Going", { exact: true })).toBeVisible();
  const hosting = page.getByRole("article", { name: `Hosting ${run}` });
  await expect(hosting.getByText("Going · You're hosting")).toBeVisible();
  await expect(hosting.getByRole("button")).toHaveCount(0);

  // My Schedule clears the search, and shows the session RSVPed to and the one hosted.
  await page.getByRole("link", { name: "My Schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My Schedule" })).toBeVisible();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole("article", { name: `Going ${run}` })).toBeVisible();
  await expect(page.getByRole("article", { name: `Hosting ${run}` })).toBeVisible();
  await expect(page.getByRole("article", { name: `Not going ${run}` })).toHaveCount(0);

  // The session's page counts the RSVP beside its host, and cancelling takes it off My Schedule.
  await page.goto(`/members/schedule/${id}`);
  await expect(page.getByText("1 going, plus the host")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: `Cancel your RSVP to Going ${run}` }).click();
  await expect(page.getByText("0 going, plus the host")).toBeVisible();
  await page.goto(`/members/schedule?view=mine&q=${run}`);
  await expect(page.getByRole("heading", { level: 1, name: "My Schedule" })).toBeVisible();
  await expect(page.getByRole("article", { name: `Going ${run}` })).toHaveCount(0);
});

test("members switch between the list, 3 Day and Monthly views, and move through the days", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  const session = (title: string, startsAt: string, minutes = 60) =>
    publishSession({ hostEmail: email, title, startsAt, minutes, timeZone: "America/Toronto" });
  // Two at once on 17 March, 16:00 London time, and one the next day.
  const id = await session(`Thresholds ${run}`, "2027-03-17T16:00:00Z", 90);
  await session(`Overlap ${run}`, "2027-03-17T16:30:00Z");
  await session(`Games ${run}`, "2027-03-18T16:00:00Z");
  await session(`Late ${run}`, "2027-03-31T16:00:00Z");

  await page.goto(`/members/schedule?q=${run}`);
  await expect(page.getByRole("link", { name: "List", exact: true })).toHaveAttribute("aria-current", "page");

  // Switching layout clears the search, and keeps the layout and days in the URL.
  await page.getByRole("link", { name: "3 Day" }).click();
  await expect(page).toHaveURL(/layout=3day/);
  await expect(page).not.toHaveURL(/q=/);
  await page.goto(`/members/schedule?q=${run}&layout=3day&date=2027-03-16`);
  await expect(page.getByRole("heading", { name: "March 16 – 18, 2027" })).toBeVisible();
  const wednesday = page.getByRole("list", { name: /Wednesday, Mar 17/ });
  await expect(wednesday.getByRole("link", { name: new RegExp(`Thresholds ${run}.*4:00`) })).toBeVisible();
  await expect(wednesday.getByRole("link", { name: new RegExp(`Overlap ${run}`) })).toBeVisible();
  await expect(page.getByLabel("When")).toHaveCount(0);
  await page.getByRole("link", { name: "Next 3 days" }).click();
  await expect(page).toHaveURL(/date=2027-03-19/);
  await expect(page.getByText("No sessions on these days.")).toBeVisible();
  await page.getByRole("link", { name: "Previous 3 days" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`Games ${run}`) })).toBeVisible();

  // Monthly opens on the same month; hovering a date lists its sessions with links.
  await page.getByRole("link", { name: "Monthly" }).click();
  await expect(page).toHaveURL(/layout=month&date=2027-03-16/);
  // The schedule now opens on Monthly, the member's last pick. Other tests' sessions share the
  // month, so search again.
  await page.goto(`/members/schedule?q=${run}&date=2027-03-16`);
  await expect(page.getByRole("link", { name: "Monthly" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "March 2027" })).toBeVisible();
  const date = page.getByRole("button", { name: "Wednesday, March 17, 2 sessions" });
  await date.hover();
  const popup = page.getByRole("dialog", { name: /Wednesday, March 17/ });
  await expect(popup.getByRole("link", { name: `Thresholds ${run}` })).toBeVisible();
  await expect(popup).toContainText(/4:00\s*–\s*5:30\sPM/);
  await page.mouse.move(0, 0);
  await expect(popup).toHaveCount(0);

  // By keyboard: focus opens it, Escape closes it.
  await date.focus();
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(date).toBeFocused();
  await page.keyboard.press("Enter");
  await popup.getByRole("link", { name: `Thresholds ${run}` }).click();
  await expect(page).toHaveURL(`/members/schedule/${id}`);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "March 2027" })).toBeVisible();

  // A date at the bottom of the window opens its pop-up above it, so it fits without scrolling.
  await page.setViewportSize({ width: 1280, height: 720 });
  const late = page.getByRole("button", { name: "Wednesday, March 31, 1 session" });
  await late.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await late.hover();
  const latePopup = page.getByRole("dialog", { name: /Wednesday, March 31/ });
  await expect(latePopup.getByRole("link", { name: `Late ${run}` })).toBeVisible();
  const box = (await latePopup.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(720);
  await page.mouse.move(0, 0);

  // A session published while the month is open appears without a reload (CAL-4).
  await session(`Arrived later ${run}`, "2027-03-19T16:00:00Z");
  await expectNews(page, () => expect(page.getByRole("button", { name: "Friday, March 19, 1 session" })).toBeVisible({ timeout: 1000 }));

  await page.getByRole("link", { name: "April" }).click();
  await expect(page.getByRole("heading", { name: "April 2027" })).toBeVisible();
  await expect(page.getByText("No sessions this month.")).toBeVisible();
});

test("the Join link appears only after RSVPing, records who joins, and RSVP and Join opens it near the start", async ({ page, context, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  const host = newEmail();
  await createAccount(host);
  await signIn(page, request, email);
  await giveTicket(email);
  const link = (name: string) => `https://meet.example/${name}-${run}`;
  const session = (title: string, startsAt: string, name: string) =>
    publishSession({ hostEmail: host, title, startsAt, minutes: 60, timeZone: "UTC", meetingLink: link(name) });

  // Well before the start: RSVP, and the Join link takes the button's place. The meeting's own
  // address never reaches the page.
  const later = await session(`Later ${run}`, "2027-03-17T16:00:00Z", "later");
  const response = await page.goto(`/members/schedule/${later}`);
  expect(await response!.text()).not.toContain("meet.example");
  const howToJoin = page.getByRole("region", { name: "How to join" });
  await expect(page.getByRole("button", { name: /RSVP/ })).toHaveCount(1);
  await howToJoin.getByRole("button", { name: `RSVP for Later ${run}` }).click();
  await expect(howToJoin.getByRole("link", { name: `Join Later ${run}` })).toBeVisible();
  await expect(howToJoin.getByRole("button")).toHaveCount(0);
  expect(await page.content()).not.toContain("meet.example");

  // Cancelling takes the link away again, and the Join link then goes to the session's page.
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: `Cancel your RSVP to Later ${run}` }).click();
  await expect(howToJoin.getByRole("button", { name: `RSVP for Later ${run}` })).toBeVisible();
  await expect(howToJoin.getByRole("link", { name: `Join Later ${run}` })).toHaveCount(0);
  await page.goto(`/members/schedule/${later}/join`);
  await expect(page).toHaveURL(new RegExp(`/members/schedule/${later}$`));

  // Within 15 minutes of the start: one click RSVPs and opens the meeting, through the Join link.
  // Playwright can't stand in for a page reached by a redirect, so this waits for the request.
  const soon = await session(`Soon ${run}`, new Date(Date.now() + 10 * 60_000).toISOString(), "soon");
  await page.goto(`/members/schedule/${soon}`);
  const toMeeting = context.waitForEvent("request", (sent) => sent.url() === link("soon"));
  await howToJoin.getByRole("button", { name: `RSVP and Join Soon ${run}` }).click();
  expect((await toMeeting).redirectedFrom()?.url()).toMatch(new RegExp(`/members/schedule/${soon}/join$`));
  await expect(howToJoin.getByRole("link", { name: `Join Soon ${run}` })).toBeVisible();
  // Joining while it's on counts as coming.
  const came = await withDb((sql) => sql`
    select 1 from public.session_attendance a join auth.users u on u.id = a.profile_id
    where a.session_id = ${soon} and u.email = ${email}
  `);
  expect(came).toHaveLength(1);
  await expect(page.getByText("Going", { exact: true }).last()).toBeVisible();
});

test("hosts see and email who RSVPed, and can't edit a session that has ended", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  const guest = newEmail();
  await createAccount(guest);
  await giveTicket(guest);
  await setName(guest, "Grace", `Hopper-${run}`);
  await signIn(page, request, email);
  await giveTicket(email);
  const session = (title: string, startsAt: string, hostEmail = email) =>
    publishSession({ hostEmail, title, startsAt, minutes: 60, timeZone: "UTC" });
  const upcoming = await session(`Upcoming ${run}`, "2027-03-17T16:00:00Z");
  const ended = await session(`Ended ${run}`, "2026-01-05T16:00:00Z");
  const notMine = await session(`Not mine ${run}`, "2027-03-17T16:00:00Z", guest);
  await rsvpTo(guest, upcoming);

  await page.goto("/members/schedule?view=hosting");
  await expect(page.getByRole("heading", { name: "New To Limicon This Year" })).toBeVisible();
  await expect(page.getByRole("link", { name: /View Host Guidelines/ })).toHaveAttribute("target", "_blank");
  const card = page.getByRole("article", { name: `Upcoming ${run}` });
  await expect(card.getByRole("link", { name: `Edit Upcoming ${run}` })).toBeVisible();

  // The addresses aren't in the page; they load when the host starts an email.
  expect(await page.content()).not.toContain(guest);
  const addresses = page.waitForResponse((response) => response.url().endsWith(`/${upcoming}/rsvps?emails=1`));
  await card.getByRole("button", { name: `Email RSVPs for Upcoming ${run}` }).click();
  expect(await (await addresses).json()).toEqual({ emails: [guest] });
  await expect(card.getByRole("button", { name: "Copy addresses" })).toBeVisible();

  await card.getByRole("button", { name: `View RSVPs for Upcoming ${run}` }).click();
  const popup = page.getByRole("dialog", { name: `RSVPs for Upcoming ${run}` });
  await popup.getByRole("link", { name: `Grace Hopper-${run}` }).click();
  await expect(page).toHaveURL(/\/members\/people\//);
  await expect(page.getByRole("heading", { level: 1, name: `Grace Hopper-${run}` })).toBeVisible();

  // Only a session's own hosts can read its list.
  for (const query of ["", "?emails=1"]) {
    expect((await page.request.get(`/members/schedule/${notMine}/rsvps${query}`)).status()).toBe(404);
  }

  // Ended: the RSVPs stay available, but Edit is gone everywhere.
  await page.goto("/members/schedule?view=hosting&layout=list&when=past");
  const past = page.getByRole("article", { name: `Ended ${run}` });
  await expect(past.getByRole("button", { name: `View RSVPs for Ended ${run}` })).toBeVisible();
  await expect(past.getByRole("link", { name: `Edit Ended ${run}` })).toHaveCount(0);
  await page.goto(`/members/host/${ended}`);
  await expect(page).toHaveURL(`/members/schedule/${ended}`);
  await expect(page.getByText("This session has finished.").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit this session" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("tapping a date in the Monthly view opens its sessions, and the X closes them", async ({ page, request }) => {
    const run = crypto.randomUUID().slice(0, 8);
    const email = newEmail();
    await signIn(page, request, email);
    await giveTicket(email);
    await publishSession({
      hostEmail: email,
      title: `Phone ${run}`,
      startsAt: "2027-03-17T16:00:00Z",
      minutes: 60,
      timeZone: "UTC",
    });

    await page.goto(`/members/schedule?q=${run}&layout=month&date=2027-03-01`);
    await page.getByRole("button", { name: "Wednesday, March 17, 1 session" }).tap();
    const popup = page.getByRole("dialog", { name: /Wednesday, March 17/ });
    await expect(popup.getByRole("link", { name: `Phone ${run}` })).toBeVisible();
    await popup.getByRole("button", { name: "Close" }).tap();
    await expect(popup).toHaveCount(0);
  });
});
