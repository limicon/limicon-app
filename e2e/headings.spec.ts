import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, openHostForm, publishSession, setName, signIn } from "./support";

for (const experience of ["simple", "dreamy", "immersive"]) {
  test(`${experience}: widget headings take two lines at most, with the count in the top right corner`, async ({ page, request }) => {
    const email = newEmail();
    await signIn(page, request, email);
    await giveTicket(email);
    await setName(email, "Ada", "Arranger");
    await publishSession({ hostEmail: email, title: "Soil and song", startsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(), minutes: 60, timeZone: "America/New_York" });

    await page.request.post("/members/experience", { form: { experience } });
    await page.goto("/members");
    await expect(page.getByRole("heading", { name: "What has happened since I last checked?" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1920, 1440, 1300, 1000, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const headings = await page.locator(".mem-w > h2").evaluateAll((all) => all.map((h2) => {
        const title = h2.querySelector(".mem-w-t")!;
        const box = h2.getBoundingClientRect();
        const count = h2.querySelector(".mem-n")?.getBoundingClientRect();
        return {
          title: title.textContent,
          lines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
          fits: title.scrollWidth <= title.clientWidth,
          corner: !count || (count.top - box.top <= 5 && Math.abs(box.right - count.right) <= 1),
        };
      }));
      if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/${experience}-${width}.png` });
      expect.soft(headings.filter((h) => h.lines > 2 || !h.fits || !h.corner), `${experience} at ${width}`).toEqual([]);
    }
  });
}

test("form headings sit inside their boxes on the registration, profile and Host a Session forms", async ({ page, request }) => {
  const email = newEmail();
  await openHostForm();
  await signIn(page, request, email);

  /** Checks every boxed section showing on the page, named by one of its headings. */
  async function expectInside(heading: string, look: string) {
    await expect(page.locator("legend").getByText(heading, { exact: true })).toBeVisible();
    const tops = await page.locator("fieldset.border:visible > legend:not(.sr-only)").evaluateAll((all) =>
      all.map((legend) => ({ heading: legend.textContent, inside: legend.getBoundingClientRect().top - legend.parentElement!.getBoundingClientRect().top >= 15 })));
    expect(tops.length).toBeGreaterThan(0);
    expect(tops.filter(({ inside }) => !inside)).toEqual([]);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/${look}.png`, fullPage: true });
  }

  await page.goto("/tickets");
  await expect(page.getByLabel("First name")).toBeVisible();
  await expectInside((await page.locator("fieldset.border > legend").first().textContent())!, "registration");

  await giveTicket(email);
  await page.goto("/members/profile");
  await expectInside("About you", "profile");

  await page.goto("/members/host");
  await page.getByText("Have a wonderful session fostering collaboration").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "I've read the guidelines and accept them" }).click();
  await expect(page.getByLabel("Session title")).toBeVisible();
  await expectInside((await page.locator("fieldset.border > legend").first().textContent())!, "host");
});
