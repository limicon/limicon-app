import { redirect } from "react-router";

import type { Route } from "./+types/orders";

/** Orders are part of the Users page now: old links open it with the same search and filters. */
export function loader({ request }: Route.LoaderArgs) {
  const old = new URL(request.url).searchParams;
  const next = new URLSearchParams();
  const status = old.get("status");
  if (status && status !== "all") next.set("ticket", status);
  for (const key of ["q", "tier"]) {
    const value = old.get(key);
    if (value) next.set(key, value);
  }
  throw redirect(`/admin/users${next.size ? `?${next}` : ""}`);
}
