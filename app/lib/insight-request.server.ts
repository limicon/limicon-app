/** What every Insights page and download starts from: the edition, the address's filters, and what's recorded. */
import { data } from "react-router";

import type { RequestServices } from "~/context";
import { getRecording } from "~/lib/insight-funnels.server";
import { readFilters } from "~/lib/insights";

export async function readInsightRequest(services: RequestServices, request: Request) {
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  const db = services.db();
  return { db, edition, filters: readFilters(new URL(request.url).searchParams), recording: await getRecording(db, edition.id) };
}
