import { expect, test, type Page } from "@playwright/test";

import { giveTicket, newEmail, signIn, signInLink, withDb } from "./support";

// Every test here opens or closes registration for the whole edition.
test.describe.configure({ mode: "default" });

// Opens registration with a tier of this test's own, and puts both back after.
const tierName = `E2E ${crypto.randomUUID().slice(0, 8)}`;
let wasOpen = false;

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const [edition] = await sql<{ id: string; open: boolean }[]>`
      select id, registration_open as open from public.editions order by year desc limit 1
    `;
    wasOpen = edition!.open;
    await sql`update public.editions set registration_open = true where id = ${edition!.id}`;
    await sql`insert into public.ticket_tiers (edition_id, name, price_cents) values (${edition!.id}, ${tierName}, 5000)`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    await sql`delete from public.ticket_tiers where name = ${tierName}`;
    await sql`
      update public.editions set registration_open = ${wasOpen}
      where id = (select id from public.editions order by year desc limit 1)
    `;
  });
});

/**
 * Stands in for Stripe's payment, which tests can't make, with the rows `completeOrder` writes
 * (app/lib/checkout.server.ts, whose own tests cover it).
 */
async function pay(email: string) {
  await withDb((sql) => sql`
    with buyer as (
      select u.id, r.edition_id, r.tier_id from auth.users u
      join public.registrations r on r.profile_id = u.id
      where u.email = ${email}
    ), ticket as (
      insert into public.tickets (profile_id, edition_id, status, amount_paid_cents)
      select id, edition_id, 'paid', 5000 from buyer
    )
    update public.registrations r set welcome_step = 'profile' from buyer
    where r.profile_id = buyer.id and r.edition_id = buyer.edition_id
  `);
}

async function setOpen(open: boolean) {
  await withDb((sql) => sql`
    update public.editions set registration_open = ${open}
    where id = (select id from public.editions order by year desc limit 1)
  `);
}

// The comp ticket test closes it.
test.beforeEach(() => setOpen(true));

/** Finishing registration comes up through the light to "Welcome to Limicon", then the Members home. */
async function comeUp(page: Page) {
  await expect(page).toHaveURL("/members?arrived");
  await expect(page.getByRole("status").filter({ hasText: "Welcome to Limicon" })).toBeVisible({ timeout: 10_000 });
  await expect(page).toHaveURL("/members", { timeout: 10_000 });
  // Then, the first time, how they'd like to experience the site, saved before the tour opens.
  const picker = page.getByRole("dialog", { name: "Welcome to Limicon" });
  await expect(picker.getByRole("slider")).toHaveAttribute("aria-valuetext", "Dreamy");
  await picker.getByRole("slider").press("ArrowLeft");
  const chosen = page.waitForResponse((response) => response.url().endsWith("/members/experience"));
  await picker.getByRole("button", { name: "Use this view" }).click();
  expect((await chosen).ok()).toBe(true);
  await expect(picker).toHaveCount(0);
}

/** The step the progress list marks as the current one. */
const currentStep = (page: Page) => page.getByRole("navigation", { name: "Registration steps" }).locator("[aria-current=step]");

test("someone new registers from email to the welcome tour, and returns to where they left off", async ({ page, request }) => {
  test.slow();
  const email = newEmail();

  // Email, then confirm it.
  await page.goto("/tickets");
  await expect(currentStep(page)).toContainText("Email");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  await page.goto(await signInLink(request, email));

  // Contact details and the ticket, on one page. A missing ticket keeps what was typed.
  await expect(page).toHaveURL("/tickets");
  await expect(currentStep(page)).toContainText("Details and ticket");
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Lovelace");
  await page.getByLabel("City").fill("Toronto");
  await page.getByLabel("Country").fill("Canada");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Choose a ticket.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("City")).toHaveValue("Toronto");
  await page.getByRole("radio", { name: new RegExp(tierName) }).check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  // The questions. Payment can't be reached without them, and coming back later returns here.
  await expect(currentStep(page)).toContainText("Questions");
  await page.goto("/tickets?step=payment");
  await expect(currentStep(page)).toContainText("Questions");
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/tickets");
  await expect(currentStep(page)).toContainText("Questions");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Tick this box to register.").first()).toBeVisible();
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  // Payment shows the ticket they chose.
  await expect(currentStep(page)).toContainText("Payment");
  await expect(page.getByText(`${tierName} ticket`)).toBeVisible();

  // Thank you, then the profile by itself. The Members area waits for the profile.
  await pay(email);
  await page.goto("/tickets?paid=1");
  await expect(page.getByRole("heading", { name: "Thank You!" })).toBeVisible();
  await expect(page).toHaveURL("/members/profile", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip" })).toHaveCount(0);
  await page.goto("/members/schedule");
  await expect(page).toHaveURL("/members/profile");
  await page.getByLabel("Bio").fill("I write programs for machines that don't exist yet.");
  await page.getByRole("button", { name: "Save and continue" }).click();

  // Home asks about the tour, which then picks up where it was left.
  await comeUp(page);
  const ask = page.getByRole("dialog", { name: "Simple it is!" });
  await ask.getByRole("button", { name: "Take the tour" }).click();
  const tour = page.getByRole("dialog");
  await expect(tour.getByRole("heading", { name: "Welcome to the Members area" })).toBeVisible();
  const saved = page.waitForResponse((response) => response.url().endsWith("/members/tour"));
  await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(tour.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
  while (await tour.getByRole("button", { name: "Next" }).isVisible()) {
    const moved = page.waitForResponse((response) => response.url().endsWith("/members/tour"));
    await tour.getByRole("button", { name: "Next" }).click();
    await moved;
  }
  // Its end goes on to who's here.
  const ended = page.waitForResponse((response) => response.url().endsWith("/members/tour"));
  await tour.getByRole("button", { name: "See who's here" }).click();
  expect((await ended).ok()).toBe(true);
  await expect(page).toHaveURL("/members/people");

  // It doesn't open by itself again, but can be taken again from the profile menu.
  await page.goto("/members");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(tour).toHaveCount(0);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: /^Your account/ }).filter({ visible: true }).click();
  await page.getByRole("link", { name: "Take the tour" }).click();
  await expect(tour.getByRole("heading", { name: "Welcome to the Members area" })).toBeVisible();
});

