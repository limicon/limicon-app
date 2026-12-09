import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { canEditLiminalEvent, findLiminalPeople, getLiminalEvent, getLiminalRole, listLiminalEvents, listLiminalHosted, setLiminalRole } from "./liminal.server";
import { BLANK_SESSION, checkSessionForm, THEMES, type SessionFormInput } from "./session-form";
import { createSession, extendOpenSeries } from "./sessions.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database, with the app's own connection options.
const { inRolledBackTransaction } = connectTestDb();

const tag = crypto.randomUUID().slice(0, 8);

async function setUp(tx: Db) {
  const account = async (first: string) => {
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role, raw_user_meta_data)
      values (gen_random_uuid(), ${`liminal-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated',
              ${tx.json({ given_name: first, family_name: tag })})
      returning id
    `;
    return user!.id;
  };
  const [edition] = await tx<{ id: number }[]>`
    insert into public.editions (year, starts_on, ends_on) values (2105, '2105-03-01', '2105-03-31') returning id
  `;
  return { host: await account("Hana"), other: await account("Otto"), editionId: Number(edition!.id) };
}

/** An event from Liminal Calendar's form, which checks with the `liminal` option. */
function liminalValues(input: Partial<SessionFormInput>, today = "2105-01-01") {
  const result = checkSessionForm(
    { ...BLANK_SESSION, title: `Circle ${tag}`, description: "A weekly circle", date: "2105-02-06", start: "18:00", lengthMinutes: "60", timeZone: "America/Chicago", meetingLink: "https://meet.example.org/x", yearRound: true, recorded: "no", ...input },
    { publish: true, liminal: true, today },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.values;
}

describe("Liminal Calendar's events", () => {
  test("lists published year-round sessions, with the meeting link only for people going", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId: null, values: liminalValues({}), publish: true });
      // A Limicon-only session isn't Liminal's.
      const limicon = checkSessionForm(
        { ...BLANK_SESSION, title: `Limicon only ${tag}`, date: "2105-03-05", start: "10:00", theme: THEMES[0], sessionTypes: ["fun"], recorded: "no", timeZone: "America/Chicago" },
        { publish: false },
      );
      if (!limicon.ok) throw new Error(JSON.stringify(limicon.errors));
      await createSession(tx, { userId: host, editionId, values: limicon.values, publish: true });

      const now = new Date("2105-01-01T00:00:00Z");
      const listed = await listLiminalEvents(tx, { viewerId: null, now, past: false, keyword: tag });
      expect(listed.map((event) => event.title)).toEqual([`Circle ${tag}`]);
      expect(listed[0]).toMatchObject({ editionId: null, hosts: [`Hana ${tag}`], myRsvp: null });
      expect(await listLiminalEvents(tx, { viewerId: null, now, past: false, keyword: "Hana" })).not.toHaveLength(0);

      expect(await getLiminalEvent(tx, id, other)).toMatchObject({ meetingLink: null, hasMeetingLink: true, viewerHosts: false });
      expect(await getLiminalEvent(tx, id, host)).toMatchObject({ meetingLink: "https://meet.example.org/x", viewerHosts: true });
    });
  });

  test("its hosts and Limicon admins edit a Liminal event, and Limicon sessions are edited on Limicon", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId: null, values: liminalValues({}), publish: true });
      expect(await canEditLiminalEvent(tx, id, { userId: host, canEditAny: false })).toBe(true);
      expect(await canEditLiminalEvent(tx, id, { userId: other, canEditAny: false })).toBe(false);
      expect(await canEditLiminalEvent(tx, id, { userId: other, canEditAny: true })).toBe(true);
      await tx`update public.sessions set edition_id = ${editionId}, theme = ${THEMES[0]}, session_types = '{fun}' where id = ${id}`;
      expect(await canEditLiminalEvent(tx, id, { userId: host, canEditAny: true })).toBe(false);
      expect(await listLiminalHosted(tx, host)).toMatchObject([{ id, editionId }]);
    });
  });

  test("a series with no end date that began on Liminal stays off Limicon's schedule", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host } = await setUp(tx);
      const values = liminalValues({ repeat: "weekly", repeatNoEnd: true });
      const id = await createSession(tx, { userId: host, editionId: null, values, publish: true });
      // Only this series, so other open series in the database don't use up the job's run.
      await tx`delete from public.session_series where id <> (select series_id from public.sessions where id = ${id})`;
      // The dates added later fall during Limicon 2105 but join no edition, since the event has no
      // theme or session types for Limicon's schedule.
      expect(await extendOpenSeries(tx, new Date("2105-03-20T00:00:00Z"))).toBeGreaterThan(0);
      const dates = await tx<{ editionId: number | null }[]>`
        select o.edition_id as "editionId" from public.sessions s join public.sessions o on o.series_id = s.series_id where s.id = ${id}
      `;
      expect(dates.length).toBeGreaterThan(13);
      expect(dates.every((date) => date.editionId === null)).toBe(true);
    });
  });
});

describe("Liminal roles", () => {
  test("finds any active account, and sets its role", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { other } = await setUp(tx);
      expect(await findLiminalPeople(tx, `Otto ${tag}`)).toMatchObject([{ id: other, name: `Otto ${tag}`, role: null }]);
      await setLiminalRole(tx, other, "host");
      expect(await getLiminalRole(tx, other)).toBe("host");
      await tx`update public.profiles set deactivated_at = now() where id = ${other}`;
      expect(await findLiminalPeople(tx, `Otto ${tag}`)).toEqual([]);
      expect(await getLiminalRole(tx, "00000000-0000-0000-0000-000000000000")).toBeUndefined();
    });
  });
});
