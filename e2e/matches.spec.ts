import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { createAccount, giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("a match's picture opens their profile, and the chat icon starts a chat, unless they take no messages", async ({ page, request }) => {
  const [ada, grace, alan] = [newEmail(), newEmail(), newEmail()];
  for (const [email, last] of [[grace, "Hopper"], [alan, "Quiet"]] as const) {
    await createAccount(email);
    await giveTicket(email);
    await setName(email, "Match", last);
  }
  await signIn(page, request, ada);
  await giveTicket(ada);
  // Today's saved matches, so no AI runs.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date());
  const ids = await withDb(async (sql) => {
    const id = async (email: string) => (await sql<{ id: string }[]>`select id from auth.users where email = ${email}`)[0]!.id;
    const [me, one, two] = [await id(ada), await id(grace), await id(alan)];
    await sql`update public.profiles set headline = 'Gardener', time_zone = 'UTC' where id = ${me}`;
    await sql`update public.profiles set ai_integration = 'full' where id in ${sql([me, one, two])}`;
    await sql`update public.profiles set allow_messages = false where id = ${two}`;
    const match = (id: string) => ({ id, name: "", avatarKey: null, isAdmin: false, headline: null, location: null, percent: 80, miles: null, reason: "You both grow food.", allowMessages: true });
    await sql`
      insert into public.member_match_results (profile_id, day, source_hash, result)
      values (${me}, ${day}, ${createHash("sha256").update("Gardener").digest("hex")}, ${sql.json({ status: "ok", most: [match(one), match(two)], least: [], placed: false })})
    `;
    return { one, two };
  });

  await page.goto("/members/people/matches");
  await expect(page.getByText("You both grow food.").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Message Match Hopper" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Message Match Quiet" })).toHaveCount(0);
  if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/m.png` });

  await page.getByTitle("Match Hopper’s profile").click();
  await expect(page).toHaveURL(`/members/people/${ids.one}`);
  await page.goBack();
  await page.getByRole("link", { name: "Message Match Hopper" }).click();
  await expect(page).toHaveURL(`/members/chats/${ids.one}`);
});
