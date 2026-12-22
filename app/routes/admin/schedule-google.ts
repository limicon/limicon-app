import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { readCookie } from "~/lib/liminal-handoff";
import { connectCalendar, consentUrl, disconnectCalendar, GOOGLE_STATE_COOKIE, readAccess } from "~/lib/personal-calendar.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/schedule-google";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

const stateCookie = (state: string | null) => `${GOOGLE_STATE_COOKIE}=${state ?? ""}; Path=/admin/schedule/google; Max-Age=${state ? 600 : 0}; HttpOnly; Secure; SameSite=Lax`;

/** Sends the viewer to Google to connect their own calendar, or disconnects it. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { personalCalendar: config, appUrl } = services.settings;
  const viewer = services.viewer!.userId;
  const form = await request.formData();
  if (form.get("intent") === "disconnect") {
    await disconnectCalendar(services.db(), config, viewer);
    throw redirect("/admin/schedule?google=disconnected");
  }
  if (!config) throw redirect("/admin/schedule");
  const access = readAccess(form.get("access"));
  // Tied to this browser and account, so a link someone else made can't connect their calendar here.
  const state = `${crypto.randomUUID()}.${access}.${viewer}`;
  throw redirect(consentUrl(config, appUrl, state, access), { headers: { "Set-Cookie": stateCookie(state) } });
}

/** Where Google sends the viewer back. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { personalCalendar: config, appUrl } = services.settings;
  const viewer = services.viewer!.userId;
  const query = new URL(request.url).searchParams;
  const [state, code] = [query.get("state"), query.get("code")];
  const expected = readCookie(request.headers.get("Cookie"), GOOGLE_STATE_COOKIE);
  const ok = Boolean(config && code && state && state === expected && state.endsWith(`.${viewer}`)) && (await connectCalendar(services.db(), config!, appUrl, viewer, code!, readAccess(state!.split(".")[1])));
  throw redirect(`/admin/schedule?google=${ok ? "connected" : "failed"}`, { headers: { "Set-Cookie": stateCookie(null) } });
}
