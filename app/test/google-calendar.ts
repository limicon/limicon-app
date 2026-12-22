import { vi } from "vitest";

import type { GoogleItem } from "../lib/admin-event-google";
import type { GoogleCalendarConfig } from "../lib/google-calendar.server";

export const googleConfig: GoogleCalendarConfig = {
  clientId: "id", clientSecret: "secret", refreshToken: "refresh", scheduleCalendarId: "s", invitesCalendarId: "i", appUrl: "https://app.example.org", liminal: null,
};

/**
 * Stands in for Google Calendar with one calendar: it keeps each event's last body, deleted ones as
 * cancelled, and lists what changed since a sync token. `edit` is someone changing an event there.
 */
export function fakeGoogle() {
  const events = new Map<string, GoogleItem>();
  const calls: string[] = [];
  const log: string[] = [];
  /** The dates of repeating events, by event, as Google would work them out. */
  const dates = new Map<string, GoogleItem[]>();
  const state = { forgets: false };
  const put = (id: string, body: object) => {
    const event = { ...body, id, updated: new Date().toISOString() } as GoogleItem;
    events.set(id, event);
    log.push(id);
    return event;
  };
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(String(address));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "token", expires_in: 3600 });
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const [, , , ...path] = url.pathname.split("/");
    const what = path[0] === "users" ? "list" : path[4] ? "dates" : path[2] ? (method === "GET" && !path[3] ? "changes" : "event") : "calendar";
    const updates = url.searchParams.get("sendUpdates");
    calls.push(`${method} ${what}${updates ? ` ${updates}` : ""}`);
    if (what === "list") return Response.json({ items: [] });
    if (what === "calendar") return Response.json({ id: "admin@group.calendar.google.com" });
    if (what === "dates") return Response.json({ items: dates.get(path[3]!) ?? [] });
    if (what === "changes") {
      const token = url.searchParams.get("syncToken");
      if (token && state.forgets) {
        state.forgets = false;
        return Response.json({ error: { message: "gone" } }, { status: 410 });
      }
      return Response.json({ items: [...new Set(log.slice(Number(token ?? 0)))].map((id) => events.get(id)), nextSyncToken: String(log.length), timeZone: "America/Toronto" });
    }
    const id = path[3] ?? body.id;
    if (method === "GET") return events.has(id) ? Response.json(events.get(id)) : Response.json({}, { status: 404 });
    if (method === "DELETE") {
      if (!events.has(id) || events.get(id)!.status === "cancelled") return Response.json({}, { status: 410 });
      put(id, { ...events.get(id), status: "cancelled" });
      return new Response(null, { status: 204 });
    }
    return Response.json(put(id, body));
  });
  return {
    calls, events, dates, state,
    live: () => [...events.values()].filter((e) => e.status !== "cancelled"),
    edit: (id: string, change: Partial<GoogleItem>) => put(id, { ...events.get(id), ...change }),
  };
}
