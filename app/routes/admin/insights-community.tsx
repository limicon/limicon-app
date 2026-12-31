import { card, formatWhen } from "~/components/admin-ui";
import { Bar, CountedNote, InsightFilterBar, WhatCounts } from "~/components/insights-ui";
import { missingNote, WeeklyChart } from "~/components/weekly-chart";
import { servicesContext } from "~/context";
import { getConversation, getNotificationReach, getTakingPart, getUpdatesReach, type Conversation, type TakingPart, type UpdateReach } from "~/lib/insight-community.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { ACTS, type Act, countOf, RATE_MIN, roughTime, shareOf, TEAM_ZONE } from "~/lib/insights";
import type { Route } from "./+types/insights-community";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Community · Insights · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const [part, conversation, updates, notifications] = await Promise.all([
    getTakingPart(db, edition.id, filters, recording),
    getConversation(db, edition.id, filters),
    getUpdatesReach(db, edition.id, filters, recording),
    getNotificationReach(db, edition.id, filters),
  ]);
  return { year: edition.year, filters, recording, part, conversation, updates, notifications, countedAt: new Date() };
}

const LABELS: Record<Act, { label: string; chart: string; counts: string }> = {
  read: { label: "Opened Community", chart: "Opened Community", counts: "Ticket holders who opened Community Discussions, out of those whose visits are counted. Reading a post on the Members home isn't counted." },
  reacted: { label: "Reacted", chart: "Reacted", counts: "Put a reaction on a post or comment, and haven't taken it off." },
  commented: { label: "Commented or replied", chart: "Commented or replied", counts: "Wrote a comment or a reply that's still there." },
  posted: { label: "Posted", chart: "Posted", counts: "Wrote a post that's still there." },
};

const PLACES = { community: "Community Discussions", updates: "Announcements" };

