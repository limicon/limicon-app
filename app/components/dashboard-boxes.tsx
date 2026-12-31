import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { CoCreationInput, type CoCreationFormSetup } from "~/components/co-creation-input";
import { Column, Columns, ItemLink, Widget } from "~/components/dashboard";
import { HostClosed } from "~/components/host-closed";
import { RsvpButton, useRsvpAndJoin } from "~/components/rsvp-button";
import { useNow } from "~/components/use-now";
import { joinPath } from "~/lib/attendance";
import { ANNOUNCEMENTS, happeningNow, namesText, NETWORK_MAP, onNowText, WIDGETS } from "~/lib/dashboard";
import { STITCHFEST_PATH } from "~/lib/stitchfest";
import type { SoonSession } from "~/lib/dashboard.server";
import type { FeedbackKind } from "~/lib/feedback";
import type { MatchChanges } from "~/lib/member-matching";
import { canJoinNow } from "~/lib/rsvps";

/** The dashboard's boxes (app/lib/dashboard.ts), one component each. */

type Item = { id: string; text: string; who?: string; when: string; href: string };
type Counted = { items: Item[]; total: number };

const newCount = (count: number) => (count > 0 ? `${count} new` : undefined);

/** Announcements the member hasn't read. Opening one opens the Announcements page, which counts them all as read. */
export function AnnouncementsBox({ announcements: { items, total } }: { announcements: Counted }) {
  return (
    <Widget {...ANNOUNCEMENTS} badge={newCount(total)}>
      {total === 0 ? (
        <p className="mem-w-empty">No new announcements.</p>
      ) : (
        <Columns>
          {items.map((item) => (
            <Column key={item.id}>
              <ItemLink to={item.href} when={item.when}><b>{item.text}</b></ItemLink>
            </Column>
          ))}
        </Columns>
      )}
      <Link to="/members/updates" className="mem-w-more">{total > items.length ? `and ${total - items.length} more: ` : ""}See all announcements</Link>
    </Widget>
  );
}

/** New sessions, new members and, for members who are matched, changes to their top and bottom matches. */
export function SinceBox({ sessions, joined, matched, closed }: { sessions: Counted; joined: Counted; matched: boolean; closed: string | null }) {
  return (
    <Widget {...WIDGETS.since}>
      <Columns>
        <Column title="New sessions" to={closed ? undefined : "/members/schedule"} count={newCount(sessions.total)}>
          {sessions.total === 0 ? <p>{closed ?? "No new sessions."}</p> : (
            <>
              {sessions.items.map((item) => (
                <ItemLink key={item.id} to={item.href} when={item.when}><b>{item.text}</b>{item.who && ` ${item.who}`}</ItemLink>
              ))}
              <More total={sessions.total} shown={sessions.items.length} to="/members/schedule">See the schedule</More>
            </>
          )}
        </Column>
        <Column title="New members" to="/members/people" count={newCount(joined.total)}>
          {joined.total === 0 ? <p>No new members.</p> : (
            <>
              {joined.items.map((item) => <ItemLink key={item.id} to={item.href} when={item.when}><b>{item.text}</b></ItemLink>)}
              <More total={joined.total} shown={joined.items.length} to="/members/people">See who’s new</More>
            </>
          )}
        </Column>
        {matched && <MatchesColumn />}
      </Columns>
    </Widget>
  );
}

function More({ total, shown, to, children }: { total: number; shown: number; to: string; children: ReactNode }) {
  return total > shown ? <Link to={to} className="mem-w-more">and {total - shown} more: {children}</Link> : null;
}

/**
 * Checked after the page opens, since reading changed profiles can take a moment. A plain fetch, not a
 * fetcher, whose failure would put the error page in place of the whole dashboard.
 */
function MatchesColumn() {
  const [data, setData] = useState<MatchChanges | { status: "failed" } | null>(null);
  useEffect(() => {
    const leaving = new AbortController();
    fetch("/members/people/matches/changes", { headers: { Accept: "application/json" }, signal: leaving.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        setData((await response.json()) as MatchChanges);
      })
      .catch(() => {
        if (!leaving.signal.aborted) setData({ status: "failed" });
      });
    return () => leaving.abort();
  }, []);
  const changed = data?.status === "changed" ? data : null;
  const line = (which: "top" | "bottom", names: string[]) => (
    <ItemLink to="/members/people/matches">
      <b>Your {which} matches changed</b>
      {names.length > 0 && `: ${namesText(names.slice(0, 2), names.length)} ${names.length === 1 ? "is" : "are"} new`}
    </ItemLink>
  );
  return (
    <Column title="My matches" to="/members/people/matches" count={changed ? "Updated" : undefined}>
      <div aria-live="polite">
        {!data ? <p>Checking your matches…</p>
          : changed ? <>{changed.top && line("top", changed.topNew)}{changed.bottom && line("bottom", changed.bottomNew)}</>
          : data.status === "never-opened" ? <p>Open My matches to see who you’re most and least like.</p>
          : data.status === "empty-profile" ? <p>Add more to your profile to be matched.</p>
          : data.status === "failed" ? <p>We couldn’t check your matches just now.</p>
          : <p>No changes to your top or bottom matches.</p>}
      </div>
    </Column>
  );
}

