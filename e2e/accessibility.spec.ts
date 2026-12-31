import { expect, test, type Page } from "@playwright/test";

import { giveTicket, openHostForm, publishSession, signIn, withDb } from "./support";

/** What every page needs for screen readers, keyboards and small or zoomed-in screens. */
async function expectAccessible(page: Page, path: string) {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(path);
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await expect(page, `${path} opens`).toHaveURL(path);
  await expect(page.locator("main"), `${path} has one main area`).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 }), `${path} has one main heading`).toHaveCount(1);

  const levels = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((all) =>
    all.filter((h) => h.checkVisibility({ visibilityProperty: true })).map((h) => `${h.tagName} ${h.textContent}`));
  const skipped = levels.filter((h, i) => i > 0 && Number(h[1]) > Number(levels[i - 1]![1]) + 1);
  expect(skipped, `${path} skips no heading level`).toEqual([]);

  // Tab's first stop goes past the menu to the page itself.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip, `${path} starts with the skip link`).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.locator("main"), `${path} skips to its content`).toBeFocused();
  await page.keyboard.press("Tab");
  const before = await page.evaluate(() => {
    const at = document.activeElement!;
    return at !== document.body && !!(document.querySelector("main")!.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_PRECEDING);
  });
  expect(before, `${path} carries on past the menu`).toBe(false);

  // 320px is also a 1280px window zoomed to 400%.
  await page.setViewportSize({ width: 320, height: 640 });
  const wide = await page.evaluate(async () => {
    // The page's own fonts can be wider than the ones shown while they load.
    await document.fonts.ready;
    if (document.documentElement.scrollWidth <= innerWidth) return [];
    return [`${document.documentElement.scrollWidth}px wide`, ...[...document.querySelectorAll("main *")].filter((e) => e.scrollWidth > e.clientWidth && e.clientWidth > 0)
      .map((e) => `${e.tagName}.${e.getAttribute("class")} ${e.scrollWidth}px in ${e.clientWidth}px`)];
  });
  expect.soft(wide, `${path} fits a narrow screen`).toEqual([]);
}

/**
 * What the console's and Liminal Calendar's dense pages need too: every field has a name, a table wider
 * than the screen scrolls by keyboard, and words stand out 4.5:1 (large ones 3:1), light and dark. Words
 * on a picture or gradient aren't measured: their color behind isn't in the page's styles.
 */
async function expectReadable(page: Page, path: string) {
  // The page is still at the narrow width, where its tables scroll.
  const stuck = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main *")]
      .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && e.tabIndex < 0 && !e.querySelector("a[href], button, input, select"))
      .map((e) => `${e.tagName}.${e.getAttribute("class")}`));
  expect.soft(stuck, `${path} scrolls its tables by keyboard`).toEqual([]);

  const nameless = await page.locator("main :is(input:not([type=hidden]), select, textarea)").evaluateAll((all) =>
    (all as HTMLInputElement[])
      .filter((e) => e.checkVisibility() && !e.labels?.length && !e.getAttribute("aria-label") && !e.getAttribute("aria-labelledby"))
      .map((e) => e.outerHTML.slice(0, 120)));
  expect.soft(nameless, `${path} names its fields`).toEqual([]);

  await expectNoFaint(page, path, "words");
}

