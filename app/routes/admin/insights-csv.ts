import { servicesContext } from "~/context";
import { toCsv } from "~/lib/admin-forms";
import { EXPERIENCE_LABELS } from "~/lib/experience";
import { DEVICES, getFeatures, getViews } from "~/lib/insight-features.server";
import { getFunnel, type FunnelKey } from "~/lib/insight-funnels.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { funnelRows, GROUP_MIN, percent } from "~/lib/insights";
import { getSummary, MEASURES } from "~/lib/insight-summary.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/insights-csv";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("insights")];

const DEVICE_NAMES = { phone: "On phones", desktop: "On computers" };

/** An Insights page as a spreadsheet, under its own filters and the same small-group rules. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const asked = new URL(request.url).searchParams.get("page");
  const page = asked === "summary" || asked === "registration" || asked === "sessions" ? asked : "features";
  let header: string[];
  let rows: unknown[][];
  if (page === "summary") {
    const { measures } = await getSummary(db, edition.id, filters, recording);
    header = ["Week of", "Active members", "New ticket holders", "Sessions published", "RSVPs", "Session Harvests"];
    rows = measures.active.weekly.map(({ weekOf }, i) => [weekOf, ...MEASURES.map((key) => measures[key].weekly[i]!.count ?? "Not recorded")]);
  } else if (page === "features") {
    const [views, features] = await Promise.all([getViews(db, edition.id, filters, recording), getFeatures(db, edition.id, filters, recording)]);
    const recorded = recording.since !== null || recording.over;
    const shown = (people: number | null) => (!recorded ? "Not recorded yet" : people ?? `Fewer than ${GROUP_MIN}`);
    header = ["What", "Screen", "People who could", "People who have", "Share (%)", "Last 7 days", "Week before", "Chose it on the slider"];
    rows = [
      ...DEVICES.flatMap((device) => views[device].views.map((v) => {
        const could = views[device].people;
        return [`${EXPERIENCE_LABELS[v.view].name} view`, DEVICE_NAMES[device], recorded ? could ?? "" : "", shown(v.people), could === null || v.people === null ? "" : percent(v.people, could) ?? "", "", "", shown(v.chose)];
      })),
      ...features.map((f) => [f.label, "", f.could ?? "", f.used ?? "Not recorded", f.used === null || f.could === null ? "" : percent(f.used, f.could) ?? "", f.week?.now ?? "", f.week?.before ?? "", ""]),
    ];
  } else {
    const keys: [FunnelKey, string][] = page === "registration" ? [["registration", "Registration"]] : [["hosting", "Hosting"], ["attending", "Attending"]];
    const tables = await Promise.all(keys.map(async ([key, name]) => ({ name, ...funnelRows((await getFunnel(db, key, edition.id, filters, recording)).funnel) })));
    header = ["Funnel", ...tables[0]!.header];
    rows = tables.flatMap((t) => t.rows.map((row) => [t.name, ...row]));
  }
  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="limicon-${edition.year}-insights-${page}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
