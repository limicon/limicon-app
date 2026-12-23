import { redirect } from "react-router";

/** The menu's Insights opens its first page. */
export function loader() {
  throw redirect("/admin/insights/features");
}
