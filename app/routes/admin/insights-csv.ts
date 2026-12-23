import { servicesContext } from "~/context";
import { toCsv } from "~/lib/admin-forms";
import { EXPERIENCE_LABELS } from "~/lib/experience";
import { FEEDBACK_KINDS } from "~/lib/feedback";
import { getConversation, getNotificationReach, getTakingPart, getUpdatesReach } from "~/lib/insight-community.server";
import { DEVICES, getFeatures, getViews } from "~/lib/insight-features.server";
import { getFormUse, getOwnForms } from "~/lib/insight-forms.server";
import { getFunnel, type FunnelKey } from "~/lib/insight-funnels.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { ACTS, funnelRows, GROUP_MIN, OUTCOMES, percent, SOONNESS } from "~/lib/insights";
import { getSummary, MEASURES } from "~/lib/insight-summary.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/insights-csv";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("insights")];

const ACT_NAMES = { read: "Opened Community", reacted: "Reacted", commented: "Commented or replied", posted: "Posted" };
const OUTCOME_NAMES = { sent: "Sent", draft: "Saved as a draft", opened: "Opened, not sent", unopened: "Not opened", unknown: "Not sent, can't tell more" };
const SOON_NAMES = { day: "Sent within a day", three_days: "Sent 1 to 3 days after", week: "Sent 3 to 7 days after", later: "Sent more than a week after" };
const DEVICE_NAMES = { phone: "On phones", desktop: "On computers" };

/** An Insights page as a spreadsheet, under its own filters and the same small-group rules. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const asked = new URL(request.url).searchParams.get("page");
  const page = asked === "summary" || asked === "community" || asked === "forms" || asked === "registration" || asked === "sessions" ? asked : "features";
  let header: string[];
  let rows: unknown[][];
  if (page === "summary") {
    const { measures } = await getSummary(db, edition.id, filters, recording);
    header = ["Week of", "Active members", "New ticket holders", "Sessions published", "RSVPs", "Session Harvests"];
    rows = measures.active.weekly.map(({ weekOf }, i) => [weekOf, ...MEASURES.map((key) => measures[key].weekly[i]!.count ?? "Not recorded")]);
  } else if (page === "community") {
    const [part, talk, updates, notifications] = await Promise.all([
      getTakingPart(db, edition.id, filters, recording), getConversation(db, edition.id, filters), getUpdatesReach(db, edition.id, filters, recording), getNotificationReach(db, edition.id, filters),
    ]);
    const row = (section: string, what: string, count: number | null, of: number | null = null) => [section, what, count ?? "Not recorded", of ?? "", count === null || of === null ? "" : percent(count, of) ?? ""];
    header = ["Part", "What", "Count", "Out of", "Share (%)"];
    rows = [
      ...ACTS.map((act) => row("People", ACT_NAMES[act], part.people[act], act === "read" ? part.counted : part.members)),
      row("People", "Only read it", part.readOnly, part.people.read),
      row("Conversation", "Posts", talk.posts), row("Conversation", "Comments", talk.comments), row("Conversation", "Replies to comments", talk.replies), row("Conversation", "Reactions", talk.reactions),
      row("Conversation", "Posts at least two days old with no comment from anyone else", talk.unanswered, talk.settled),
      ...updates.map((u) => row("Opened Updates within 7 days", u.title, u.opened, recording.over ? null : part.counted)),
      ...notifications.map((n) => row("Notifications seen", n.place === "updates" ? "Updates" : "Community", n.seen, n.sent)),
      ...part.weekly.read.flatMap(({ weekOf }, i) => ACTS.map((act) => row(`Week of ${weekOf}`, ACT_NAMES[act], part.weekly[act][i]!.count))),
    ];
  } else if (page === "forms") {
    const [uses, own] = await Promise.all([getFormUse(db, edition.id, filters, recording), getOwnForms(db, filters)]);
    header = ["Form", "What", "Forms", "Out of", "Share (%)"];
    rows = [
      ...uses.flatMap((use) => {
        const row = (what: string, count: number, of: number | null) => [FEEDBACK_KINDS[use.kind].title, what, count, of ?? "", of === null ? "" : percent(count, of) ?? ""];
        return [
          ...OUTCOMES.map((key) => row(OUTCOME_NAMES[key], use.outcomes[key], use.asked)), ...SOONNESS.map((key) => row(SOON_NAMES[key], use.sent[key], use.outcomes.sent)),
          row("Not sent, session ended in the last 7 days", use.recent, use.asked), row("Sent without being asked", use.unasked, null),
        ];
      }),
      ...own.flatMap((form) => [[form.title, "Answers", form.answers, "", ""], [form.title, "Answers in the last 7 days", form.lastWeek, "", ""]]),
    ];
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
