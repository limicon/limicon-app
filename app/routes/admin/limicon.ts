import { redirect } from "react-router";

/** The menu's Limicon opens its first tab. */
export function loader() {
  throw redirect("/admin/limicon/event");
}
