import { expect, test } from "@playwright/test";

import { createAccount, giveTicket, newEmail, publishSession, rsvpTo, signIn } from "./support";

test("hosts fill in Session Host Feedback after their session ends, and can edit it", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);

  // Members who haven't hosted a session don't see the host box.
  const menu = page.getByRole("navigation", { name: "Members" });
  await page.goto("/members");
  await expect(menu.getByRole("link", { name: /Host Feedback/ })).toHaveCount(0);

  const ended = await publishSession({ hostEmail: email, title: `Ended ${run}`, startsAt: "2026-01-10T16:00:00Z", minutes: 60, timeZone: "UTC" });
  await publishSession({ hostEmail: email, title: `Upcoming ${run}`, startsAt: "2099-01-10T16:00:00Z", minutes: 60, timeZone: "UTC" });

  await page.goto("/members");
  // Home's Session Harvest lists the session under the form, and the menu counts it.
  await expect(page.getByRole("region", { name: "Session Harvest" }).getByRole("listitem").filter({ hasText: "Session Host Feedback" })).toContainText(`Ended ${run}`);
  const box = menu.getByRole("link", { name: /Host Feedback/ });
  await expect(box).toContainText("1 to share");
  await box.click();
  await expect(page.getByText(`Upcoming ${run}`)).toHaveCount(0);
  await page.getByRole("link", { name: "Complete the form" }).click();
  await expect(page).toHaveURL(`/members/feedback/host/${ended}`);

  // The experience and tensions questions are required to submit.
  await page.getByLabel("How many participants attended?").fill("9");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByRole("alert")).toContainText("Some answers need a look");

  // But not to save a draft, with a voice note, which leaves the form to complete and its badge on.
  await page.getByLabel("Upload a recording").setInputFiles({ name: "memo.wav", mimeType: "audio/wav", buffer: silentWav() });
  await expect(page.locator("audio")).toHaveAttribute("src", /\.wav$/);
  const recording = await page.locator("audio").getAttribute("src");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your draft is saved");
  await expect(page.getByRole("region", { name: "Forms to complete" })).toContainText("Draft saved, not submitted yet");
  await expect(page.getByRole("region", { name: "Submitted forms" })).toHaveCount(0);
  await page.goto("/members");
  await expect(box).toContainText("1 to share");
  await box.click();
  await page.getByRole("link", { name: "Continue your draft" }).click();
  await expect(page.getByLabel("How many participants attended?")).toHaveValue("9");
  await expect(page.locator("audio")).toHaveAttribute("src", recording!);

  await page.getByRole("checkbox", { name: "Had fun" }).check();
  // The Tension questions show only after Yes.
  await expect(page.getByText("Please select any tensions")).toHaveCount(0);
  await page.getByRole("radio", { name: "Yes", exact: true }).check();
  await page.getByRole("checkbox", { name: "Interruptions" }).check();
  await page.getByRole("radio", { name: "No, this is for feedback purposes only." }).check();
  await page.getByRole("button", { name: "Submit" }).click();

  await expect(page.getByRole("status")).toContainText("Your form is submitted");
  const submitted = page.getByRole("region", { name: "Submitted forms" });
  await expect(submitted).toContainText(`Ended ${run}`);

  // View shows what they submitted, without fields to change.
  await submitted.getByRole("link", { name: "View" }).click();
  await expect(page).toHaveURL(`/members/feedback/host/${ended}/view`);
  await expect(page.getByText("Had fun")).toBeVisible();
  await expect(page.getByText("Interruptions", { exact: true })).toBeVisible();
  await expect(page.locator("audio")).toHaveAttribute("src", recording!);
  await expect(page.getByRole("textbox")).toHaveCount(0);

  await page.goto("/members/feedback/host");
  await submitted.getByRole("link", { name: "Edit" }).click();
  // A submitted form can't go back to a draft.
  await expect(page.getByRole("button", { name: "Save as draft" })).toHaveCount(0);
  await expect(page.getByLabel("How many participants attended?")).toHaveValue("9");
  await expect(page.getByRole("checkbox", { name: "Interruptions" })).toBeChecked();
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toBeVisible();

  // The menu keeps it, without a count, so the host can come back to their answers.
  await page.goto("/members");
  await expect(menu.getByRole("link", { name: /Host Feedback/ })).not.toContainText("to share");
  await expect(page.getByRole("region", { name: "Session Harvest" }).getByRole("listitem").filter({ hasText: "Session Host Feedback" })).not.toContainText(`Ended ${run}`);
});

