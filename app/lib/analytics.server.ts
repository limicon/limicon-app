/** Writing the events a request tracked, and whether they're recorded at all (docs/feature-analytics.md). */
import { hasIdentity, type RecordedEvent } from "~/lib/analytics";
import type { Db } from "~/lib/db.server";

/** An event waiting for the response to go, with who did it. */
export type TrackedEvent = RecordedEvent & { profileId: string | null };

/** Whether statistics are on for the current edition, so pages know to send any. */
export async function analyticsOn(sql: Db): Promise<boolean> {
  const [row] = await sql<{ on: boolean }[]>`select analytics_on as "on" from public.editions where live order by year desc limit 1`;
  return row?.on ?? false;
}

/**
 * Writes a request's events in one insert. The database checks the edition's switch, each member's
 * opt-out and whether their account is deactivated. `anonymous` is for browsers sending Global
 * Privacy Control: their events are counted without saying whose they are.
 */
export async function recordEvents(sql: Db, events: TrackedEvent[], { anonymous }: { anonymous: boolean }) {
  const rows = events.map((event) => ({
    name: event.name,
    route: event.route,
    session_id: event.sessionId,
    props: event.props,
    profile_id: hasIdentity(event.name) ? event.profileId : null,
    anonymous,
  }));
  await sql`select public.record_analytics_events(${sql.json(rows as never)})`;
}
