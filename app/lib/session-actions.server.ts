import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { refusedFields } from "~/lib/analytics";
import { readAddedAnswers, valuesOf } from "~/lib/form-builder";
import { missingSessionAnswers } from "~/lib/form-required";
import { getMemberForm } from "~/lib/form-wording.server";
import { checkSessionForm, readSessionForm, sessionHasEnded, sessionToFormInput, type SessionFormInput } from "~/lib/session-form";
import { createSession, deleteSession, endSeries, getEditableSession, hostIsDeactivated, ineligibleCoHosts, updateSession, type EditableSession } from "~/lib/sessions.server";

const HOST_DEACTIVATED =
  "This session's host has a deactivated account, so it can't go on the calendar. To run it without them, host it as a new session.";

/**
 * The signed-in member as `getEditableSession` takes them. Only the Admin role opens everyone's
 * sessions, as in the console; other roles, such as Bookkeeper, leave their holder an ordinary host.
 */
export async function sessionEditor(services: RequestServices) {
  return { userId: services.viewer!.userId, isAdmin: (await services.privileges()).has("admin") };
}

/** Whether a saved session can be made to repeat: it has no other dates and hasn't ended. */
export function canStartRepeating(session: EditableSession) {
  return !session.inSeries && !sessionHasEnded(session);
}

/** Whether publishing would put a deactivated member's session that hasn't ended on the calendar. */
async function lacksActiveHost(services: RequestServices, sessionId: string, endsAt: Date | null) {
  return (!endsAt || endsAt > new Date()) && (await hostIsDeactivated(services.db(), sessionId));
}

/**
 * Puts a draft on the calendar as it was saved, for a member who may edit it. It passes the same
 * checks as publishing from the form; otherwise nothing changes and `problems` says what to add.
 */
export async function publishDraft(
  services: RequestServices,
  sessionId: string,
): Promise<{ ok: true; title: string } | { ok: false; problems: string[] }> {
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  const db = services.db();
  const session = await getEditableSession(db, sessionId, await sessionEditor(services));
  if (!session) throw data("Session not found", { status: 404 });
  if (await lacksActiveHost(services, sessionId, session.endsAt)) return { ok: false, problems: [HOST_DEACTIVATED] };
  const input = sessionToFormInput(session);
  const result = checkSessionForm(input, {
    publish: true,
    eventWindow: { first: edition.firstDay, last: edition.lastDay },
    now: new Date(),
  });
  if (!result.ok) services.track("form_rejected", { form: "session", fields: refusedFields(result.errors) });
  if (!result.ok) return { ok: false, problems: [...new Set(Object.values(result.errors).filter((e): e is string => Boolean(e)))] };
  const { additions } = await getMemberForm(db, "host-session");
  const missing = missingSessionAnswers(additions, input);
  const addedErrors = readAddedAnswers("host-session", additions, savedValues(input, session.added ?? [])).errors;
  if (Object.keys(missing).length || Object.keys(addedErrors).length) {
    services.track("form_rejected", { form: "session", fields: refusedFields(missing, addedErrors) });
    return { ok: false, problems: ["Some questions need an answer to publish. Open Edit to answer them."] };
  }
  if ((await ineligibleCoHosts(db, edition.id, result.values.coHostIds)).length) {
    services.track("form_rejected", { form: "session", fields: ["coHosts"] });
    return { ok: false, problems: ["A co-host isn't registered for this Limicon. Open Edit to change the co-hosts."] };
  }
  await updateSession(db, sessionId, result.values, true, edition.id, await sessionEditor(services));
  return { ok: true, title: session.title };
}

/** A saved session's answers, as the form would post them, for checking added questions. */
function savedValues(input: SessionFormInput, added: Parameters<typeof valuesOf>[1]) {
  const { sessionTypes, experience, recorded, aiAllowed, aiPermissions } = input;
  return valuesOf({ sessionTypes, experience, recorded, aiAllowed, aiPermissions }, added);
}

/** Where the editor's pages live: the Members area's for hosts, the admin console's for admins. */
export type SessionPaths = { list: string; session: (id: string) => string };