/** What's under way or starts within the hour. Each card opens the session's page. */
export function NowBox({ sessions, serverNow, zone, closed }: { sessions: SoonSession[]; serverNow: Date; zone: string; closed: string | null }) {
  const now = useNow(serverNow);
  const shown = happeningNow(sessions, now);
  const started = shown.filter((session) => new Date(session.startsAt).getTime() <= now).length;
  return (
    <Widget {...WIDGETS.now} now badge={closed || shown.length === 0 ? undefined : started > 0 ? `${started} on now` : "Starting soon"}>
      {closed ? <p className="mem-w-empty">{closed}</p> : (
        <>
          {shown.length === 0 ? <p className="mem-w-empty">Nothing is on right now or starting in the next hour.</p> : (
            <Columns>
              {shown.map((session) => <SessionCard key={session.id} session={session} now={now} zone={zone} />)}
            </Columns>
          )}
          <Link to="/members/schedule" className="mem-w-more">See the whole schedule</Link>
        </>
      )}
    </Widget>
  );
}

function SessionCard({ session, now, zone }: { session: SoonSession; now: number; zone: string }) {
  // On the card, not the button: it opens the meeting's tab once the RSVP is saved, by when the button is gone.
  const rsvpAndJoin = useRsvpAndJoin(session.id);
  const joinable = session.hasMeetingLink && canJoinNow(session, now);
  return (
    <Column>
      <Link to={`/members/schedule/${session.id}`} className="mem-session-link wrap-anywhere">{session.title}</Link>
      {session.hosts.length > 0 && <p>with {session.hosts.join(", ")}</p>}
      <p>{onNowText(session, now, zone)}</p>
      <div className="mem-session-act">
        {!joinable ? (
          <RsvpButton sessionId={session.id} status={session.mine} title={session.title} />
        ) : session.mine ? (
          <a href={joinPath(session.id)} target="_blank" rel="noreferrer" className="mem-w-btn" aria-label={`Join ${session.title}`}>Join</a>
        ) : (
          <button type="button" onClick={rsvpAndJoin.join} disabled={rsvpAndJoin.busy} className="mem-w-btn" aria-label={`RSVP & Join ${session.title}`}>
            {rsvpAndJoin.busy ? "Joining…" : "RSVP & Join"}
          </button>
        )}
      </div>
    </Column>
  );
}

export function ShapeBox({ adventure, hostClosed, scheduleClosed, meetings, coCreation }: {
  /** The Choose Your Own Adventure form, while admins show it. */
  adventure: { title: string; to: string } | null;
  hostClosed: string | null;
  scheduleClosed: boolean;
  meetings: Item[];
  coCreation: CoCreationFormSetup;
}) {
  return (
    <Widget {...WIDGETS.shape} invite>
      <Columns>
        {adventure && (
          <Column title={adventure.title} to={adventure.to}>
            <p>Make your wishes for Limicon.</p>
          </Column>
        )}
        <li>
          <h3>{hostClosed ? <HostClosed className="" reason={hostClosed}>Host a session</HostClosed> : <Link to="/members/host">Host a session</Link>}</h3>
          <p>{hostClosed ?? "Share something you know, love or wonder about."}</p>
        </li>
        <Column title="Co-Creation Meetings" to={scheduleClosed ? undefined : "/members/schedule"}>
          {meetings.length === 0
            ? <p>No meetings are on the schedule yet.</p>
            : meetings.map((item) => <ItemLink key={item.id} to={item.href} when={item.when}><b>{item.text}</b></ItemLink>)}
          <p className="mt-2">Can’t make it to a meeting? Submit your suggestions and we will read them at the meeting.</p>
          <CoCreationInput {...coCreation} />
        </Column>
      </Columns>
    </Widget>
  );
}

export type HarvestForm = {
  kind: FeedbackKind;
  title: string;
  about: string;
  /** The member's forms of this kind still to finish. */
  waiting: { id: string; text: string; when: string; href: string }[];
};

/** The forms for after a session, each with the sessions the member hasn't finished it for. */
export function HarvestBox({ forms }: { forms: HarvestForm[] }) {
  const waiting = forms.reduce((sum, form) => sum + form.waiting.length, 0);
  return (
    <Widget {...WIDGETS.harvest} badge={waiting > 0 ? `${waiting} to share` : undefined} badgeSoft>
      {forms.length === 0 ? <p className="mem-w-empty">These forms aren’t open right now.</p> : (
        <Columns>
          {forms.map((form) => (
            <Column key={form.kind} title={form.title} to={`/members/feedback/${form.kind}`}>
              <p>{form.about}</p>
              {form.waiting.map((item) => <ItemLink key={item.id} to={item.href} when={item.when}><b>{item.text}</b></ItemLink>)}
            </Column>
          ))}
        </Columns>
      )}
    </Widget>
  );
}

export function StitchfestBox() {
  return (
    <Widget {...WIDGETS.stitchfest}>
      <p className="mem-w-empty">Share your work and receive support.</p>
      <Link to={STITCHFEST_PATH} className="mem-w-more">Go to Stitchfest</Link>
    </Widget>
  );
}

export function NetworkMapBox() {
  return (
    <Widget {...NETWORK_MAP} badge="Coming Soon" badgeSoft>
      <p className="mem-w-empty">How members connect: who you’ve met, the sessions you share and the people they know.</p>
    </Widget>
  );
}
