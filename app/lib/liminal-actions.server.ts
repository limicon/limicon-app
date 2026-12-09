/**
 * Saving events from Liminal Calendar's form (LIM-15). Callers check the viewer may host, and for
 * an existing event that they may edit it (`canEditLiminalEvent`).
 */
import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { inactiveLiminalPeople } from "~/lib/liminal.server";
import { checkSessionForm, readSessionForm } from "~/lib/session-form";
import { createSession, deleteSession, endSeries, updateSession } from "~/lib/sessions.server";

export async function saveLiminalEvent(request: Request, services: RequestServices, sessionId: string | null) {
  const form = await request.formData();
  const intent = form.get("intent");
  const db = services.db();

  if (intent === "delete" && sessionId) {
    await deleteSession(db, sessionId);
    throw redirect("/liminal/host?deleted=1");
  }
  if (intent === "endSeries" && sessionId) {
    const { removed, keptThis } = await endSeries(db, sessionId, String(form.get("lastDate") ?? ""));
    throw redirect(keptThis ? `/liminal/host/${sessionId}?ended=${removed}` : "/liminal/host?deleted=1");
  }

  // Every event here is year round, and has no Limicon theme, types or recording question.
  const input = { ...readSessionForm(form), yearRound: true };
  const result = checkSessionForm(input, { publish: true, liminal: true, today: new Date().toISOString().slice(0, 10) });
  if (!result.ok) return data({ input, errors: result.errors }, { status: 400 });

  // Co-hosts need an active account; any account will do.
  const inactive = await inactiveLiminalPeople(db, result.values.coHostIds);
  if (inactive.length) {
    const coHosts = input.coHosts.filter((person) => !inactive.includes(person.id));
    return data({ input: { ...input, coHosts }, errors: { coHosts: "Some co-hosts' accounts aren't active, so we took them out." } }, { status: 400 });
  }

  const id = sessionId ?? (await createSession(db, { userId: services.viewer!.userId, editionId: null, values: result.values, publish: true }));
  if (sessionId) await updateSession(db, sessionId, result.values, true, null);
  const params = new URLSearchParams({ saved: "1" });
  if (!sessionId && result.values.repeats.length) params.set("repeats", String(result.values.repeats.length));
  if (result.warnings.length) params.set("warning", result.warnings[0]!);
  throw redirect(`/liminal/host/${id}?${params}`);
}
