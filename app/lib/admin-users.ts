/**
 * The Users page's filters, sorting and download columns, shared by its server code, its CSV
 * download and the page itself. Unknown values in the address fall back to the defaults.
 */
import type { SortDir } from "~/lib/admin-tables";

export const TICKET_FILTERS = [
  { value: "any", label: "Everyone" },
  { value: "holder", label: "Active members (ticket this year)" },
  { value: "alumni", label: "Alumni (no ticket this year)" },
  { value: "none", label: "No ticket this year" },
  { value: "paid", label: "Paid" },
  { value: "comp", label: "Comped" },
  { value: "pending", label: "Incomplete checkout" },
  { value: "refunded", label: "Refunded" },
] as const;

export const ROLE_FILTERS = [
  { value: "any", label: "Any role" },
  { value: "admin", label: "Admins (any role)" },
  { value: "host", label: "Hosts" },
  { value: "member", label: "No role" },
] as const;

export const ACCOUNT_FILTERS = [
  { value: "active", label: "Active accounts" },
  { value: "deactivated", label: "Deactivated" },
  { value: "all", label: "All accounts" },
] as const;

/** Each sort with the direction it starts in; a table heading flips it. */
export const USER_SORTS = [
  { value: "newest", label: "Newest accounts", dir: "desc" },
  { value: "first", label: "First name", dir: "asc" },
  { value: "last", label: "Last name", dir: "asc" },
  { value: "email", label: "Email", dir: "asc" },
  { value: "ticket", label: "Ticket", dir: "asc" },
  { value: "price", label: "Price", dir: "desc" },
  { value: "ordered", label: "Order date", dir: "desc" },
  { value: "signin", label: "Last sign-in", dir: "desc" },
] as const;

type Value<T extends readonly { value: string }[]> = T[number]["value"];
export type UserSort = Value<typeof USER_SORTS>;

export type UserFilters = {
  q: string;
  ticket: Value<typeof TICKET_FILTERS>;
  tier: number | null;
  /** One of ROLE_FILTERS, or `r:<role key>` for the people holding one role. */
  role: Value<typeof ROLE_FILTERS> | `r:${string}`;
  account: Value<typeof ACCOUNT_FILTERS>;
  sort: UserSort;
  dir: SortDir;
  page: number;
};

function pick<T extends readonly { value: string }[]>(options: T, value: string | null): Value<T> {
  return (options.find((o) => o.value === value) ?? options[0]!).value as Value<T>;
}

/** Older addresses, from before Orders and Guests joined this page, still sort the same way. */
const OLD_SORTS: Record<string, UserSort> = { name: "first", oldest: "newest", date: "ordered" };

/**
 * The sort an address asks for with its direction, as `list_sorts` remembers it (`ordered.desc`), or
 * null when it names none or one that doesn't exist.
 */
export function askedUserSort(query: URLSearchParams): string | null {
  const asked = query.get("sort") ?? "";
  if (!Object.hasOwn(OLD_SORTS, asked) && !USER_SORTS.some((s) => s.value === asked)) return null;
  const { sort, dir } = readUserFilters(query);
  return `${sort}.${dir}`;
}

/** The address with the remembered sort filled in when it names none. */
export function withSavedSort(query: URLSearchParams, saved: string | null): URLSearchParams {
  const [sort, dir] = saved?.split(".") ?? [];
  if (!sort || !dir || query.get("sort")) return query;
  const next = new URLSearchParams(query);
  next.set("sort", sort);
  next.set("dir", dir);
  return next;
}

/** Reads the Users page's filters from its address, falling back to defaults for anything unknown. */
export function readUserFilters(query: URLSearchParams): UserFilters {
  const page = Number(query.get("page"));
  const tier = Number(query.get("tier"));
  const asked = query.get("sort") ?? "";
  const sort = OLD_SORTS[asked] ?? pick(USER_SORTS, asked);
  const dir = query.get("dir");
  return {
    q: (query.get("q") ?? "").trim().slice(0, 100),
    ticket: pick(TICKET_FILTERS, query.get("ticket")),
    tier: Number.isInteger(tier) && tier > 0 ? tier : null,
    role: /^r:[a-z][a-z0-9_]{0,39}$/.test(query.get("role") ?? "") ? (query.get("role") as `r:${string}`) : pick(ROLE_FILTERS, query.get("role")),
    account: pick(ACCOUNT_FILTERS, query.get("account")),
    sort,
    dir: dir === "asc" || dir === "desc" ? dir : asked === "oldest" ? "asc" : USER_SORTS.find((s) => s.value === sort)!.dir,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export const USERS_PER_PAGE = 50;

/** The columns the download offers, each ticked to start. */
export const USER_COLUMNS = [
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "email", label: "Email" },
  { key: "address", label: "Address" },
  { key: "status", label: "Ticket status" },
  { key: "ticket", label: "Ticket (tier)" },
  { key: "price", label: "Price" },
  { key: "ordered", label: "Order date" },
  { key: "alumni", label: "Alumni" },
  { key: "roles", label: "Roles" },
  { key: "hosted", label: "Sessions hosted" },
  { key: "joined", label: "Joined" },
  { key: "signin", label: "Last sign-in" },
  { key: "deactivated", label: "Deactivated" },
  { key: "profile", label: "Profile link" },
] as const;
export type UserColumn = (typeof USER_COLUMNS)[number]["key"];
