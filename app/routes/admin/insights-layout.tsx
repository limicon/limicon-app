import { Outlet } from "react-router";

import { InsightTabs } from "~/components/insights-ui";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/insights-layout";

/** Everything under Insights, for roles that see insights (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("insights")];

/** Runs the middleware for every page below, data requests included. */
export function loader() {
  return null;
}

export default function InsightsLayout() {
  return (
    <>
      <InsightTabs />
      <Outlet />
    </>
  );
}
