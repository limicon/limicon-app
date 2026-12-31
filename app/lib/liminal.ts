/**
 * Liminal Calendar, the year-round calendar beside Limicon (docs/feature-liminal-calendar.md).
 * Pure rules, shared by Limicon's pages and Liminal Calendar's.
 */
import { BLANK_SESSION, type SessionFormInput } from "~/lib/session-form";

/** Liminal Calendar's own domain, which can point at this app alongside Limicon's. */
export const LIMINAL_DOMAIN = "liminalcalendar.com";

/**
 * Liminal Calendar's home page: `LIMINAL_URL` when set, such as https://liminalcalendar.com/liminal
 * once that domain points here, else /liminal at Limicon's own address.
 */
export function liminalHome(liminalUrl: string | null | undefined, appUrl: string): string {
  return (liminalUrl?.trim() || `${appUrl.replace(/\/$/, "")}/liminal`).replace(/\/$/, "");
}

/**
 * Whether Limicon is in session on `today` ("YYYY-MM-DD"): within the current edition's first
 * and last days. Without both dates, it isn't (LIM-19, LIM-20).
 */
export function limiconInSession(edition: { firstDay: string | null; lastDay: string | null } | null, today: string): boolean {
  if (!edition?.firstDay || !edition.lastDay) return false;
  return edition.firstDay <= today && today <= edition.lastDay;
}

/** Someone's role on Liminal Calendar: null for a member, which is any account. */
export type LiminalRole = "host" | "manager" | null;

/** What a visitor may do on Liminal Calendar (LIM-11 to LIM-13). */
export type LiminalAccess = {
  signedIn: boolean;
  role: LiminalRole;
  /** RSVP to events after Limicon: any signed-in account that isn't deactivated. */
  canRsvp: boolean;
  /** Has a Limicon ticket or role, so may also RSVP to the dates during Limicon (LIM-8a). */
  limiconMember: boolean;
  /** Create events, and edit the ones they host: hosts, managers and Limicon admins. */
  canHost: boolean;
  /** Edit or remove any Liminal event: Limicon admins. */
  canEditAny: boolean;
  /** Move people between member and host: managers and Limicon admins. */
  canManage: boolean;
  /** Make someone a Liminal Calendar Manager, or stop them being one: Limicon admins. */
  canGrantManager: boolean;
};

/**
 * Liminal Calendar's rules, from an account's facts. Its roles have no bearing on Limicon, and
 * Limicon's none on Liminal, except that Limicon admins can do everything on both.
 */
export function liminalAccess(facts: {
  signedIn: boolean;
  deactivated: boolean;
  role: LiminalRole;
  limiconAdmin: boolean;
  limiconMember: boolean;
}): LiminalAccess {
  const active = facts.signedIn && !facts.deactivated;
  const admin = active && facts.limiconAdmin;
  const role = active ? facts.role : null;
  return {
    signedIn: facts.signedIn,
    role,
    canRsvp: active,
    limiconMember: active && facts.limiconMember,
    canHost: admin || role === "host" || role === "manager",
    canEditAny: admin,
    canManage: admin || role === "manager",
    canGrantManager: admin,
  };
}

/** Whether someone may RSVP to an event: a date during Limicon is for Limicon's ticket holders. */
export function canRsvpTo(access: LiminalAccess, event: { editionId: number | null }): boolean {
  return access.canRsvp && (event.editionId === null || access.limiconMember);
}

/**
 * Whether `access` may give `target` the role `next`. Managers move people between member and
 * host, but can't touch a manager's role or make one; Limicon admins can do all of it.
 */
export function canSetRole(access: LiminalAccess, target: LiminalRole, next: LiminalRole): boolean {
  if (!access.canManage || target === next) return false;
  if (target === "manager" || next === "manager") return access.canGrantManager;
  return true;
}

/** Remembers, across signing in, which Liminal Calendar page to come back to. */
export const RETURN_COOKIE = "liminal_return";

/** Liminal Calendar's pages someone may come back to after signing in, besides those by id below. */
const RETURN_PAGES = new Set(["/liminal", "/liminal/about", "/liminal/host", "/liminal/host/new", "/liminal/members"]);

/** An event's page, or editing it, by the event's id. */
const RETURN_EVENT = /^\/liminal\/(events|host)\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A Liminal Calendar page to return to after signing in, or null for anything else. Values come
 * from addresses and cookies, so only listed pages pass: a new page needs adding here.
 */
export function liminalReturnPath(value: string | null | undefined): string | null {
  return value && (RETURN_PAGES.has(value) || RETURN_EVENT.test(value)) ? value : null;
}

/** The return path from a request's cookies, if it set one. */
export function readReturnCookie(cookieHeader: string | null): string | null {
  const raw = cookieHeader
    ?.split(";")
    .map((part) => part.trim().split("="))
    .find(([name]) => name === RETURN_COOKIE)?.[1];
  if (!raw) return null;
  try {
    return liminalReturnPath(decodeURIComponent(raw));
  } catch {
    return null;
  }
}

/**
 * Paths liminalcalendar.com serves itself: its pages, what signing in and pictures need, and the
 * live build its open tabs check (docs/strategy-deployment.md).
 */