/** Whether Community is a conversation, and whether Announcements and notifications reach people (docs/feature-analytics.md → Community). */
export default function InsightsCommunity({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, part, conversation, updates, notifications, countedAt } = loaderData;
  return (
    <>
      <p className="mb-4 max-w-[68ch]">
        Whether Limicon {year}'s Community Discussions is a conversation, and whether Announcements and notifications reach people. Nobody is named, and private chats are never counted.
      </p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="community" />
      <CountedNote recording={recording} countedAt={countedAt} />

      <PartCard part={part} />
      <ConversationCard conversation={conversation} />
      <UpdatesCard updates={updates} counted={recording.over ? null : part.counted} />

      <section aria-labelledby="notifications-heading" className={`${card} mb-8`}>
        <h2 id="notifications-heading" className="text-xl font-semibold">Notifications</h2>
        <ul className="mt-3 space-y-2">
          {notifications.map((n) => (
            <li key={n.place}>
              <span className="font-semibold">{PLACES[n.place]}:</span>{" "}
              {n.sent === 0 ? "none sent." : `${n.seen} of ${n.sent} seen${shareOf(n.seen, n.sent)}${n.hoursToSee === null ? "" : `, half of those within ${roughTime(n.hoursToSee)}`}.`}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm opacity-80">
          Mentions, @everyone, comments and replies. Opening the bell marks everything in it as seen, so this says the notification was on screen, not that anyone went to the post.
        </p>
      </section>

      <section aria-labelledby="weeks-heading">
        <h2 id="weeks-heading" className="text-xl font-semibold">Week by week</h2>
        <p className="mt-1 max-w-[68ch] text-sm">
          People who did each, {recording.over ? "in the 12 weeks up to the end of Limicon" : "in the last 12 weeks, whichever dates are chosen above"}. Someone who posted three times in a week counts once in it. Each chart has its own scale.
        </p>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {ACTS.map((act) => (
            <WeeklyChart key={act} title={LABELS[act].chart} unit="People" weeks={part.weekly[act]} last={recording.over ? undefined : "This week"} note={missingNote(part.weekly[act])} />
          ))}
        </div>
      </section>
    </>
  );
}

function PartCard({ part }: { part: TakingPart }) {
  const most = Math.max(1, ...ACTS.map((act) => part.people[act] ?? 0));
  return (
    <section aria-labelledby="part-heading" className={`${card} mb-6`}>
      <h2 id="part-heading" className="text-xl font-semibold">Who takes part</h2>
      <p className="mt-1 text-sm opacity-80">Out of {part.members} ticket {part.members === 1 ? "holder" : "holders"}. Someone who did two of these counts in both.</p>
      {part.readOnly !== null && part.people.read !== null && (
        <p className="mt-3 font-semibold">
          {part.people.read === 0 ? "Nobody has opened Community yet." : `${countOf(part.readOnly, part.people.read)} who opened Community only read it.`}
        </p>
      )}
      <dl className="mt-4 space-y-3">
        {ACTS.map((act) => {
          const people = part.people[act];
          return (
            <div key={act} className={`grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[12rem_1fr_7rem] ${people === null ? "opacity-75" : ""}`}>
              <dt className="font-medium">{LABELS[act].label}</dt>
              <dd className="contents">
                <span className="order-3 col-span-2 sm:order-none sm:col-span-1">{people === null ? <span className="text-sm italic">Not recorded yet</span> : <Bar share={people / most} />}</span>
                <span className="text-right font-semibold tabular-nums">{people === null ? "—" : `${people}${shareOf(people, act === "read" ? part.counted : part.members)}`}</span>
              </dd>
            </div>
          );
        })}
      </dl>
      <WhatCounts rows={ACTS.map((act) => LABELS[act])}>
        <p>Only read it: opened Community, and hasn't reacted, commented or posted on the dates chosen.</p>
      </WhatCounts>
    </section>
  );
}

function ConversationCard({ conversation: c }: { conversation: Conversation }) {
  const figures = [
    { label: "Posts", value: c.posts }, { label: "Comments", value: c.comments }, { label: "Replies to comments", value: c.replies }, { label: "Reactions", value: c.reactions },
  ];
  return (
    <section aria-labelledby="conversation-heading" className={`${card} mb-6`}>
      <h2 id="conversation-heading" className="text-xl font-semibold">Is it a conversation?</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map(({ label, value }) => (
          <div key={label}><dt className="text-sm">{label}</dt><dd className="text-2xl font-semibold tabular-nums">{value}</dd></div>
        ))}
      </dl>
      <ul className="mt-4 list-disc space-y-1 pl-5">
        <li>{c.settled === 0 ? "No post is two days old yet, so it's too soon to say how many go unanswered." : `${c.unanswered} of the ${c.settled} posts at least two days old${shareOf(c.unanswered, c.settled)} have no comment from anyone else.`}</li>
        <li>{c.hoursToAnswer === null ? "No post has a comment from someone else yet." : `Half the posts that got a comment from someone else got the first within ${roughTime(c.hoursToAnswer)}.`}</li>
        <li>{c.topFive === null ? `Fewer than ${RATE_MIN} people have posted, too few to say whether a handful write most of it.` : `The five people who post most wrote ${c.topFive}% of the posts.`}</li>
      </ul>
      <p className="mt-3 text-sm opacity-80">Posts, comments and reactions that were deleted aren't in this. Comments from the team count as answers.</p>
    </section>
  );
}

function UpdatesCard({ updates, counted }: { updates: UpdateReach[]; counted: number | null }) {
  return (
    <section aria-labelledby="updates-heading" className="mb-6">
      <h2 id="updates-heading" className="text-xl font-semibold">Do Announcements reach people?</h2>
      <p className="mt-1 max-w-[68ch] text-sm">
        How many ticket holders opened the Announcements page in the 7 days after each post{counted !== null && `, of the ${counted} whose visits are counted now`}. The latest 10. Opening the page isn't proof they read that post, and reading it on the Members home isn't counted.
      </p>
      {updates.length === 0 ? <p className={`${card} mt-3`}>No announcements were posted.</p> : (
        <div role="region" aria-labelledby="updates-heading" tabIndex={0} className="mt-3 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
          <table className="w-full text-left text-sm">
            <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Update</th>
                <th scope="col" className="px-3 py-2 font-semibold">Posted</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Opened Announcements</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Reactions</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Comments</th>
              </tr>
            </thead>
            <tbody>
              {updates.map((u) => (
                <tr key={u.id} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                  <th scope="row" className="min-w-40 px-3 py-2 font-semibold wrap-anywhere">{u.title}</th>
                  <td className="px-3 py-2 whitespace-nowrap">{formatWhen(u.postedAt, { dateStyle: "medium", timeZone: TEAM_ZONE })}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{u.opened === null ? "Not recorded" : `${u.opened}${counted === null ? "" : shareOf(u.opened, counted)}${u.open ? " so far" : ""}`}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.reactions}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.comments}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
