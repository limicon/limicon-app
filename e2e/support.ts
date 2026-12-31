import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import postgres from "postgres";

/** A new address each run, so earlier runs' emails and accounts never match. */
export function newEmail() {
  return `e2e-${crypto.randomUUID()}@example.com`;
}

/**
 * Signs `email` in, making the account if it's new, by giving the browser the session cookie a real
 * sign-in would. It opens no page and sends no email; `e2e/sign-in.spec.ts` covers the emailed link.
 */
export async function signIn(page: Page, request: APIRequestContext, email: string) {
  // A sign-in link's token, saved as Supabase Auth saves one it emails.
  const token = createHash("sha224").update(crypto.randomUUID()).digest("hex");
  // The local auth server reads these columns as text, and fails on the nulls a plain insert leaves.
  await withDb(async (sql) => {
    await sql`
      insert into auth.users (instance_id, id, email, aud, role, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), ${email}, 'authenticated', 'authenticated',
        now(), '', '', '', '', '{"provider":"email","providers":["email"]}', '{}', now(), now()
      where not exists (select 1 from auth.users where email = ${email})
    `;
    await sql`
      with account as (
        update auth.users set recovery_token = ${token}, recovery_sent_at = now() where email = ${email} returning id
      )
      insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
      select gen_random_uuid(), id, 'recovery_token', ${token}, ${email} from account
      on conflict (user_id, token_type) do update set token_hash = excluded.token_hash, created_at = now(), updated_at = now()
    `;
  });
  const response = await request.post(`${process.env.SUPABASE_API_URL}/auth/v1/verify`, {
    headers: { apikey: process.env.SUPABASE_ANON_KEY! },
    data: { type: "email", token_hash: token },
  });
  expect(response.ok(), await response.text()).toBe(true);
  await useSession(page, await response.text());
}

/** Gives the browser the session Supabase Auth answered a sign-in with. */
export async function useSession(page: Page, session: string) {
  // The cookie `@supabase/ssr` keeps the session in (app/lib/supabase.server.ts), named for the host.
  const value = `base64-${Buffer.from(session).toString("base64url")}`;
  const name = `sb-${new URL(process.env.SUPABASE_API_URL!).hostname.split(".")[0]}-auth-token`;
  const chunks = value.match(/.{1,3180}/g)!;
  await page.context().addCookies(chunks.map((chunk, i) => ({
    name: chunks.length === 1 ? name : `${name}.${i}`, value: chunk, domain: "localhost", path: "/", sameSite: "Lax" as const,
  })));
}

/** Signs `email` in as a person does: the sign-in page, then the link emailed to them. */
export async function signInByEmail(page: Page, request: APIRequestContext, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  // Sending the email is the slow step: about 0.2s alone, but over 2.5s while several test
  // browsers start at once on a small machine, which crowds the default 5s.
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  await page.goto(await signInLink(request, email));
  // Sign-in lands members in the Members area and everyone else on registration.
  await expect(page).toHaveURL(/\/(members|tickets)$/);
}

/** Waits for the sign-in email to `email` to reach Mailpit, and returns the link in it. */
export async function signInLink(request: APIRequestContext, email: string) {
  const mailpit = process.env.MAILPIT_URL;
  let link: string | undefined;
  await expect(async () => {
    const search = await request.get(`${mailpit}/api/v1/search`, {
      params: { query: `to:"${email}"` },
    });
    const { messages } = await search.json();
    expect(messages).toHaveLength(1);
    const message = await request.get(`${mailpit}/api/v1/message/${messages[0].ID}`);
    link = (await message.json()).HTML.match(/href="(https?:\/\/[^"]+\/auth\/callback\?[^"]+)"/)?.[1];
    expect(link).toBeDefined();
    link = link!.replaceAll("&amp;", "&");
  }).toPass({ timeout: 10_000 });
  return link!;
}

/** Runs `work` against the local database with a short-lived connection. */
export async function withDb<T>(work: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is unset; e2e/global-setup.ts sets it");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}

/**
 * Makes an account for `email` that isn't signed in, such as another member hosting a session. A plain
 * insert leaves `created_at` empty, which `global-setup.ts` needs to clear the account away, and nulls
 * the local auth server can't read when the account asks to sign in.
 */
export async function createAccount(email: string) {
  await withDb((sql) => sql`
    insert into auth.users (instance_id, id, email, aud, role, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), ${email}, 'authenticated', 'authenticated', now(),
      '', '', '', '', '{"provider":"email","providers":["email"]}', '{}', now(), now())
  `);
}

/**
 * Waits for what an open page's own checks for news bring in. The page checks as a member comes back
 * to its tab, so this says they did, rather than waiting up to 20 seconds for the next timed check.
 */
export async function expectNews(page: Page, arrived: () => Promise<void>) {
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await arrived();
  }).toPass({ timeout: 20_000, intervals: [100, 250, 500] });
}

/**
 * Turns the Host a Session form on for the current edition, in the local database, so members
 * see Host a session as a live link (CAL-9). Tests only ever turn it on, so they can run together.
 */
export async function openHostForm() {
  await withDb((sql) => sql`
    update public.editions set host_form_open = true where id = (select id from public.editions order by year desc limit 1)
  `);
}

/**
 * Gives the account for `email` a comp ticket for the current edition, in the local database. Its
 * registration is already finished, unless `registered` is false, so the Members area opens.
 */
export async function giveTicket(email: string, { registered = true } = {}) {
  if (registered) {
    await withDb((sql) => sql`
      insert into public.registrations (profile_id, edition_id, welcome_step)
      select u.id, (select id from public.editions order by year desc limit 1), 'done'
      from auth.users u
      where u.email = ${email}
      on conflict (profile_id, edition_id) do update set welcome_step = 'done'
    `);
  }
  await withDb((sql) => sql`
    insert into public.tickets (profile_id, edition_id, status)
    select u.id, (select id from public.editions order by year desc limit 1), 'comp'
    from auth.users u
    where u.email = ${email}
  `);
}

/** Sets the profile name of the account for `email`. */
export async function setName(email: string, first: string, last: string) {
  await withDb((sql) => sql`
    update public.profiles set first_name = ${first}, last_name = ${last}
    where id = (select id from auth.users where email = ${email})
  `);
}

/**
 * Puts a published session on the current edition's calendar, hosted by the account for
 * `hostEmail`, straight into the local database. Returns its id.
 */
export async function publishSession(args: {
  hostEmail: string;
  title: string;
  /** Session types; a dialog unless given. */
  types?: string[];
  startsAt: string;
  minutes: number;
  timeZone: string;
  meetingLink?: string;
}) {
  return withDb(async (sql) => {
    const [row] = await sql<{ id: string }[]>`
      insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, meeting_link, published)
      values ((select id from public.editions order by year desc limit 1), ${args.title}, ${args.types ?? ["dialog"]}::text[],
              ${args.startsAt}, ${args.startsAt}::timestamptz + ${`${args.minutes} minutes`}::interval, ${args.timeZone},
              ${args.meetingLink ?? null}, true)
      returning id
    `;
    await sql`
      insert into public.session_hosts (session_id, profile_id, role)
      select ${row!.id}, id, 'host' from auth.users where email = ${args.hostEmail}
    `;
    return row!.id;
  });
}

/** RSVPs the account for `email` to a session, straight into the local database. */
export async function rsvpTo(email: string, sessionId: string) {
  await withDb((sql) => sql`
    insert into public.session_rsvps (session_id, profile_id, status)
    select ${sessionId}, id, 'registered' from auth.users where email = ${email}
  `);
}
