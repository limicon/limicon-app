import { data, Link } from "react-router";

import { Badge, card, formatWhen, Notice } from "~/components/admin-ui";
import { SessionEditor } from "~/components/session-editor";
import { servicesContext } from "~/context";
import { getMemberForm } from "~/lib/form-wording.server";
import { getAdminSessionMeta } from "~/lib/admin.server";
import { isUuid } from "~/lib/uuid";
import { canStartRepeating, saveSessionForm, type SessionPaths } from "~/lib/session-actions.server";
import { repeatsMade, sessionToFormInput } from "~/lib/session-form";
import { getEditableSession, getTakeOffImpact } from "~/lib/sessions.server";
import { timeZoneNames } from "~/lib/zoned-time";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/session-edit";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Session"} · Admin · Limicon` }];
}

const ADMIN_PATHS: SessionPaths = { list: "/admin/sessions", session: (id) => `/admin/sessions/${id}` };

/** Any session in the current edition: admins may edit them all (SES-4). */
async function sessionForAdmin(context: Route.LoaderArgs["context"], sessionId: string) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition || !isUuid(sessionId)) throw data("Session not found", { status: 404 });
  const db = services.db();
  const [session, meta] = await Promise.all([
    getEditableSession(db, sessionId, { userId: services.viewer!.userId, isAdmin: true }),
    getAdminSessionMeta(db, edition.id, sessionId),
  ]);
  if (!session || !meta) throw data("Session not found", { status: 404 });
  return { services, edition, session, meta };
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, session, edition, meta } = await sessionForAdmin(context, params.sessionId);
  const query = new URL(request.url).searchParams;
  return {
    ...(await getMemberForm(services.db(), "host-session")),
    id: session.id,
    title: session.title,
    published: session.published,
    hostId: session.hostId,
    input: sessionToFormInput(session),
    added: session.added,
    meta,
    takeOff: await getTakeOffImpact(services.db(), session.id),
    year: edition.year,
    lastDay: edition.lastDay,
    canRepeat: canStartRepeating(session),
    repeats: Number(query.get("repeats")) || 0,
    timeZones: timeZoneNames(),
    saved: query.get("saved"),
    warning: query.get("warning"),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services } = await sessionForAdmin(context, params.sessionId);
  return saveSessionForm(request, services, params.sessionId, ADMIN_PATHS);
}

const savedMessages: Record<string, string> = {
  published: "Saved, and on the calendar.",
  draft: "Saved as a draft. Only its hosts and admins can see it.",
};

/** The hosts' session editor, inside the console, with what only admins see and set. */
export default function AdminSessionEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { published, saved, warning, meta } = loaderData;
  return (
    <>
      <p>
        <Link to="/admin/sessions" className="underline">Back to all sessions</Link>
      </p>
      <div className="mt-4 mb-6 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-3xl font-semibold wrap-anywhere">{loaderData.title}</h1>
        <Badge tone={published ? "green" : "amber"}>{published ? "On the calendar" : "Draft"}</Badge>
      </div>
      {saved && savedMessages[saved] && !actionData && (
        <Notice>
          <p className="font-semibold">{savedMessages[saved]}{loaderData.repeats > 0 && ` ${repeatsMade(loaderData.repeats)}.`}</p>
          {warning && <p className="mt-1">{warning}</p>}
        </Notice>
      )}

      <section aria-label="Admin details" className={`${card} mb-8 grid grid-cols-1 gap-4 wrap-anywhere sm:grid-cols-2`}>
        <div>
          <h2 className="font-semibold">Hosts</h2>
          {meta.hosts.length === 0 ? (
            <p className="mt-1 text-sm">Nobody hosts this session.</p>
          ) : (
            <ul className="mt-1 text-sm">
              {meta.hosts.map((host) => (
                <li key={host.id}>
                  <Link to={`/admin/users/${host.id}`} className="underline">{host.name}</Link>
                  {host.role === "co-host" ? " (co-host)" : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h2 className="font-semibold">RSVPs</h2>
          <p className="mt-1 text-sm">
            {meta.rsvps} going
          </p>
          <p className="mt-1 text-sm opacity-80">
            Created {formatWhen(meta.createdAt)} · updated {formatWhen(meta.updatedAt)}
          </p>
        </div>
      </section>

      <SessionEditor
        key={loaderData.id + String(published)}
        sessionId={loaderData.id}
        initial={actionData?.input ?? loaderData.input}
        errors={actionData?.errors}
        status={published ? "published" : "draft"}
        year={loaderData.year}
        timeZones={loaderData.timeZones}
        hostId={loaderData.hostId}
        lastDay={loaderData.lastDay}
        canRepeat={loaderData.canRepeat}
        takeOff={loaderData.takeOff}
        deleteBy="admin"
        wording={loaderData.wording}
        additions={loaderData.additions}
        addedErrors={actionData?.addedErrors}
        added={loaderData.added}
      />
    </>
  );
}
