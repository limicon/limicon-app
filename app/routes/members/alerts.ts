import { data } from "react-router";

import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { BUILD_ID } from "~/lib/build-id";
import { chatVersion, countUnreadMessages } from "~/lib/chats.server";
import { countUnseenNotifications, listNotifications, markNotificationsRead, markNotificationsSeen } from "~/lib/community.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/alerts";

const json = (body: unknown) => Response.json(body, { headers: { "Cache-Control": "no-store" } });

/**
 * The numbers on the bell and chat icon, which every Members page checks while it's open. `?list`
 * gives the bell's pop-up its notifications, and `?chat=<member or group>` that chat's
 * version, which changes with its messages and reactions.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const query = new URL(request.url).searchParams;
  if (query.has("list")) {
    const [notifications, viewerZone] = await Promise.all([
      listNotifications(db, userId),
      getViewerZone(db, userId, request.headers.get("Cookie")),
    ]);
    return json({ notifications, zone: viewerZone.zone });
  }
  const chat = query.get("chat");
  if (chat !== null) {
    if (!isUuid(chat)) throw data("Not found", { status: 404 });
    return json({ version: await chatVersion(db, userId, chat) });
  }
  const [notifications, messages] = await Promise.all([countUnseenNotifications(db, userId), countUnreadMessages(db, userId)]);
  // The live build too, so open Members pages learn of a deploy without asking /version.
  return json({ notifications, messages, build: BUILD_ID });
}

/** Marks the member's notifications seen (`seen`, up to an id) or read (`read` for one, `read-all` up to an id). */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const form = await request.formData();
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) throw data("Not found", { status: 404 });
  switch (form.get("intent")) {
    case "seen":
      await markNotificationsSeen(db, userId, id);
      break;
    case "read":
      await markNotificationsRead(db, userId, { id });
      break;
    case "read-all":
      await markNotificationsRead(db, userId, { upTo: id });
      break;
    default:
      throw data("Unknown action", { status: 400 });
  }
  return json({ ok: true });
}