const LIMINAL_HOST_PATHS = /^\/(liminal(\/|\.data$|$)|auth\/|sign-out|media\/|assets\/|__manifest|favicon|version$)/;

/**
 * Whether a request came to one of Liminal Calendar's own hosts: liminalcalendar.com, or the
 * host `LIMINAL_URL` names when that isn't Limicon's, such as a test subdomain before the domain
 * itself switches over.
 */
function onLiminalHost(url: URL, appUrl: string, liminalUrl: string | null | undefined): boolean {
  const host = url.hostname.replace(/^www\./, "");
  if (host === LIMINAL_DOMAIN) return true;
  const liminal = new URL(liminalHome(liminalUrl, appUrl)).hostname;
  return liminal !== new URL(appUrl).hostname && host === liminal.replace(/^www\./, "");
}

/**
 * Where a request to Liminal Calendar's own host belongs, when it points at this app: its home
 * page is Liminal Calendar's, and Limicon's own pages move to Limicon's address. Null to serve the
 * request as it is, as for every request to Limicon's own address.
 */
export function liminalHostRedirect(url: URL, appUrl: string, liminalUrl?: string | null): string | null {
  if (!onLiminalHost(url, appUrl, liminalUrl)) return null;
  if (url.pathname === "/") return `/liminal${url.search}`;
  if (LIMINAL_HOST_PATHS.test(url.pathname)) return null;
  return `${appUrl}${url.pathname}${url.search}`;
}

/** Whether a path is one of Liminal Calendar's pages, which keep their own look. */
export function isLiminalPath(pathname: string): boolean {
  return /^\/liminal(\/|\.data$|$)/.test(pathname);
}

/**
 * The browser tab icons for a page: Liminal Calendar's calendar with a lit doorway
 * (`design/liminal-icon.svg`) on its pages, and Limicon's knot, without the wordmark, everywhere else.
 */
export function tabIcons(pathname: string) {
  return isLiminalPath(pathname)
    ? { ico: "/favicon-liminal.ico", png: "/favicon-liminal-32.png", apple: "/favicon-liminal-180.png" }
    : { ico: "/favicon.ico", png: "/favicon-32.png", apple: "/apple-touch-icon.png" };
}

/** How View members sorts its chart. The first is the default. */
export const MEMBER_SORTS = [
  { value: "name", label: "Name, A to Z" },
  { value: "name-desc", label: "Name, Z to A" },
  { value: "newest", label: "Joined, newest first" },
  { value: "oldest", label: "Joined, oldest first" },
  { value: "role", label: "Role" },
] as const;

/** Which roles View members shows. */
export const MEMBER_FILTERS = [
  { value: "all", label: "Everyone" },
  { value: "member", label: "Members" },
  { value: "host", label: "Hosts" },
  { value: "manager", label: "Managers" },
] as const;

export type MemberQuery = {
  q: string;
  sort: (typeof MEMBER_SORTS)[number]["value"];
  role: (typeof MEMBER_FILTERS)[number]["value"];
};

/**
 * View members' search, sort and filter, from its address; anything unknown falls back to the
 * default. The page itself opens in the order last used (app/lib/list-sort.ts).
 */
export function readMemberQuery(params: URLSearchParams): MemberQuery {
  const sort = MEMBER_SORTS.find((option) => option.value === params.get("sort"))?.value ?? "name";
  const role = MEMBER_FILTERS.find((option) => option.value === params.get("role"))?.value ?? "all";
  return { q: (params.get("q") ?? "").trim().slice(0, 100), sort, role };
}

/** A role's name as View members shows it. */
export function roleName(role: LiminalRole): string {
  return role === "manager" ? "Liminal Calendar Manager" : role === "host" ? "Host" : "Member";
}

/**
 * An event as saved, with the fields Liminal's edit form covers taken from what it posted: the
 * details hosts change during the year. Limicon's own fields (session types other than in
 * person, recording, the assistant, intention, photo) stay as saved, so the session still belongs
 * on Limicon's schedule (LIM-16).
 */
export function mergeLiminalEdit(saved: SessionFormInput, posted: SessionFormInput, inPerson: boolean): SessionFormInput {
  return {
    ...saved,
    title: posted.title,
    description: posted.description,
    date: posted.date,
    start: posted.start,
    lengthMinutes: posted.lengthMinutes,
    timeZone: posted.timeZone,
    meetingLink: posted.meetingLink,
    city: posted.city,
    venueNote: posted.venueNote,
    coHosts: posted.coHosts,
    sessionTypes: [...saved.sessionTypes.filter((type) => type !== "in_person"), ...(inPerson ? ["in_person"] : [])],
    yearRound: true,
  };
}

/**
 * A new event from Liminal Calendar's form (LIM-12): the fields the form covers, and how it
 * repeats. It has no Limicon session types besides in person, or recording, so it stays on
 * Liminal Calendar and never joins Limicon's schedule.
 */
export function newLiminalEvent(posted: SessionFormInput, inPerson: boolean): SessionFormInput {
  return {
    ...mergeLiminalEdit({ ...BLANK_SESSION, recorded: "no", aiAllowed: "no" }, posted, inPerson),
    repeat: posted.repeat,
    repeatUntil: posted.repeatUntil,
    repeatNoEnd: posted.repeatNoEnd,
    sameDetails: true,
  };
}