test("someone returning finds their details filled in, and can skip the profile", async ({ page, request }) => {
  test.slow();
  const email = newEmail();
  await page.goto("/tickets");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  await page.goto(await signInLink(request, email));
  await expect(page).toHaveURL("/tickets");

  // An earlier edition they registered for, removed again at the end.
  const year = 1000 + Math.floor(Math.random() * 900);
  await withDb(async (sql) => {
    await sql`
      with past as (insert into public.editions (year) values (${year}) returning id)
      insert into public.registration_answers (profile_id, edition_id, question, answer)
      select u.id, past.id, a.question, a.answer
      from auth.users u, past, (values ('city', 'Ottawa'), ('country', 'Canada'), ('agree_privacy_policy', 'yes')) as a (question, answer)
      where u.email = ${email}
    `;
    await sql`
      update public.profiles set first_name = 'Grace', last_name = 'Hopper'
      where id = (select id from auth.users where email = ${email})
    `;
  });
  try {
    await page.reload();
    await expect(page.getByText("Welcome back!")).toBeVisible();
    await expect(page.getByLabel("First name")).toHaveValue("Grace");
    await expect(page.getByLabel("City")).toHaveValue("Ottawa");
    await page.getByRole("radio", { name: new RegExp(tierName) }).check();
    await page.getByRole("button", { name: "Save and continue" }).click();

    // Agreements are made again each edition.
    await expect(currentStep(page)).toContainText("Questions");
    for (const box of await page.getByRole("checkbox").all()) {
      await expect(box).not.toBeChecked();
      await box.check();
    }
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(currentStep(page)).toContainText("Payment");

    await pay(email);
    await page.goto("/members");
    await expect(page).toHaveURL("/members/profile");
    await expect(page.getByRole("heading", { name: "Welcome back! Is your profile up to date?" })).toBeVisible();
    await page.getByRole("button", { name: "Skip" }).first().click();
    await comeUp(page);
    await expect(page.getByRole("dialog")).toBeVisible();
  } finally {
    await withDb((sql) => sql`delete from public.editions where year = ${year}`);
  }
});

test("someone with a comp ticket answers and agrees before the Members area opens, without paying", async ({ page, request }) => {
  test.slow();
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email, { registered: false });
  // Their ticket lets them in even while registration is closed to everyone else.
  await setOpen(false);

  // Neither pages nor what they load in the background open until registration is finished.
  await page.goto("/members/schedule");
  await expect(page).toHaveURL("/tickets");
  for (const ask of [() => page.request.get("/members/alerts", { maxRedirects: 0 }), () => page.request.post("/members/tour", { maxRedirects: 0, form: { intent: "tour-end" }, headers: { Origin: new URL(page.url()).origin } })]) {
    const response = await ask();
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/tickets");
  }

  const steps = page.getByRole("navigation", { name: "Registration steps" });
  await expect(currentStep(page)).toContainText("Details");
  await expect(steps.getByText("Payment")).toHaveCount(0);
  await expect(page.getByText("You have a free ticket")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByLabel("First name").fill("Katherine");
  await page.getByLabel("Last name").fill("Johnson");
  await page.getByLabel("City").fill("Hampton");
  await page.getByLabel("Country").fill("USA");
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(currentStep(page)).toContainText("Questions");
  await page.goto("/members");
  await expect(currentStep(page)).toContainText("Questions");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(page.getByRole("heading", { name: "Thank You!" })).toBeVisible();
  await page.getByRole("link", { name: "Continue now" }).click();
  await expect(page).toHaveURL("/members/profile");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await comeUp(page);
  await expect(page.getByRole("dialog", { name: "Simple it is!" })).toBeVisible();
});

test("leaving with the X goes home and keeps what was typed on the page", async ({ page, request }) => {
  await signIn(page, request, newEmail());
  await page.goto("/tickets");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByLabel("City").fill("Hampton");
  await page.getByRole("link", { name: "Leave registration and go to the home page" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/tickets");
  await page.locator("html[data-hydrated]").waitFor();
  await expect(page.getByLabel("City")).toHaveValue("Hampton");
});
