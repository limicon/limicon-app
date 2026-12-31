import { Form, Link } from "react-router";

import { Badge, card, inputClass, primaryButton } from "~/components/admin-ui";
import { editionFor } from "~/lib/current-edition.server";
import { fullTimeRange } from "~/lib/format-time";
import { listEventSessions } from "~/lib/limicon-events.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-sessions";

/** Admins only, as on the Sessions page: drafts are here too. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sessions · Limicon Events · Admin · Limicon" }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  // The session editor opens only the current event's sessions.
  return { q, editable: edition.current, sessions: await listEventSessions(services.db(), edition.id, q) };
}

/** An event's Sessions, in the order they happen, searchable by title, host or words in the description. */
export default function LimiconSessions({ loaderData }: Route.ComponentProps) {
  const { q, sessions, editable } = loaderData;
  return (
    <>
      <Form method="get" role="search" className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <label htmlFor="q" className="block font-medium">Search by title, host or keywords</label>
          <input key={q} id="q" name="q" type="search" defaultValue={q} maxLength={200} className={`${inputClass} mt-1`} />
        </div>
        <button type="submit" className={primaryButton}>Search</button>
        {q && <Link to="." className="py-2 underline">Clear</Link>}
      </Form>
      <p role="status" className="mb-3">
        {sessions.length} {sessions.length === 1 ? "session" : "sessions"}{q && ` matching “${q}”`}
      </p>
      <ul className="grid grid-cols-1 gap-3 wrap-anywhere">
        {sessions.map((s) => (
          <li key={s.id} className={`${card} p-4`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 font-semibold wrap-anywhere">
                {editable ? <Link to={`/admin/sessions/${s.id}`} className="hover:underline">{s.title}</Link> : s.title}
              </h2>
              {!s.published && <Badge tone="amber">Draft</Badge>}
            </div>
            <p className="mt-1 text-sm">{s.startsAt && s.endsAt ? fullTimeRange(s.startsAt, s.endsAt, s.timeZone) : "No date yet"}</p>
            <p className="mt-1 text-sm opacity-80">
              Hosted by {s.hosts.length ? s.hosts.join(", ") : "nobody"} · {s.rsvps} {s.rsvps === 1 ? "RSVP" : "RSVPs"}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