const HOST_PATHS: SessionPaths = { list: "/members/host", session: (id) => `/members/host/${id}` };

/**
 * Handles a post from the Host a Session form, for a new session (`sessionId` null) or one the
 * caller has already checked the member may edit. Saves and goes to the session's page, or
 * returns what was entered with the errors to fix.
 */
export async function saveSessionForm(
  request: Request,
  services: RequestServices,
  sessionId: string | null,
  paths: SessionPaths = HOST_PATHS,
) {
  const form = await request.formData();
  const intent = form.get("intent");
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });

  if (intent === "delete" && sessionId) {
    await deleteSession(services.db(), sessionId);
    throw redirect(`${paths.list}?deleted=1`);
  }
  if (intent === "endSeries" && sessionId) {
    const lastDate = String(form.get("lastDate") ?? "");
    const { removed, keptThis } = await endSeries(services.db(), sessionId, lastDate, await sessionEditor(services));
    throw redirect(keptThis ? `${paths.session(sessionId)}?ended=${removed}` : `${paths.list}?deleted=1`);
  }

  // Saving as a draft takes a session off the calendar, so only a form that says so may.
  if (intent !== "publish" && intent !== "draft") throw data("Unknown action", { status: 400 });
  const publish = intent === "publish";
  const input = readSessionForm(form);
  // A published session may keep its saved start, which admins may edit after it happens; any
  // other start must be in the future.
  const saved = sessionId ? await getEditableSession(services.db(), sessionId, await sessionEditor(services)) : null;
  // The form asks about repeating only when the session has no other dates and hasn't ended.
  if (saved && !canStartRepeating(saved)) input.repeat = "";
  const result = checkSessionForm(input, {
    publish,
    eventWindow: { first: edition.firstDay, last: edition.lastDay },
    today: new Date().toISOString().slice(0, 10),
    now: new Date(),
    savedStart: saved?.published ? saved.startsAt : null,
  });
  // Added questions need answers only to publish, like the built-in ones.
  const { additions } = await getMemberForm(services.db(), "host-session");
  const added = readAddedAnswers("host-session", additions, form, { draft: !publish });
  const addedErrors = added.errors;
  const missing = publish ? missingSessionAnswers(additions, input) : {};
  if (!result.ok || Object.keys(addedErrors).length || Object.keys(missing).length) {
    const errors = { ...missing, ...(result.ok ? {} : result.errors) };
    services.track("form_rejected", { form: "session", fields: refusedFields(errors, addedErrors) });
    return data({ input, errors, addedErrors }, { status: 400 });
  }
  result.values.added = added.answers;

  const db = services.db();
  if (publish && sessionId && (await lacksActiveHost(services, sessionId, result.values.endsAt))) {
    return data({ input, errors: { coHosts: HOST_DEACTIVATED }, addedErrors }, { status: 400 });
  }
  // Co-hosts must be registered for this edition (SES-5).
  const ineligible = await ineligibleCoHosts(db, edition.id, result.values.coHostIds);
  if (ineligible.length) {
    services.track("form_rejected", { form: "session", fields: ["coHosts"] });
    const names = input.coHosts.filter((person) => ineligible.includes(person.id)).map((person) => person.name || "Someone");
    const coHosts = input.coHosts.filter((person) => !ineligible.includes(person.id));
    const errors = { coHosts: `${names.join(", ")} ${names.length === 1 ? "isn't" : "aren't"} registered for Limicon ${edition.year}, so we took them out. Co-hosts need a ticket.` };
    return data({ input: { ...input, coHosts }, errors, addedErrors }, { status: 400 });
  }

  let id = sessionId;
  let repeats = result.values.repeats.length;
  if (id) repeats = await updateSession(db, id, result.values, publish, edition.id, await sessionEditor(services));
  else id = await createSession(db, { userId: services.viewer!.userId, editionId: edition.id, values: result.values, publish });

  const params = new URLSearchParams({ saved: publish ? "published" : "draft" });
  if (repeats) params.set("repeats", String(repeats));
  if (result.warnings.length) params.set("warning", result.warnings[0]!);
  throw redirect(`${paths.session(id)}?${params}`);
}
