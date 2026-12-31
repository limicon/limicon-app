import { servicesContext } from "~/context";
import { toCsv } from "~/lib/admin-forms";
import { EXPERIENCE_LABELS } from "~/lib/experience";
import { FEEDBACK_KINDS } from "~/lib/feedback";
import { getConversation, getNotificationReach, getTakingPart, getUpdatesReach } from "~/lib/insight-community.server";
import { getDemand } from "~/lib/insight-demand.server";
import { DEVICES, getFeatures, getViews } from "~/lib/insight-features.server";
import { getFormUse, getOwnForms } from "~/lib/insight-forms.server";
import { getFunnel, type FunnelKey } from "~/lib/insight-funnels.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { getReturning } from "~/lib/insight-returning.server";
import { getSources, SOURCES } from "~/lib/insight-sources.server";
import { ACTS, funnelRows, GROUP_MIN, OUTCOMES, percent, perSession, shownGroup, SOONNESS, type DemandRow } from "~/lib/insights";
import { getSummary, MEASURES } from "~/lib/insight-summary.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/insights-csv";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("insights")];

const ACT_NAMES = { read: "Opened Community", reacted: "Reacted", commented: "Commented or replied", posted: "Posted" };
const OUTCOME_NAMES = { sent: "Sent", draft: "Saved as a draft", opened: "Opened, not sent", unopened: "Not opened", unknown: "Not sent, can't tell more" };
const SOON_NAMES = { day: "Sent within a day", three_days: "Sent 1 to 3 days after", week: "Sent 3 to 7 days after", later: "Sent more than a week after" };
const DEVICE_NAMES = { phone: "On phones", desktop: "On computers" };

const SOURCE_NAMES = { search: "Search engine", social: "Social media", email: "Email in a browser", other: "Somewhere else, or not known" };
const PAGES = ["summary", "features", "registration", "returning", "sources", "sessions", "demand", "community", "forms"] as const;

/** An Insights page as a spreadsheet, under its own filters and the same small-group rules. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const asked = new URL(request.url).searchParams.get("page");
  const page = PAGES.find((name) => name === asked) ?? "features";
  let header: string[];
  let rows: unknown[][];
  if (page === "summary") {
    const { measures } = await getSummary(db, edition.id, filters, recording);
    header = ["Week of", "Active members", "New ticket holders", "Sessions published", "RSVPs", "Session Participant Feedback"];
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
      ...updates.map((u) => row("Opened Announcements within 7 days", u.title, u.opened, recording.over ? null : part.counted)),
      ...notifications.map((n) => row("Notifications seen", n.place === "updates" ? "Announcements" : "Community", n.seen, n.sent)),
      ...part.weekly.read.flatMap(({ weekOf }, i) => ACTS.map((act) => row(`Week of ${weekOf}`, ACT_NAMES[act], part.weekly[act][i]!.count))),
    ];
  } else if (page === "demand") {
    const demand = await getDemand(db, edition.id, filters);
    header = ["Group", "Which", "Sessions", "RSVPs", "RSVPs per session", "Came", "RSVPs to sessions that show who came", "Came (%)"];
    const row = (group: string, r: DemandRow) => [group, r.label, r.sessions, r.rsvps, perSession(r) ?? "", r.came, r.expected, percent(r.came, r.expected) ?? ""];
    rows = [
      row("All", demand.all), ...demand.byType.map((r) => row("Type", r)), ...demand.byWeekday.map((r) => row("Day (Toronto)", r)), ...demand.byTime.map((r) => row("Start time (Toronto)", r)),
    ];
  } else if (page === "returning") {
    const r = await getReturning(db, edition.id, filters, recording);
    const row = (what: string, count: number, of: number) => [what, count, of, percent(count, of) ?? ""];
    header = ["What", "People", "Out of", "Share (%)"];
    const timed = r ? r.soon.day + r.soon.week + r.soon.later : 0;
    rows = !r ? [["Not recorded", "", "", ""]] : [
      row("Opened the Members area", r.came, r.holders), row("Not yet, ticket under a week old", r.waiting, r.holders), row("Never, ticket over a week old", r.never, r.holders), row("Can't tell", r.unknown, r.holders),
      row("First came in within a day", r.soon.day, timed), row("First came in after 1 to 7 days", r.soon.week, timed), row("First came in after more than a week", r.soon.later, timed),
      ...r.weeks.map((week, i) => row(`Came in ${i + 1} ${i === 0 ? "week" : "weeks"} after their first`, week.back, week.reached)),
    ];
  } else if (page === "sources") {
    const s = await getSources(db, edition.id, filters, recording);
    const arrivals = s.arrivals;
    const arrived = arrivals ? SOURCES.reduce((sum, from) => sum + arrivals[from], 0) : 0;
    const bought = s.holders - s.comped;
    const row = (part: string, which: string, count: number, of: number) => [part, which, count, of, percent(count, of) ?? ""];
    const heard = (label: string, people: number) =>
      shownGroup(people) === null ? ["Say they heard from", label, `Fewer than ${GROUP_MIN}`, s.heard.answered, ""] : row("Say they heard from", label, people, s.heard.answered);
    header = ["Part", "Which", "Count", "Out of", "Share (%)"];
    rows = [
      ...SOURCES.map((from) => (arrivals ? row("Arrived from (times, not people)", SOURCE_NAMES[from], arrivals[from], arrived) : ["Arrived from (times, not people)", SOURCE_NAMES[from], "Not recorded", "", ""])),
      ...s.heard.groups.map((g) => heard(g.label, g.people)), heard("Something else", s.heard.other),
      ...s.tiers.map((t) => row("Bought", t.name, t.people, bought)), row("Given a ticket", "", s.comped, s.holders),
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