/** Every word, or only the hints in empty boxes, stands out enough in light and dark. */
async function expectNoFaint(page: Page, path: string, what: "words" | "hints") {
  await page.setViewportSize({ width: 1280, height: 850 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    // Buttons fade between colors, so this waits for the new ones to settle.
    await expect.soft.poll(() => page.evaluate(faintWords, what), { message: `${path} has no faint ${what} in ${colorScheme}` }).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The page's words, and its fields' hints, that don't stand out enough from the plain color behind them. Runs in the page. */
function faintWords(what: "words" | "hints") {
  const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
  const read = new Map<string, number[]>();
  /** A CSS color as red, green, blue and opacity, whatever way it's written. */
  const rgba = (color: string) => {
    if (!read.has(color)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      read.set(color, [r!, g!, b!, a! / 255]);
    }
    return read.get(color)!;
  };
  const over = (top: number[], under: number[], alpha: number) => [0, 1, 2].map((i) => top[i]! * alpha + under[i]! * (1 - alpha));
  const light = (color: number[]) => {
    const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const faint: string[] = [];
  const check = (e: Element, color: string, words: string) => {
    const behind: number[][] = [];
    let opacity = 1;
    let solid: number[] | undefined;
    for (let at: Element | null = e; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      opacity *= Number(style.opacity);
      if (solid) continue;
      if (style.backgroundImage !== "none") return;
      const fill = rgba(style.backgroundColor);
      if (fill[3]! > 0.99) solid = fill;
      else if (fill[3]! > 0) behind.unshift(fill);
    }
    if (!solid) return;
    const back = behind.reduce((under, fill) => over(fill, under, fill[3]!), solid);
    const ink = rgba(color);
    const [a, b] = [light(over(ink, back, ink[3]! * opacity)), light(back)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const { fontSize, fontWeight } = getComputedStyle(e);
    const large = parseFloat(fontSize) >= 24 || (parseFloat(fontSize) >= 18.66 && Number(fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) faint.push(`${ratio.toFixed(2)} "${words.trim().slice(0, 40)}" ${e.tagName}.${e.getAttribute("class")}`);
  };
  for (const e of document.querySelectorAll("body *")) {
    // Controls that can't be used yet, and marks hidden until they're reached, may be faint.
    if (e.closest("svg, [aria-hidden=true], :disabled, .skip-link") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const words = [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("");
    if (what === "words" && words.trim()) check(e, getComputedStyle(e).color, words);
    if ((e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) && e.placeholder && !e.value) check(e, getComputedStyle(e, "::placeholder").color, e.placeholder);
  }
  return faint;
}

/** An address with no hyphens, so nowhere for a narrow screen to break it unless the page lets it. */
const unbreakable = () => `e2e-${crypto.randomUUID().replaceAll("-", "")}0000@example.com`;

// Each test visits many pages, so it gets three times the usual time.
test.slow();

test("the public pages work with a keyboard, a screen reader and a narrow screen", async ({ page }) => {
  for (const path of ["/", "/about", "/faq", "/accessibility", "/privacy", "/conduct", "/sign-in", "/tickets"]) await expectAccessible(page, path);
});

for (const look of ["simple", "immersive"]) {
  test(`the Members area works with a keyboard, a screen reader and a narrow screen in ${look}`, async ({ page, request }) => {
    const email = unbreakable();
    await signIn(page, request, email);
    await giveTicket(email);
    await openHostForm();
    await withDb((sql) => sql`update public.profiles set experience = ${look}, first_name = 'Ada' where id = (select id from auth.users where email = ${email})`);
    for (const path of ["", "/updates", "/schedule", "/host", "/host/guidelines", "/community", "/people", "/content", "/settings", "/profile", "/incident", "/accessibility", "/stitchfest", "/stitchfest/apply"]) {
      await expectAccessible(page, `/members${path}`);
      await expectNoFaint(page, `/members${path}`, "hints");
    }
  });
}

// The console's pages, in groups small enough for a test each.
const consolePages = {
  "team's work": ["", "/schedule", "/tasks", "/tasks/new", "/discussions", "/settings", "/inbox", "/inbox/compose", "/inbox/settings", "/inbox/settings/groups"],
  "emails and people": ["/campaigns", "/automations", "/automations/host_reminder", "/automations/host_reminder/tracking", "/users", "/users/:me", "/mailing-list", "/team", "/sessions", "/sessions/:session"],
  "website and forms": ["/website", "/faq", "/policies", "/policies/privacy", "/forms", "/forms/incident", "/forms/incident/preview", "/forms/stitchfest", "/forms/stitchfest/event", "/forms/stitchfest/applications", "/forms/contact", "/forms/co-creation/preview", "/forms/submissions/host", "/co-creation", "/reports", "/incidents"],
  "Limicon Events": ["/limicon", "/limicon/new", "/limicon/:year/overview", "/limicon/:year/guests", "/limicon/:year/sessions", "/limicon/:year/revenue", "/limicon/event", "/limicon/tickets", "/limicon/discounts", "/limicon/settings", "/limicon/links", "/limicon/form", "/limicon/registration"],
  "archive and insights": ["/archive", "/insights/summary", "/insights/features", "/insights/registration", "/insights/sessions", "/insights/community", "/insights/forms"],
};

for (const [group, paths] of Object.entries(consolePages)) {
  test(`the admin console's ${group} pages work with a keyboard, a screen reader and a narrow screen, and are easy to read`, async ({ page, request }) => {
    // Each page is loaded, resized and measured in both color schemes.
    test.setTimeout(240_000);
    const email = unbreakable();
    await signIn(page, request, email);
    await giveTicket(email);
    const session = await publishSession({ hostEmail: email, title: "Readable", startsAt: new Date(Date.now() + 86_400_000).toISOString(), minutes: 60, timeZone: "America/Toronto" });
    const { me, thread, year } = await withDb(async (sql) => {
      const [{ id }] = await sql<[{ id: string }]>`select id from auth.users where email = ${email}`;
      await sql`insert into public.admin_permissions (profile_id, permission, teams) values (${id}, 'full', '{organizing}')`;
      const [{ id: thread }] = await sql<[{ id: string }]>`insert into public.inbox_threads (topic, subject, correspondent_email) values ('admin', 'Readable', 'bo@example.org') returning id`;
      await sql`insert into public.inbox_messages (thread_id, direction, from_email, to_email, body) values (${thread}, 'in', 'bo@example.org', 'team@example.org', 'Can you read this?')`;
      const [{ year }] = await sql<[{ year: number }]>`select year from public.editions where live order by year desc limit 1`;
      return { me: id, thread, year };
    });
    try {
      for (const path of group === "team's work" ? [...paths, `/inbox/${thread}`] : paths) {
        const url = `/admin${path.replace(":me", me).replace(":session", session).replace(":year", String(year))}`;
        await expectAccessible(page, url);
        await expectReadable(page, url);
      }
    } finally {
      // Every admin sees this one, so it doesn't stay.
      await withDb((sql) => sql`delete from public.inbox_threads where id = ${thread}`);
    }
  });
}

test("Liminal Calendar works with a keyboard, a screen reader and a narrow screen, and is easy to read", async ({ page, request }) => {
  for (const path of ["", "/about", "/sign-in"]) {
    await expectAccessible(page, `/liminal${path}`);
    await expectReadable(page, `/liminal${path}`);
  }
  const email = unbreakable();
  await signIn(page, request, email);
  const event = await publishSession({ hostEmail: email, title: "Readable all year", startsAt: new Date(Date.now() + 86_400_000).toISOString(), minutes: 60, timeZone: "America/Toronto" });
  await withDb(async (sql) => {
    await sql`update public.sessions set year_round = true where id = ${event}`;
    await sql`update public.profiles set liminal_role = 'manager' where id = (select id from auth.users where email = ${email})`;
  });
  for (const path of ["", `/events/${event}`, "/host", "/host/new", `/host/${event}`, "/members"]) {
    await expectAccessible(page, `/liminal${path}`);
    await expectReadable(page, `/liminal${path}`);
  }
});
