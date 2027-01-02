import { describe, expect, test, vi } from "vitest";

import type { Db } from "./db.server";
import { checkSessionForm, type SessionFormInput, type SessionValues } from "./session-form";
import {
  acceptGuidelines,
  createSession,
  deleteSession,
  endSeries,
  extendOpenSeries,
  findMembers,
  getEditableSession,
  getTakeOffImpact,
  hasAcceptedGuidelines,
  ineligibleCoHosts,
  isOpenSeries,
  listOtherDates,
  listOverlappingSessions,
  listHostedSessions,
  updateSession,
} from "./sessions.server";
import { clearTable, connectTestDb } from "./test-db";

// Runs against the local Supabase database, with the app's own connection options.
const { sql, inRolledBackTransaction } = connectTestDb();

async function setUp(tx: Db) {
  const account = async (name?: [string, string]) => {
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role, raw_user_meta_data)
      values (gen_random_uuid(), ${`host-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated',
              ${tx.json(name ? { given_name: name[0], family_name: name[1] } : {})})
      returning id
    `;
    return user!.id;
  };
  const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2104) returning id`;
  const editionId = Number(edition!.id);
  const ticket = async (profileId: string) => {
    await tx`insert into public.tickets (profile_id, edition_id, status) values (${profileId}, ${editionId}, 'comp')`;
    return profileId;
  };
  return {
    host: await account(),
    other: await account(),
    editionId,
    // Registered members who can co-host, and someone without a ticket.
    ada: await ticket(await account(["Ada", "Lovelace"])),
    grace: await ticket(await account(["Grace", "Hopper"])),
    stranger: await account(["Adam", "Stranger"]),
  };
}

const form: SessionFormInput = {
  title: "Thresholds and transitions", description: "", intention: "", imageKey: "3f2a1b4c-0000-4000-8000-000000000001.webp",
  sessionTypes: ["dialog", "fun"], experience: ["kid_friendly"], date: "2027-03-17", start: "12:00",
  lengthMinutes: "60", timeZone: "America/Toronto", meetingLink: "https://zoom.us/j/1", city: "", venueNote: "",
  recorded: "no", recordingAudience: "", aiAllowed: "yes",
  aiPermissions: ["transcription"], coHosts: [], repeat: "", repeatUntil: "", repeatNoEnd: false, extraDates: [], extraStarts: [], sameDetails: true, repeatTitles: [], repeatDescriptions: [], yearRound: false,
};

function values(input: Partial<SessionFormInput> = {}): SessionValues {
  const result = checkSessionForm({ ...form, ...input }, { publish: true });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.values;
}

describe("listOverlappingSessions", () => {
  test("finds published sessions during a time, but not drafts, back-to-back ones or the session itself", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const add = (start: string, publish: boolean) => createSession(tx, { values: values({ start }), publish, userId: host, editionId });
      const noon = await add("12:00", true);
      await add("12:15", false);
      await add("13:00", true);
      const during = (start: string, end: string) => ({ startsAt: new Date(`2027-03-17T${start}:00-04:00`), endsAt: new Date(`2027-03-17T${end}:00-04:00`) });
      const found = async (start: string, end: string, except: string | null = null) =>
        (await listOverlappingSessions(tx, editionId, during(start, end), except)).map((s) => s.startsAt.slice(11, 16));
      expect(await found("12:30", "13:00")).toEqual(["16:00"]);
      expect(await found("11:00", "12:00")).toEqual([]);
      expect(await found("12:30", "13:30")).toEqual(["16:00", "17:00"]);
      expect(await found("12:30", "13:00", noon)).toEqual([]);
    });
  });
});

describe("making a saved session repeat", () => {
  test("with no end date starts a series that keeps going", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const editor = { userId: host, isAdmin: false };
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });
      expect(await isOpenSeries(tx, id)).toBe(false);
      const weekly = values({ repeat: "weekly", repeatNoEnd: true, yearRound: true });
      expect(await updateSession(tx, id, weekly, true, editionId, editor)).toBe(weekly.repeats.length);
      expect(weekly.repeats.length).toBeGreaterThan(1);
      expect(await isOpenSeries(tx, id)).toBe(true);
      expect(await listOtherDates(tx, id, true)).toHaveLength(weekly.repeats.length);
      expect((await getEditableSession(tx, id, editor))?.inSeries).toBe(true);
      // A second save with the same dates adds none.
      expect(await updateSession(tx, id, weekly, true, editionId, editor)).toBe(0);
    });
  });
});

describe("host guidelines", () => {
  test("are accepted once per edition", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      expect(await hasAcceptedGuidelines(tx, host, editionId)).toBe(false);
      await acceptGuidelines(tx, host, editionId);
      await acceptGuidelines(tx, host, editionId);
      expect(await hasAcceptedGuidelines(tx, host, editionId)).toBe(true);
    });
  });
});

describe("sessions", () => {
  test("a created session is listed for its host and comes back as saved", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });

      expect(await listHostedSessions(tx, host, editionId)).toEqual([
        expect.objectContaining({ id, title: form.title, published: true, role: "host" }),
      ]);
      const saved = await getEditableSession(tx, id, { userId: host, isAdmin: false });
      const { repeats: _, afterEvent: _a, openSeries: _o, ...saveable } = values();
      expect(saved).toEqual({ id, published: true, inSeries: false, hostId: host, coHosts: [], added: [], ...saveable });
    });
  });

  test("answers to added questions are saved, replaced, and kept when a save leaves them out", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const answer = (text: string) => [{ id: "q00000001", question: "Snacks?", value: [text], answer: text }];
      const id = await createSession(tx, { userId: host, editionId, values: { ...values(), added: answer("Tea") }, publish: false });
      expect((await getEditableSession(tx, id, { userId: host, isAdmin: false }))!.added).toEqual(answer("Tea"));
      await updateSession(tx, id, { ...values(), added: answer("Cake") }, false, editionId, { userId: host, isAdmin: false });
      expect((await getEditableSession(tx, id, { userId: host, isAdmin: false }))!.added).toEqual(answer("Cake"));
      // Publishing a draft from the list saves its columns without the form's added answers.
      await updateSession(tx, id, values(), true, editionId, { userId: host, isAdmin: false });
      expect((await getEditableSession(tx, id, { userId: host, isAdmin: false }))!.added).toEqual(answer("Cake"));
    });
  });

  test("only its hosts and admins can open a session for editing", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: false });

      expect(await getEditableSession(tx, id, { userId: other, isAdmin: false })).toBeNull();
      expect(await getEditableSession(tx, id, { userId: other, isAdmin: true })).not.toBeNull();
      expect(await getEditableSession(tx, "not-a-session", { userId: host, isAdmin: true })).toBeNull();
    });
  });

  test("updates and deletes", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: false });

      await updateSession(tx, id, values({ title: "Renamed", experience: [] }), true, editionId, { userId: host, isAdmin: false });
      expect(await getEditableSession(tx, id, { userId: host, isAdmin: false })).toMatchObject({
        title: "Renamed",
        experience: [],
        published: true,
      });

      await deleteSession(tx, id);
      expect(await listHostedSessions(tx, host, editionId)).toEqual([]);
    });
  });

  test("deleting a session members RSVPed to deletes it and its RSVPs, and queues its invites to be cancelled", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${other}, 'registered')`;

      await deleteSession(tx, id);
      expect(await getEditableSession(tx, id, { userId: host, isAdmin: true })).toBeNull();
      expect(await tx`select 1 from public.session_rsvps where session_id = ${id}`).toHaveLength(0);
      expect(await tx`select 1 from public.calendar_sync_queue where session_id = ${id}`).toHaveLength(1);
    });
  });

  test("taking an upcoming session off the calendar uninvites its RSVPs", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, ada, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${other}, 'registered'), (${id}, ${ada}, 'registered')`;

      await updateSession(tx, id, values(), false, editionId, { userId: host, isAdmin: false });
      expect(await getEditableSession(tx, id, { userId: host, isAdmin: false })).toMatchObject({ published: false });
      expect(await tx`select 1 from public.session_rsvps where session_id = ${id}`).toHaveLength(0);
    });
  });

  test("the take-off warning counts places, and an ended session keeps its RSVPs", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, ada, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });
      await tx`
        insert into public.session_rsvps (session_id, profile_id, status)
        values (${id}, ${other}, 'registered'), (${id}, ${ada}, 'registered')
      `;
      expect(await getTakeOffImpact(tx, id)).toEqual({ registered: 2, ended: false });

      await tx`update public.sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = ${id}`;
      expect(await getTakeOffImpact(tx, id)).toEqual({ registered: 2, ended: true });
      await updateSession(tx, id, values(), false, editionId, { userId: host, isAdmin: false });
      expect(await tx`select 1 from public.session_rsvps where session_id = ${id}`).toHaveLength(2);
    });
  });

  test("co-hosts are saved and changed with the session, and hosting replaces their RSVPs", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, ada, grace, editionId } = await setUp(tx);
      const id = await createSession(tx, { userId: host, editionId, values: values(), publish: true });
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${ada}, 'registered'), (${id}, ${other}, 'registered')`;

      const coHosts = (ids: string[]) => ids.map((personId) => ({ id: personId, name: "" }));
      await updateSession(tx, id, values({ coHosts: coHosts([ada, grace, host]) }), true, editionId, { userId: host, isAdmin: false });
      const saved = await getEditableSession(tx, id, { userId: grace, isAdmin: false });
      expect(saved?.hostId).toBe(host);
      expect(saved?.coHosts).toEqual([
        { id: ada, name: "Ada Lovelace" },
        { id: grace, name: "Grace Hopper" },
      ]);
      expect(await tx`select profile_id from public.session_rsvps where session_id = ${id}`).toEqual([{ profile_id: other }]);

      await updateSession(tx, id, values({ coHosts: coHosts([grace]) }), true, editionId, { userId: host, isAdmin: false });
      expect((await getEditableSession(tx, id, { userId: host, isAdmin: false }))?.coHosts.map((p) => p.name)).toEqual(["Grace Hopper"]);
      expect(await listHostedSessions(tx, host, editionId)).toHaveLength(1);
    });
  });

  test("a year-round session marks its whole series", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const yearRound = async (id: string) =>
        (await tx<{ year_round: boolean }[]>`select year_round from public.sessions where series_id = (select series_id from public.sessions where id = ${id}) order by starts_at`).map((r) => r.year_round);
      const weekly = checkSessionForm({ ...form, repeat: "weekly", repeatUntil: "2027-03-31", yearRound: true }, { publish: true });
      if (!weekly.ok) throw new Error(JSON.stringify(weekly.errors));
      const id = await createSession(tx, { userId: host, editionId, values: weekly.values, publish: true });
      expect(await yearRound(id)).toEqual([true, true, true]);
      expect((await getEditableSession(tx, id, { userId: host, isAdmin: false }))?.yearRound).toBe(true);

      // Unticking it on any date unticks the series.
      const [later] = await listOtherDates(tx, id, false);
      await updateSession(tx, later!.id, values({ yearRound: false }), true, editionId, { userId: host, isAdmin: false });
      expect(await yearRound(id)).toEqual([false, false, false]);
    });
  });

  test("a series with no end date keeps 12 weeks of dates, and ends when its host says", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      await tx`update public.editions set starts_on = '2027-03-07', ends_on = '2027-04-03' where id = ${editionId}`;
      const open = checkSessionForm(
        { ...form, date: "2027-03-17", repeat: "weekly", repeatNoEnd: true, yearRound: true },
        { publish: true, eventWindow: { first: "2027-03-07", last: "2027-04-03" }, today: "2027-03-01" },
      );
      if (!open.ok) throw new Error(JSON.stringify(open.errors));
      const id = await createSession(tx, { userId: host, editionId, values: open.values, publish: true });
      const dates = async () =>
        tx<{ id: string; day: string; editionId: number | null }[]>`
          select id, to_char(starts_at at time zone time_zone, 'YYYY-MM-DD') as day, edition_id::int as "editionId"
          from public.sessions where series_id = (select series_id from public.sessions where id = ${id}) order by starts_at
        `;
      let all = await dates();
      expect(all).toHaveLength(13);
      // Dates during Limicon belong to the edition; later ones to Liminal Calendar only.
      expect(all.filter((d) => d.editionId === Number(editionId)).map((d) => d.day)).toEqual(["2027-03-17", "2027-03-24", "2027-03-31"]);
      expect(all.at(-1)).toMatchObject({ day: "2027-06-09", editionId: null });
      expect(await isOpenSeries(tx, id)).toBe(true);

      // A month on, the job adds dates up to 12 weeks ahead, copying the latest with its host, and
      // adds nothing more on a second run.
      const later = new Date("2027-04-14T12:00:00Z");
      expect(await extendOpenSeries(tx, later)).toBe(4);
      expect(await extendOpenSeries(tx, later)).toBe(0);
      all = await dates();
      expect(all.at(-1)).toMatchObject({ day: "2027-07-07", editionId: null });
      const [newest] = await tx`select h.profile_id, s.title, s.year_round from public.sessions s join public.session_hosts h on h.session_id = s.id where s.id = ${all.at(-1)!.id}`;
      expect(newest).toMatchObject({ profile_id: host, title: form.title, year_round: true });

      // Ending it after the third date removes the later dates that haven't started, and the job stops.
      expect(await endSeries(tx, id, "2027-03-31", { userId: host, isAdmin: false })).toEqual({ removed: 14, keptThis: true });
      expect((await dates()).map((d) => d.day)).toEqual(["2027-03-17", "2027-03-24", "2027-03-31"]);
      expect(await isOpenSeries(tx, id)).toBe(false);
      expect(await extendOpenSeries(tx, later)).toBe(0);
    });
  });

  test("a series that can't be extended is logged, and the ones after it still are", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clearTable(tx, "session_series");
      const { host, editionId } = await setUp(tx);
      const weekly = { date: "2026-12-26", repeat: "weekly", repeatNoEnd: true, yearRound: true } as const;
      const add = (input: Partial<SessionFormInput>) => createSession(tx, { userId: host, editionId, values: values({ ...weekly, ...input }), publish: true });
      const seriesOf = async (id: string) => (await tx<{ id: string }[]>`select series_id as id from public.sessions where id = ${id}`)[0]!.id;
      const lastDay = async (series: string) =>
        (await tx<{ day: string }[]>`select to_char(max(starts_at at time zone time_zone), 'YYYY-MM-DD') as day from public.sessions where series_id = ${series}`)[0]!.day;
      // Greenland's clocks skip 23:30 on 27 March 2027, which the next date can't be worked out for.
      const stuck = await seriesOf(await add({ timeZone: "America/Nuuk", start: "23:30" }));
      const after = await seriesOf(await add({}));
      await tx`update public.session_series set created_at = now() - interval '1 day' where id = ${stuck}`;
      expect([await lastDay(stuck), await lastDay(after)]).toEqual(["2027-03-20", "2027-03-20"]);

      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      await extendOpenSeries(tx, new Date("2027-01-02T00:00:00Z"));
      const messages = logged.mock.calls;
      logged.mockRestore();
      expect(messages).toEqual([[expect.objectContaining({ message: "Extending a series failed", series: stuck })]]);
      expect([await lastDay(stuck), await lastDay(after)]).toEqual(["2027-03-20", "2027-03-27"]);
    });
  });

  test("hosting a published Limicon session makes its hosts Liminal hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, ada, grace, editionId } = await setUp(tx);
      const role = async (id: string) => (await tx<{ liminal_role: string | null }[]>`select liminal_role from public.profiles where id = ${id}`)[0]!.liminal_role;
      await tx`update public.profiles set liminal_role = 'manager' where id = ${grace}`;

      // A draft makes no one a host.
      const id = await createSession(tx, { userId: host, editionId, values: values({ coHosts: [{ id: ada, name: "" }] }), publish: false });
      expect(await role(host)).toBeNull();

      // Publishing does, co-hosts included; a manager stays a manager.
      await updateSession(tx, id, values({ coHosts: [{ id: ada, name: "" }, { id: grace, name: "" }] }), true, editionId, { userId: host, isAdmin: false });
      expect([await role(host), await role(ada), await role(grace)]).toEqual(["host", "host", "manager"]);

      // Taking it down takes nothing away.
      await updateSession(tx, id, values(), false, editionId, { userId: host, isAdmin: false });
      expect(await role(ada)).toBe("host");

      await createSession(tx, { userId: other, editionId, values: values(), publish: true });
      expect(await role(other)).toBe("host");
    });
  });

  test("a repeating session is saved as one linked session per date", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, other, editionId } = await setUp(tx);
      const weekly = checkSessionForm({ ...form, repeat: "weekly", repeatUntil: "2027-03-31" }, { publish: true });
      if (!weekly.ok) throw new Error(JSON.stringify(weekly.errors));
      const id = await createSession(tx, { userId: host, editionId, values: weekly.values, publish: true });

      const hosted = await listHostedSessions(tx, host, editionId);
      expect(hosted.map((s) => s.startsAt?.toISOString())).toEqual([
        "2027-03-17T16:00:00.000Z",
        "2027-03-24T16:00:00.000Z",
        "2027-03-31T16:00:00.000Z",
      ]);
      expect(hosted.every((s) => s.published && s.role === "host")).toBe(true);

      const others = await listOtherDates(tx, id, false);
      expect(others.map((d) => d.startsAt?.toISOString())).toEqual(["2027-03-24T16:00:00.000Z", "2027-03-31T16:00:00.000Z"]);
      // Each date is its own session: unpublishing one hides it from members only.
      await tx`update public.sessions set published = false where id = ${others[1]!.id}`;
      expect(await listOtherDates(tx, id, true)).toHaveLength(1);
      // A session that doesn't repeat has no other dates.
      const single = await createSession(tx, { userId: other, editionId, values: values(), publish: true });
      expect(await listOtherDates(tx, single, false)).toEqual([]);
    });
  });

  test("a series in parts saves each date's own title and description", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, editionId } = await setUp(tx);
      const parts = checkSessionForm(
        { ...form, repeat: "weekly", repeatUntil: "2027-03-31", sameDetails: false, repeatTitles: ["Part 2", ""], repeatDescriptions: ["", "The last part"] },
        { publish: true },
      );
      if (!parts.ok) throw new Error(JSON.stringify(parts.errors));
      await createSession(tx, { userId: host, editionId, values: parts.values, publish: true });
      const rows = await tx<{ title: string; description: string | null; doc: unknown }[]>`
        select s.title, s.description, s.description_doc as doc from public.sessions s
        join public.session_hosts h on h.session_id = s.id and h.profile_id = ${host}
        order by s.starts_at
      `;
      expect(rows.map((r) => [r.title, r.description])).toEqual([
        [form.title, null],
        ["Part 2", null],
        [form.title, "The last part"],
      ]);
      expect(rows[2]!.doc).toMatchObject({ type: "doc" });
    });
  });

  test("only registered members can be found and added as co-hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ada, grace, stranger, editionId } = await setUp(tx);
      // Admins can co-host in any edition, so leave out any already in the local database.
      const found = (await findMembers(tx, editionId, "@ad")).filter(({ id }) => [ada, grace, stranger].includes(id));
      expect(found.map((person) => person.name)).toEqual(["Ada Lovelace"]);
      expect(found[0]!.hint).toMatch(/^h•••@example\.org$/);
      expect(await findMembers(tx, editionId, "")).toEqual([]);
      expect(await findMembers(tx, editionId, "%")).toEqual([]);
      expect(await ineligibleCoHosts(tx, editionId, [ada, grace, stranger])).toEqual([stranger]);
    });
  });

  test("the database refuses to publish an incomplete session", async () => {
    // The failed insert aborts this transaction, which then rolls back everything it made.
    await expect(
      sql.begin(async (raw) => {
        const tx = raw as unknown as Db;
        const { host, editionId } = await setUp(tx);
        await createSession(tx, { userId: host, editionId, values: { ...values(), sessionTypes: [] }, publish: true });
      }),
    ).rejects.toThrow(/sessions_published_complete/);
  });
});
