import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouteLoaderData, useSearchParams } from "react-router";

import { DashboardEditor } from "~/components/dashboard";
import { AnnouncementsBox, HarvestBox, NetworkMapBox, NowBox, ShapeBox, SinceBox, StitchfestBox, type HarvestForm } from "~/components/dashboard-boxes";
import { Doorways, type Door } from "~/components/doorways";
import { ExperiencePicker, useExperience } from "~/components/experience-picker";
import { HOST_FORM_CLOSED, LIMICON_ENDED } from "~/components/host-closed";
import { useScheduleRefresh } from "~/components/schedule-refresh";
import { Arrival } from "~/components/tunnel-scene";
import { TourAsk, WelcomeTour } from "~/components/welcome-tour";
import { servicesContext } from "~/context";
import { readsProfile } from "~/lib/ai-integration";
import { ADVENTURE_SLUG, customFormPath } from "~/lib/custom-forms";
import { DEFAULT_EXPERIENCE, EXPERIENCE_LABELS } from "~/lib/experience";
import { agoText, sinceText, startsText, type WidgetKey } from "~/lib/dashboard";
import { getDashboard, getWidgetOrder, startHomeVisit, type DashboardItem } from "~/lib/dashboard.server";
import { listCustomForms } from "~/lib/custom-forms.server";
import { FEEDBACK_FORM_IDS, FEEDBACK_KIND_LIST, FEEDBACK_KINDS, type FeedbackKind } from "~/lib/feedback";
import { countFeedback, listFeedback } from "~/lib/feedback.server";
import { FORMS, isFormId } from "~/lib/form-wording";
import { getMemberForm, hiddenForms } from "~/lib/form-wording.server";
import { aiLevelOf, hasBio } from "~/lib/profiles.server";
import { wordingOf } from "~/lib/registration-wording";
import { getRegistrationWording } from "~/lib/registration-wording.server";
import { scheduleVersion } from "~/lib/schedule.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { getWelcome } from "~/lib/welcome.server";
import type { DoorKey } from "~/lib/immersive";
import type { loader as layoutLoader } from "./layout";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Limicon" }];
}

/** Home's boxes sit straight on the sky, not on the page sheet. */
export const handle = { bare: true };

/** What each form after a session is for, in the Session Harvest box. */
const HARVEST_ABOUT: Record<FeedbackKind, string> = {
  host: "How a session you hosted went.",
  harvest: "What you’re taking away from a session you joined.",
  content: "Files and recordings from a session you hosted.",
};

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, ended } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const now = new Date();
  const [previous, order, welcome, zone, hidden, custom, feedback, aiLevel, introduced, coCreation] = await Promise.all([
    startHomeVisit(db, userId),
    getWidgetOrder(db, userId),
    edition ? getWelcome(db, userId, edition.id) : null,
    getViewerZone(db, userId, request.headers.get("Cookie")),
    hiddenForms(db),
    listCustomForms(db),
    edition ? countFeedback(db, userId, edition.id) : null,
    aiLevelOf(db, userId),
    hasBio(db, userId),
    getMemberForm(db, "co-creation"),
  ]);
  const [dashboard, version] = await Promise.all([
    getDashboard(db, userId, edition?.id ?? null, previous, now),
    edition ? scheduleVersion(db, edition.id) : "",
  ]);
  const ago = (item: DashboardItem) => agoText(new Date(item.at), now, zone.zone);
  const starts = (item: DashboardItem) => startsText(new Date(item.at), now, zone.zone);

  // Session Harvest: each form with the sessions this member hasn't finished it for.
  const wording = await getRegistrationWording(db);
  const harvest: HarvestForm[] = await Promise.all(
    FEEDBACK_KIND_LIST.filter((kind) => !hidden.includes(FEEDBACK_FORM_IDS[kind])).map(async (kind) => ({
      kind,
      title: kind === "content" ? "Submit Session Content" : FEEDBACK_KINDS[kind].title,
      about: HARVEST_ABOUT[kind],
      waiting: (feedback?.[kind].pending ?? 0) === 0 ? [] : (await listFeedback(db, kind, userId, edition!.id))
        .filter((row) => row.submittedAt === null)
        .map((row) => ({
          id: row.sessionId,
          text: row.title,
          when: row.draft ? "Draft saved" : `Session ended ${agoText(new Date(row.endsAt), now, zone.zone).toLowerCase()}`,
          href: `/members/feedback/${kind}/${row.sessionId}`,
        })),
    })),
  );
  const adventure = custom.find((form) => form.slug === ADVENTURE_SLUG && form.shown);

  // A hidden form's address sends members here, to say so.
  const closed = new URL(request.url).searchParams.get("closed");
  return {
    editionYear: edition?.year ?? null,
    // Once Limicon has ended, members' Schedule closes and the page points them to Liminal Calendar.
    ended,
    liminalUrl: services.settings.liminalUrl,
    closedTitle: isFormId(closed) ? FORMS[closed].title : (custom.find((form) => form.slug === closed)?.title ?? null),
    tourStop: welcome?.step === "tour" ? welcome.tourStop : null,
    since: sinceText(dashboard.since, now, zone.zone),
    order,
    harvest,
    adventure: adventure ? { title: adventure.title, to: customFormPath(adventure.slug) } : null,
    introduced,
    coCreation: { wording: coCreation.wording, additions: coCreation.additions },
    // Always here, since the tour can be taken again from any page.
    wording: wordingOf(wording, "tour"),
    zone: zone.zone,
    now,
    version,
    announcements: { ...dashboard.announcements, items: dashboard.announcements.items.map((item) => ({ ...item, when: ago(item) })) },
    newSessions: { ...dashboard.newSessions, items: dashboard.newSessions.items.map((item) => ({ ...item, when: starts(item) })) },
    joined: { ...dashboard.joined, items: dashboard.joined.items.map((item) => ({ ...item, when: `Joined ${ago(item).replace(/^(Just|Yesterday)/, (word) => word.toLowerCase())}` })) },
    /** Whether AI may match them, so whether they have matches to change. */
    matched: readsProfile(aiLevel),
    soon: dashboard.soon,
    meetings: dashboard.meetings.map((item) => ({ ...item, when: starts(item) })),
    counts: dashboard.counts,
  };
}

