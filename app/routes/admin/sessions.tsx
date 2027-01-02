import { data, Form, Link, redirect, useNavigation } from "react-router";

import { Badge, card, Notice, PageHeading, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { HostRsvps } from "~/components/host-rsvps";
import { servicesContext } from "~/context";
import { listAllSessions, unpublishSession, type AdminSession } from "~/lib/admin.server";
import { isUuid } from "~/lib/uuid";
import { takeOffNotice } from "~/lib/take-off";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/sessions";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sessions · Admin · Limicon" }];
}

const FILTERS = [
  { value: "all", label: "All" },
  { value: "published", label: "On the calendar" },
  { value: "drafts", label: "Drafts" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

function matches(session: AdminSession, filter: Filter) {
  if (filter === "published") return session.published;
  if (filter === "drafts") return !session.published;
  return true;
}

async function currentEdition(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  return { services, edition };
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { services, edition } = await currentEdition(context);
  const query = new URL(request.url).searchParams;
  const show = (FILTERS.find((f) => f.value === query.get("show"))?.value ?? "all") as Filter;
  const sessions = await listAllSessions(services.db(), edition.id);
  return {
    year: edition.year,
    show,
    counts: Object.fromEntries(FILTERS.map((f) => [f.value, sessions.filter((s) => matches(s, f.value)).length])) as Record<Filter, number>,
    sessions: sessions.filter((s) => matches(s, show)),
    done: query.get("done") ?? (query.get("deleted") ? "deleted" : null),
  };
}

/** Admins can take any session off the calendar (SES-4). */
export async function action({ request, context }: Route.ActionArgs) {
  const { services, edition } = await currentEdition(context);
  const form = await request.formData();
  const sessionId = form.get("sessionId");
  if (!isUuid(sessionId)) throw data("Session not found", { status: 404 });
  const back = new URL(request.url).searchParams.get("show") ?? "all";
  const intent = form.get("intent");
  if (intent === "unpublish") {
    await unpublishSession(services.db(), edition.id, sessionId);
    throw redirect(`/admin/sessions?show=${back}&done=unpublished`);
  }
  throw data("Unknown action", { status: 400 });
}

const doneMessages: Record<string, string> = {
  deleted: "Session deleted.",
  unpublished: "Taken off the calendar. Its hosts still have it as a draft.",
};

export default function AdminSessions({ loaderData }: Route.ComponentProps) {
  const { sessions, show, counts, done, year } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <PageHeading title="Sessions">
        <p>
          Every Limicon {year} session, drafts included. Admins can edit, publish, take off the calendar or delete any
          of them, and use View RSVPs to tick or untick who came.
        </p>
      </PageHeading>
      {done && doneMessages[done] && <Notice>{doneMessages[done]}</Notice>}

      <nav aria-label="Filter sessions" className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            to={`?show=${filter.value}`}
            aria-current={show === filter.value ? "page" : undefined}
            className={`rounded-lg border px-3 py-1 text-sm font-medium ${
              show === filter.value
                ? "border-brand-15383f bg-brand-15383f text-warm-f3e6d7 dark:border-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f"
                : "border-brand-9db5b9 hover:border-brand-15383f dark:border-brand-3a5359"
            }`}
          >
            {filter.label} <span className="tabular-nums opacity-80">{counts[filter.value]}</span>
          </Link>
        ))}
      </nav>

      {sessions.length === 0 ? (
        <p>No sessions here yet.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 wrap-anywhere">
          {sessions.map((session) => (
            <li key={session.id} className={`${card} p-4`}>
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 font-semibold wrap-anywhere">
                      <Link to={`/admin/sessions/${session.id}`} className="hover:underline">{session.title}</Link>
                    </h2>
                    <Badge tone={session.published ? "green" : "amber"}>{session.published ? "On the calendar" : "Draft"}</Badge>
                  </div>
                  <p className="mt-1 text-sm">
                    {session.startsAt ? sessionTime(session.startsAt, session.endsAt!, session.timeZone) : "No date yet"}
                  </p>
                  <p className="mt-1 text-sm opacity-80">Hosted by {session.hosts.length ? session.hosts.join(", ") : "nobody"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/admin/sessions/${session.id}`} className={secondaryButton}>Edit</Link>
                  {session.published && session.startsAt && (
                    <HostRsvps viewOnly sessionId={session.id} title={session.title} startsAt={session.startsAt} className={secondaryButton} />
                  )}
                  <Form method="post" className="contents">
                    <input type="hidden" name="sessionId" value={session.id} />
                    {session.published && (
                      <ConfirmButton name="intent" value="unpublish" disabled={busy} message={`Take “${session.title}” off the calendar? Its hosts keep it as a draft. ${takeOffNotice(session)}`} className={secondaryButton}>
                        Take off calendar
                      </ConfirmButton>
                    )}
                  </Form>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A session's time in the zone its host chose, such as "Wed, Mar 17, 12:00 PM – 1:00 PM EDT". */
function sessionTime(start: Date, end: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).formatRange(new Date(start), new Date(end));
}
