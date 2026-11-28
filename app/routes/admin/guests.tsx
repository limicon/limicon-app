import { redirect } from "react-router";

import type { Route } from "./+types/guests";

/** Guests are the Users page's active members now: old links open it filtered to them. */
export function loader({ request }: Route.LoaderArgs) {
  const old = new URL(request.url).searchParams;
  const next = new URLSearchParams({ ticket: "holder", sort: old.get("sort") === "last" ? "last" : "first" });
  const q = old.get("q");
  if (q) next.set("q", q);
  throw redirect(`/admin/users?${next}`);
}
