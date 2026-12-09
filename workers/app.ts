import { createRequestHandler } from "react-router";

import { createDb } from "../app/lib/db.server";
import { googleCalendarConfig, runCalendarSync } from "../app/lib/google-calendar.server";
import { extendOpenSeries } from "../app/lib/sessions.server";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request) {
    return requestHandler(request);
  },

  // Every minute (wrangler.jsonc `triggers`): adds the next dates of series with no end date,
  // which does nothing while each has 12 weeks ahead, then syncs Google Calendar with any session
  // still queued, which retries syncs that failed after a form post.
  async scheduled(_controller, env) {
    const config = googleCalendarConfig(env as unknown as Record<string, unknown>);
    const sql = createDb(env.HYPERDRIVE.connectionString);
    try {
      await extendOpenSeries(sql);
      await runCalendarSync(sql, config);
    } finally {
      await sql.end();
    }
  },
} satisfies ExportedHandler<Env>;
