import { expect, test, type Page } from "@playwright/test";

import { createAccount, giveTicket, newEmail, signIn, signInLink, withDb } from "./support";

// A tier of this worker's own. `e2e/global-setup.ts` holds registration open for the whole run.
const tierName = `E2E ${crypto.randomUUID().slice(0, 8)}`;

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const [edition] = await sql<{ id: string }[]>`
      select id from public.editions order by year desc limit 1
    `;
    await sql`insert into public.ticket_tiers (edition_id, name, price_cents) values (${edition!.id}, ${tierName}, 5000)`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    // The tickets and orders made with it go first.
    await sql`delete from public.tickets where tier_id in (select id from public.ticket_tiers where name = ${tierName})`;
    await sql`delete from public.orders where tier_id in (select id from public.ticket_tiers where name = ${tierName})`;
    await sql`delete from public.ticket_tiers where name = ${tierName}`;
  });
});

/**
 * Stands in for paying at Stripe, which tests can't do, with the rows a completed checkout writes
 * (app/lib/checkout.server.ts, whose own tests cover it). The browser's cookie says whose it is.
 */
async function pay(page: Page) {
  const secret = (await page.context().cookies()).find((cookie) => cookie.name === "limicon-registration")!.value;
  await withDb((sql) => sql`
    insert into public.orders (edition_id, guest_id, tier_id, status, amount_cents, completed_at)
    select edition_id, id, tier_id, 'paid', 5000, now() from public.guest_registrations where secret = ${secret}
  `);
}

// Lets the tests skip ahead through the timed screens. Until they do, time passes as usual.
test.beforeEach(({ page }) => page.clock.install());

/** Finishing registration comes up through the light to "Welcome to Limicon", then the Members home. */
async function comeUp(page: Page) {
  await expect(page).toHaveURL("/members?arrived");
  await expect(page.getByRole("status").filter({ hasText: "Welcome to Limicon" })).toBeVisible();
  await page.clock.fastForward(5_000);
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

test("someone new registers, pays, connects their email and takes the welcome tour", async ({ page, request }) => {
  test.slow();
  const email = newEmail();

  // Contact info first, and no email. The address skips the question for returning members, which
  // another test's earlier edition can bring up.
  await page.goto("/tickets?new");
  await expect(currentStep(page)).toContainText("Contact info");
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Lovelace");
  await page.getByLabel("City").fill("Toronto");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Some answers need fixing")).toBeVisible();
  await expect(page.getByLabel("City")).toHaveValue("Toronto");
  await page.getByLabel("Country").fill("Canada");
  await page.getByRole("button", { name: "Save and continue" }).click();

  // The questions, both needed. Payment can't be reached without them, and coming back later returns here.
  await expect(currentStep(page)).toContainText("Questions");
  await page.goto("/tickets?step=payment");
  await expect(currentStep(page)).toContainText("Questions");
  await page.getByLabel("What can you contribute?").fill("Programs");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Some answers need fixing")).toBeVisible();
  await page.getByLabel("How did you hear about Limicon?").fill("A friend");
  await page.getByRole("button", { name: "Save and continue" }).click();

  // The ticket and the agreements.
  await expect(currentStep(page)).toContainText("Tickets");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Choose a ticket.", { exact: true })).toBeVisible();
  await expect(page.getByText("Tick this box to register.").first()).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(tierName) }).check();
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  // Payment shows the ticket they chose.
  await expect(currentStep(page)).toContainText("Payment");
  await expect(page.getByText(`${tierName} ticket`)).toBeVisible();

  // Then their email, which can be corrected before it's verified.
  await pay(page);
  await page.goto("/tickets?paid=1");
  await expect(page.getByRole("heading", { name: "Connect Your Email Address" })).toBeVisible();
  await expect(currentStep(page)).toContainText("Connect your email");
  await page.getByLabel("Email").fill(newEmail());
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "Use a different email, or send it again" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(page.getByText(email)).toBeVisible({ timeout: 15_000 });
  await page.goto(await signInLink(request, email));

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

  // Home asks for a profile until there's a bio.
  await page.goto("/members");
  await page.getByRole("link", { name: "Create your profile" }).click();
  await expect(page.getByLabel("First name")).toHaveValue("Ada");
  await page.getByLabel("Bio").fill("I write programs for machines that don't exist yet.");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page).toHaveURL(/\/members\/people\/.+/);

  // It doesn't open by itself again, but can be taken again from the profile menu.
  await page.goto("/members");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create your profile" })).toHaveCount(0);
  await expect(tour).toHaveCount(0);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: /^Your account/ }).filter({ visible: true }).click();
  await page.getByRole("link", { name: "Take the tour" }).click();
  await expect(tour.getByRole("heading", { name: "Welcome to the Members area" })).toBeVisible();
});

test("someone returning signs in and finds their details filled in", async ({ page, request }) => {
  test.slow();
  const email = newEmail();
  await createAccount(email);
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
    await page.goto("/tickets");
    await expect(page.getByText("Are you new to Limicon, or a returning member?")).toBeVisible();
    await page.getByRole("link", { name: "I'm a returning member" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
    await page.goto(await signInLink(request, email));

    await expect(page).toHaveURL("/tickets");
    await expect(page.getByText("Welcome back!")).toBeVisible();
    await expect(page.getByLabel("First name")).toHaveValue("Grace");
    await expect(page.getByLabel("City")).toHaveValue("Ottawa");
    // Nothing to connect at the end: they're signed in.
    await expect(page.getByRole("navigation", { name: "Registration steps" }).getByText("Connect your email")).toHaveCount(0);
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.getByLabel("How did you hear about Limicon?").fill("Last year");
    await page.getByLabel("What can you contribute?").fill("Compilers");
    await page.getByRole("button", { name: "Save and continue" }).click();

    // Agreements are made again each edition.
    await expect(currentStep(page)).toContainText("Tickets");
    await page.getByRole("radio", { name: new RegExp(tierName) }).check();
    for (const box of await page.getByRole("checkbox").all()) {
      await expect(box).not.toBeChecked();
      await box.check();
    }
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(currentStep(page)).toContainText("Payment");
  } finally {
    await withDb((sql) => sql`delete from public.editions where year = ${year}`);
  }
});

test("someone with a comp ticket answers and agrees before the Members area opens, without paying", async ({ page, request }) => {
  test.slow();
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email, { registered: false });

  // Neither pages nor what they load in the background open until registration is finished.
  await page.goto("/members/schedule");
  await expect(page).toHaveURL("/tickets");
  for (const ask of [() => page.request.get("/members/alerts", { maxRedirects: 0 }), () => page.request.post("/members/tour", { maxRedirects: 0, form: { intent: "tour-end" }, headers: { Origin: new URL(page.url()).origin } })]) {
    const response = await ask();
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/tickets");
  }

  const steps = page.getByRole("navigation", { name: "Registration steps" });
  await expect(currentStep(page)).toContainText("Contact info");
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
  await page.getByLabel("How did you hear about Limicon?").fill("NASA");
  await page.getByLabel("What can you contribute?").fill("Orbits");
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(currentStep(page)).toContainText("Agreements");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(page.getByRole("heading", { name: "Thank You!" })).toBeVisible();
  await page.getByRole("link", { name: "Continue now" }).click();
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
