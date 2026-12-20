/// <reference lib="dom" />
import { expect, test } from "@playwright/test";

import { newEmail, setName, signIn, withDb } from "./support";

test("an Organizing Team admin turns phone alerts on and off, and posting sends them right away", async ({ browser, page, request }) => {
  test.slow();
  const [ada, bo] = [newEmail(), newEmail()];
  const boPage = await (await browser.newContext()).newPage();
  for (const [who, on, first] of [[ada, page, "Ada"], [bo, boPage, "Bo"]] as const) {
    await signIn(on, request, who);
    await setName(who, first, "Alerts");
    await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission, teams) select id, 'full', '{organizing}' from auth.users where email = ${who}`);
  }
  // The headless test browser refuses notifications and has no push service, so both are made up here.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    const kept = () => localStorage.getItem("test-push");
    const subscription = () => ({
      toJSON: () => JSON.parse(kept()!),
      unsubscribe: async () => (localStorage.removeItem("test-push"), true),
    });
    PushManager.prototype.getSubscription = async () => (kept() ? subscription() : null) as never;
    PushManager.prototype.subscribe = async () => {
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const p256dh = url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
      localStorage.setItem("test-push", JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`, keys: { p256dh, auth: url(crypto.getRandomValues(new Uint8Array(16))) } }));
      return subscription() as never;
    };
  });

  await page.goto("/admin/discussions");
  const link = page.getByRole("link", { name: "Get phone alerts" });
  // Locally it needs a PUSH_KEY in .dev.vars; CI always has one.
  test.skip(!process.env.CI && !(await link.isVisible()), "PUSH_KEY isn't set in .dev.vars");
  await link.click();
  await page.locator("html[data-hydrated]").waitFor();
  const alerts = page.getByRole("region", { name: "Phone alerts" });
  await alerts.getByRole("button", { name: "Turn on alerts on this device" }).click();
  await expect(alerts.getByText("Alerts are on for this device.")).toBeVisible();
  await page.reload();
  await expect(alerts.getByText("Alerts are on for this device.")).toBeVisible();

  // Nothing listens at this address, so the alert is tried, and waits to be tried again.
  await withDb((sql) => sql`
    update public.phone_alert_devices set endpoint = 'https://127.0.0.1:1/' || id where profile_id = (select id from auth.users where email = ${ada})
  `);
  await boPage.goto("/admin/discussions");
  await boPage.locator("html[data-hydrated]").waitFor();
  const write = boPage.getByRole("form", { name: "Write a post" });
  await write.getByRole("textbox", { name: "Your post" }).click();
  await boPage.keyboard.type("Hello phones");
  await write.getByRole("button", { name: "Post", exact: true }).click();
  const tries = () => withDb((sql) => sql<{ attempts: number }[]>`
    select q.attempts from public.phone_alerts q join public.phone_alert_devices d on d.id = q.device_id join auth.users u on u.id = d.profile_id where u.email = ${ada}
  `);
  await expect.poll(async () => (await tries()).map((r) => r.attempts)).toEqual([1]);

  // That address isn't this browser's any more, so it offers to turn alerts on again; then off.
  await page.reload();
  await alerts.getByRole("button", { name: "Turn on alerts on this device" }).click();
  await alerts.getByRole("button", { name: "Turn off" }).click();
  await expect(alerts.getByRole("button", { name: "Turn on alerts on this device" })).toBeVisible();
  await withDb((sql) => sql`delete from public.phone_alert_devices where profile_id = (select id from auth.users where email = ${ada})`);
});
