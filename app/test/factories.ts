import type { AdminTeam, Privilege } from "../lib/admin-roles";
import type { Db } from "../lib/db.server";

export type Person = { id: string; email: string; sessionId: string; name: string };
export type Edition = { id: number; year: number };

type PersonOptions = { first?: string; last?: string; email?: string };

/**
 * Makes the people and things tests need, straight in the database. Each app gets a Limicon edition
 * of its own on first use, in a far-off year no other test holds, so it's the current one and tests
 * running at once don't wait for each other.
 */
export function factories(tx: Db) {
  let current: Promise<Edition> | undefined;

  /** The current Limicon. Its dates are far ahead, so it hasn't started. */
  const edition = () => (current ??= insertEdition(4000 + Math.floor(Math.random() * 5000)));

  /** Another Limicon, before the current one unless `year` says otherwise. */
  const newEdition = async (year?: number) => insertEdition(year ?? (await edition()).year - 1 - Math.floor(Math.random() * 900));

  async function insertEdition(year: number): Promise<Edition> {
    const [row] = await tx<{ id: string }[]>`
      insert into public.editions (year, starts_on, ends_on, starts_at, ends_at, start_time_zone, end_time_zone, name)
      values (${year}, ${`${year}-03-20`}, ${`${year}-03-28`}, ${`${year}-03-20T14:00:00Z`}, ${`${year}-03-28T22:00:00Z`}, 'America/Toronto', 'America/Toronto', ${`Limicon ${year}`})
      returning id
    `;
    return { id: Number(row!.id), year };
  }

  /** Someone with an account and nothing else. */
  async function person({ first = "Pat", last = "Example", email = `t-${crypto.randomUUID()}@example.org` }: PersonOptions = {}): Promise<Person> {
    await edition();
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated', now()) returning id
    `;
    await tx`update public.profiles set first_name = ${first}, last_name = ${last} where id = ${user!.id}`;
    return { id: user!.id, email, sessionId: crypto.randomUUID(), name: `${first} ${last}`.trim() };
  }

  /** Gives someone a ticket to the current Limicon, with registration finished. */
  async function ticket(who: Person, status: "paid" | "comp" | "refunded" = "paid", { registered = true } = {}) {
    const { id } = await edition();
    if (registered) {
      await tx`
        insert into public.registrations (profile_id, edition_id, welcome_step, questions_saved_at) values (${who.id}, ${id}, 'done', now())
        on conflict (profile_id, edition_id) do update set welcome_step = 'done'
      `;
    }
    await tx`insert into public.tickets (profile_id, edition_id, status) values (${who.id}, ${id}, ${status})`;
  }

  /** A ticket holder who has finished registering, so the Members area opens. */
  async function member(options?: PersonOptions) {
    const who = await person(options);
    await ticket(who);
    return who;
  }

  /** Someone with the built-in Admin role, on `teams`. */
  async function admin({ teams = [], ...options }: PersonOptions & { teams?: AdminTeam[] } = {}) {
    const who = await person({ first: "Admin", ...options });
    await tx`insert into public.admin_permissions (profile_id, permission, teams) values (${who.id}, 'full', ${teams}::text[])`;
    return who;
  }

  /** Someone with a role that gives only `privileges`. */
  async function helper(privileges: Privilege[], options?: PersonOptions) {
    const who = await person({ first: "Helper", ...options });
    const key = `t_${crypto.randomUUID().slice(0, 8)}`;
    await tx`insert into public.admin_roles (key, name, privileges) values (${key}, ${key}, ${privileges}::text[])`;
    await tx`insert into public.admin_permissions (profile_id, permission) values (${who.id}, ${key})`;
    return who;
  }

  type SessionOptions = {
    host?: Person; coHosts?: Person[]; title?: string; types?: string[]; startsAt?: Date | string; minutes?: number; timeZone?: string;
    published?: boolean; yearRound?: boolean; meetingLink?: string | null; description?: string | null; editionId?: number | null;
  };

  /** A session on the current Limicon's calendar, an hour long and a week from now unless told otherwise. */
  async function session(options: SessionOptions = {}): Promise<string> {
    const { host, coHosts = [], title = "A session", types = ["dialog"], startsAt = new Date(Date.now() + 7 * 24 * 3600_000), minutes = 60, timeZone = "UTC",
      published = true, yearRound = false, meetingLink = "https://meet.example.org/room", description = null } = options;
    const editionId = options.editionId === undefined ? (await edition()).id : options.editionId;
    const start = new Date(startsAt);
    const [row] = await tx<{ id: string }[]>`
      insert into public.sessions (edition_id, title, description, session_types, starts_at, ends_at, time_zone, meeting_link, published, year_round)
      values (${editionId}, ${title}, ${description}, ${types}::text[], ${start}, ${new Date(start.getTime() + minutes * 60_000)}, ${timeZone}, ${meetingLink}, ${published}, ${yearRound})
      returning id
    `;
    for (const [who, role] of [...(host ? [[host, "host"] as const] : []), ...coHosts.map((c) => [c, "co-host"] as const)]) {
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${who.id}, ${role})`;
    }
    return row!.id;
  }

  async function rsvp(who: Person, sessionId: string, status: "registered" | "waitlisted" = "registered") {
    await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${sessionId}, ${who.id}, ${status})`;
  }

  return { edition, newEdition, person, ticket, member, admin, helper, session, rsvp };
}
