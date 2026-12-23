import { redirect } from "react-router";

import type { Route } from "./+types/limicon-view-index";

/** An event opens on its Overview. */
export function loader({ params }: Route.LoaderArgs) {
  throw redirect(`/admin/limicon/${params.year}/overview`);
}
