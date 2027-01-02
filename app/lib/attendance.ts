/**
 * Attendance: the app's Join link for online sessions, and coming back to it after signing in
 * (docs/feature-sessions.md → Attendance). Members get the Join link in place of the meeting's
 * own address, so the app knows who came before sending them on.
 */
import { isUuid } from "~/lib/uuid";

/** The app's Join link for a session, which records the member and opens the meeting. */
export const joinPath = (sessionId: string) => `/members/schedule/${sessionId}/join`;

/** The Join link in full, for calendar invites. */
export const joinUrl = (appUrl: string, sessionId: string) => `${appUrl.replace(/\/$/, "")}${joinPath(sessionId)}`;

/**
 * Whether a session's hosts and admins can tick off who came: once it has started. A click on its
 * Join link counts a little earlier (attendance.server.ts → joinSession), for people who arrive early.
 */
export function attendanceOpen(session: { startsAt: Date | string }, now: number): boolean {
  return now >= new Date(session.startsAt).getTime();
}

/** Remembers, across signing in, which session's Join link to come back to. */
export const JOIN_RETURN_COOKIE = "join_return";

/** A session id from the sign-in page's `?join=` or the cookie, or null for anything else. */
export function joinSessionId(value: string | null | undefined): string | null {
  return value && isUuid(value) ? value.toLowerCase() : null;
}

/** The session id a request's cookies say to join after signing in, if any. */
export function readJoinReturnCookie(cookieHeader: string | null): string | null {
  const raw = cookieHeader
    ?.split(";")
    .map((part) => part.trim().split("="))
    .find(([name]) => name === JOIN_RETURN_COOKIE)?.[1];
  return joinSessionId(raw);
}

/**
 * Sets the cookie to come back to a session's Join link, or to the Incident Report form
 * or the phone app (sign-in-return.ts → INCIDENT_RETURN, APP_RETURN), or with null clears it. Lasts an hour.
 */
export function joinReturnCookie(to: string | null): string {
  return to
    ? `${JOIN_RETURN_COOKIE}=${to}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax`
    : `${JOIN_RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
