import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, publishSession, setName, signIn } from "./support";

for (const experience of ["simple", "dreamy", "immersive"]) {
  test(`${experience}: widget headings take two lines at most, with the count in the top right corner`, async ({ page, request }) => {
    const email = newEmail();
    await signIn(page, request, email);
    await giveTicket(email);
    await setName(email, "Ada", "Arranger");
    await publishSession({ hostEmail: email, title: "Soil and song", startsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(), minutes: 60, timeZone: "America/New_York" });

    await page.request.post("/members/experience", { form: { experience } });
    for (const width of [1920, 1440, 1300, 1000, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/members");
      await expect(page.getByRole("heading", { name: "New sessions added" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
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

test("profile form headings sit inside their boxes", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await page.goto("/members/profile");
  await expect(page.getByText("About you", { exact: true })).toBeVisible();
  const inside = await page.locator("fieldset > legend.text-xl").evaluateAll((all) =>
    all.map((legend) => legend.getBoundingClientRect().top - legend.parentElement!.getBoundingClientRect().top >= 15));
  expect(inside).toEqual(Array(6).fill(true));
  if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/profile.png`, fullPage: true });
});
