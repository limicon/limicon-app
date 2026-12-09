/**
 * Saving edits from Liminal Calendar's event form (LIM-16). Liminal edits the same sessions as
 * Limicon's schedule, so a change made between Limicons shows on both. The form covers the
 * details hosts change during the year; Limicon's own fields (theme, session types, recording,
 * added questions) stay as saved. Callers check the viewer may edit it (`canEditLiminalEvent`).
 */
import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { mergeLiminalEdit } from "~/lib/liminal";
import { inactiveLiminalPeople, sessionEditionWindow } from "~/lib/liminal.server";
import { checkSessionForm, readSessionForm, sessionToFormInput } from "~/lib/session-form";
import { applyToSeriesDates, deleteSession, endSeries, getEditableSession, laterSeriesDates, updateSession } from "~/lib/sessions.server";

const DAY = 24 * 60 * 60 * 1000;

export async function saveLiminalEvent(request: Request, services: RequestServices, sessionId: string) {
  const form = await request.formData();
  const intent = form.get("intent");
  const db = services.db();

  if (intent === "delete") {
    await deleteSession(db, sessionId);
    throw redirect("/liminal/host?deleted=1");
  }
  if (intent === "endSeries") {
    const { removed, keptThis } = await endSeries(db, sessionId, String(form.get("lastDate") ?? ""));
    throw redirect(keptThis ? `/liminal/host/${sessionId}?ended=${removed}` : "/liminal/host?deleted=1");
  }

  const saved = await getEditableSession(db, sessionId, { userId: services.viewer!.userId, isAdmin: true });
  if (!saved) throw data("Event not found", { status: 404 });
  const base = sessionToFormInput(saved);
  const posted = readSessionForm(form);
  const inPerson = form.get("inPerson") === "yes";
  const input = mergeLiminalEdit(base, posted, inPerson);
  const window = await sessionEditionWindow(db, sessionId);
  const result = checkSessionForm(input, {
    publish: saved.published,
    // A session with Limicon's theme and types keeps Limicon's rules; one without them is Liminal's.
    liminal: !base.theme,
    eventWindow: { first: null, last: window.lastDay },
    today: new Date().toISOString().slice(0, 10),
  });
  if (!result.ok) return data({ input, errors: result.errors }, { status: 400 });

  // Co-hosts need an active account; any account will do.
  const inactive = await inactiveLiminalPeople(db, result.values.coHostIds);
  if (inactive.length) {
    const coHosts = input.coHosts.filter((person) => !inactive.includes(person.id));
    return data({ input: { ...input, coHosts }, errors: { coHosts: "Some co-hosts' accounts aren't active, so we took them out." } }, { status: 400 });
  }

  // "This and later dates": found before the edit, since it may move this date.
  const later = form.get("applyToLater") === "on" ? await laterSeriesDates(db, sessionId) : [];
  await updateSession(db, sessionId, result.values, saved.published, window.editionId);
  if (later.length) {
    const dayShift = Math.round((Date.parse(input.date) - Date.parse(base.date)) / DAY) || 0;
    await applyToSeriesDates(db, later, result.values, { dayShift, start: input.start, lengthMinutes: Number(input.lengthMinutes) });
  }

  const params = new URLSearchParams({ saved: "1" });
  if (later.length) params.set("later", String(later.length));
  if (result.warnings.length) params.set("warning", result.warnings[0]!);
  throw redirect(`/liminal/host/${sessionId}?${params}`);
}