/**
 * Saves the tour's place without reloading the page's data. It finishes even when the member has
 * already followed a link.
 */
function saveTour(intent: "tour-stop" | "tour-end", stop = 0) {
  const body = new FormData();
  body.set("intent", intent);
  body.set("stop", String(stop));
  return fetch("/members/tour", { method: "POST", body, keepalive: true }).catch(() => null);
}

/** Saves the member's boxes in order, without reloading the page's data. */
function saveWidgets(order: WidgetKey[]) {
  const body = new FormData();
  for (const key of order) body.append("widget", key);
  return fetch("/members/dashboard", { method: "POST", body, keepalive: true }).catch(() => null);
}

export default function MembersHome({ loaderData }: Route.ComponentProps) {
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  // The tour opens by itself until it's finished or skipped, asking first if it hasn't begun.
  // Taking it again, from the profile menu's link here with ?tour, saves nothing.
  const [tour, setTour] = useState<"ask" | "welcome" | "again" | null>(
    loaderData.tourStop === null ? null : loaderData.tourStop === 0 ? "ask" : "welcome",
  );
  // Just finished registering: up through the light first, then the tour.
  const [searchParams] = useSearchParams();
  const [arriving, setArriving] = useState(() => searchParams.has("arrived"));
  // The first time, members choose how to experience the site before the tour: right after
  // "Welcome to Limicon", or on their next visit if they left before choosing.
  const { chosen, immersive } = useExperience();
  const shell = useRouteLoaderData<typeof layoutLoader>("routes/members/layout");
  const [choosing, setChoosing] = useState(() => chosen === null && (searchParams.has("arrived") || loaderData.tourStop !== null));
  const navigate = useNavigate();
  useEffect(() => {
    if (!searchParams.has("tour")) return;
    setTour("again");
    void navigate("/members", { replace: true, preventScrollReset: true });
  }, [searchParams, navigate]);
  // The tour's end, finished or declined, goes on to who's here.
  const endWelcome = (seeWho: boolean) => {
    if (tour !== "again") void saveTour("tour-end");
    setTour(null);
    if (seeWho) void navigate("/members/people");
  };
  const [order, setOrder] = useState(loaderData.order);
  const [editing, setEditing] = useState(false);
  const change = (next: WidgetKey[]) => {
    setOrder(next);
    void saveWidgets(next);
  };
  const { wording } = loaderData;
  // New and changed sessions show without a reload.
  useScheduleRefresh(loaderData.version);
  // For everyone but admins, the schedule and hosting close when Limicon ends.
  const scheduleClosed = shell?.scheduleClosed ?? false;
  const hostClosed = shell?.canHost ? null : scheduleClosed ? LIMICON_ENDED : HOST_FORM_CLOSED;
  const boxes: Record<WidgetKey, () => ReactNode> = {
    since: () => <SinceBox sessions={loaderData.newSessions} joined={loaderData.joined} matched={loaderData.matched} closed={scheduleClosed ? LIMICON_ENDED : null} />,
    now: () => <NowBox sessions={loaderData.soon} serverNow={loaderData.now} zone={loaderData.zone} closed={scheduleClosed ? LIMICON_ENDED : null} />,
    shape: () => <ShapeBox adventure={loaderData.adventure} hostClosed={hostClosed} scheduleClosed={scheduleClosed} meetings={loaderData.meetings} coCreation={loaderData.coCreation} />,
    harvest: () => <HarvestBox forms={loaderData.harvest} />,
    stitchfest: () => <StitchfestBox />,
  };

  const home = (
    <div className={editing ? "mem-home mem-home-editing" : "mem-home"}>
      {/* On every visit until they've written a bio. */}
      {!loaderData.introduced && !editing && (
        <section aria-label="Your profile" className="mem-w mb-5">
          <p className="max-w-[68ch] font-medium">Share about yourself, connect with others, and take part in member matching.</p>
          <p className="mt-3">
            <Link to="/members/profile" className="inline-block rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white">Create your profile</Link>
          </p>
        </section>
      )}
      <div className="mem-head">
        <h1>Welcome to <span className="mem-wordmark">{name}</span></h1>
        <button type="button" className="mem-edit-btn" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></svg>
          {editing ? "Done" : "Edit dashboard"}
        </button>
      </div>
      <p className="mem-lead">{editing ? "Drag a box to move it. Hide takes it off your dashboard; add it back from the list on the right." : loaderData.since}</p>
      {loaderData.ended && !editing && (
        <section className="mem-w mt-5">
          <h2>For year-round events, visit Liminal Calendar</h2>
          <p className="mt-2 max-w-[68ch]">
            {name} has ended. Community Discussions, Content and your chats stay open here, and sessions carry on all year at{" "}
            <a href={loaderData.liminalUrl} className="underline">Liminal Calendar</a>.
          </p>
        </section>
      )}
      {loaderData.closedTitle && (
        <p role="status" className="mem-w mt-5 font-medium">
          The {loaderData.closedTitle} form isn't open right now.
        </p>
      )}
      {arriving && (
        <Arrival
          title={wording["welcome.title"]!}
          onDone={() => {
            setArriving(false);
            void navigate("/members", { replace: true, preventScrollReset: true });
          }}
        />
      )}
      {choosing && !arriving && <ExperiencePicker first wording={wording} onClose={() => setChoosing(false)} />}
      {tour === "ask" && !arriving && !choosing && (
        <TourAsk wording={wording} name={EXPERIENCE_LABELS[chosen ?? DEFAULT_EXPERIENCE].name} onYes={() => setTour("welcome")} onNo={() => endWelcome(true)} />
      )}
      {(tour === "welcome" || tour === "again") && !arriving && !choosing && (
        <WelcomeTour
          wording={wording}
          start={tour === "welcome" ? (loaderData.tourStop ?? 0) : 0}
          onStop={tour === "welcome" ? (stop) => void saveTour("tour-stop", stop) : undefined}
          onEnd={() => endWelcome(false)}
          onFinish={() => endWelcome(true)}
        />
      )}
      {editing ? (
        <DashboardEditor order={order} onChange={change} />
      ) : (
        <div className="mem-dash-room">
          <div className="mem-dash" data-tour="dashboard">
            <AnnouncementsBox announcements={loaderData.announcements} />
            {order.map((key) => <Fragment key={key}>{boxes[key]()}</Fragment>)}
            <NetworkMapBox />
          </div>
        </div>
      )}
    </div>
  );
  if (!immersive || !shell) return home;
  // Immersive: the doorways, glowing with what's new behind each, and the dashboard beside them.
  const waiting = loaderData.harvest.filter((form) => form.waiting.length > 0);
  const formsTo = waiting[0] ? `/members/feedback/${waiting[0].kind}` : shell.forms.find((form) => form.to !== "/members/incident")?.to;
  const doors: Record<DoorKey, Door> = {
    updates: { to: "/members/updates", news: shell.unseenUpdates },
    content: { to: "/members/content", news: loaderData.counts.content },
    host: { to: "/members/host", news: 0, closed: shell.canHost ? undefined : shell.scheduleClosed ? LIMICON_ENDED : HOST_FORM_CLOSED },
    community: { to: "/members/community", news: loaderData.counts.posts },
    schedule: { to: "/members/schedule", news: loaderData.newSessions.total, closed: shell.scheduleClosed ? LIMICON_ENDED : undefined },
    forms: formsTo ? { to: formsTo, news: waiting.reduce((sum, form) => sum + form.waiting.length, 0) } : { to: "", news: 0, closed: "No session forms are open right now." },
  };
  return (
    <>
      <Doorways doors={doors} />
      <section className="mem-imm-panel" aria-label="Your dashboard">{home}</section>
    </>
  );
}
