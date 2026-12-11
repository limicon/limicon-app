import { data } from "react-router";

import { servicesContext } from "~/context";
import { CONTENT_KEY } from "~/lib/session-content";
import { contentFileShared, saveProgress } from "~/lib/session-content.server";
import type { Route } from "./+types/content-progress";

/**
 * Saves how far the viewer got in a recording on the Content page, so its playlist can show
 * Resume or a watched video, and play on from there. Only for a recording the viewer may open.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Post it." }, { status: 405 });
  const services = context.get(servicesContext);
  const { isAdmin } = await services.membership();
  const userId = services.viewer!.userId;
  const form = await request.formData();
  const key = String(form.get("key") ?? "");
  const position = Number(form.get("position"));
  const duration = form.get("duration") ? Number(form.get("duration")) : null;
  if (!CONTENT_KEY.test(key) || !Number.isFinite(position) || position < 0 || (duration !== null && !(Number.isFinite(duration) && duration > 0))) {
    return data({ error: "That isn't a place in a recording." }, { status: 400 });
  }
  const db = services.db();
  if (!(await contentFileShared(db, key, userId, isAdmin))) return data({ error: "Not found" }, { status: 404 });
  await saveProgress(db, userId, key, {
    position: duration ? Math.min(position, duration) : position,
    duration,
    finished: form.get("finished") === "true",
  });
  return { ok: true };
}