test("members who RSVP'd fill in Session Participant Feedback after the session ends", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const host = newEmail();
  await createAccount(host);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  const ended = await publishSession({ hostEmail: host, title: `Harvested ${run}`, startsAt: "2026-01-10T16:00:00Z", minutes: 60, timeZone: "UTC" });
  await rsvpTo(email, ended);

  const menu = page.getByRole("navigation", { name: "Members" });
  await page.goto("/members");
  await expect(menu.getByRole("link", { name: /Host Feedback/ })).toHaveCount(0);
  await menu.getByRole("link", { name: /Participant Feedback/ }).filter({ hasText: "1 to share" }).click();
  await page.getByRole("link", { name: `Complete the form for Harvested ${run}` }).click();
  await page.getByLabel("What is one take away from this session?").fill("Slow down");
  await page.getByLabel("If you could sum up this session in one word, what would it be?").fill("Spacious");
  // A voice note uploaded from a file, such as a phone's voice memo.
  await page.getByLabel("Upload a recording").setInputFiles({ name: "memo.wav", mimeType: "audio/wav", buffer: silentWav() });
  const player = page.locator("audio");
  await expect(player).toHaveAttribute("src", /^\/members\/feedback\/voice\/[0-9a-f-]{36}\.wav$/);
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByRole("status")).toContainText("Your form is submitted");

  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("If you could sum up this session in one word, what would it be?")).toHaveValue("Spacious");
  const src = await player.getAttribute("src");
  expect((await page.request.get(src!)).status()).toBe(200);
  // Nobody else can play it.
  expect((await request.get(src!, { maxRedirects: 0 })).status()).not.toBe(200);
});

test("members harvest a session they joined without RSVPing from its own page, and the harvest page lists only those they start", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const host = newEmail();
  await createAccount(host);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  const first = await publishSession({ hostEmail: host, title: `Drop-in ${run}`, startsAt: "2026-01-12T16:00:00Z", minutes: 60, timeZone: "UTC" });
  const second = await publishSession({ hostEmail: host, title: `Walk-in ${run}`, startsAt: "2026-01-13T16:00:00Z", minutes: 60, timeZone: "UTC" });

  // The harvest page doesn't list sessions they didn't RSVP to.
  await page.goto("/members/feedback/harvest");
  await expect(page.getByRole("heading", { name: "Forms to complete" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Complete the form/ })).toHaveCount(0);

  // They harvest one from its own page.
  await page.goto(`/members/schedule/${first}`);
  await page.getByRole("link", { name: "Share your Session Participant Feedback" }).click();
  await expect(page).toHaveURL(`/members/feedback/harvest/${first}`);
  await page.getByLabel("If you could sum up this session in one word, what would it be?").fill("Open");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByRole("region", { name: "Submitted forms" })).toContainText(`Drop-in ${run}`);

  await expect(page.getByText(`Walk-in ${run}`)).toHaveCount(0);

  // A draft adds it to the forms to complete, and turns the badge on.
  await page.goto(`/members/schedule/${second}`);
  await page.getByRole("link", { name: "Share your Session Participant Feedback" }).click();
  await expect(page).toHaveURL(`/members/feedback/harvest/${second}`);
  await page.getByLabel("What is one take away from this session?").fill("Come back to this");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByRole("region", { name: "Forms to complete" })).toContainText(`Walk-in ${run}`);
  await page.goto("/members");
  await expect(page.getByRole("navigation", { name: "Members" }).getByRole("link", { name: /Participant Feedback/ })).toContainText("1 to share");
});

/** A tenth of a second of silence as a WAV file. */
function silentWav() {
  const samples = 800;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(8000, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer;
}
