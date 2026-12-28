import { useEffect, useState } from "react";
import { useNavigate, useRouteLoaderData, useSearchParams } from "react-router";

import { DashboardEditor, Widget, WidgetColumns, type WidgetItem } from "~/components/dashboard";
import { Doorways, type Door } from "~/components/doorways";
import { ExperiencePicker, useExperience } from "~/components/experience-picker";
import { HOST_FORM_CLOSED, LIMICON_ENDED } from "~/components/host-closed";
import { Arrival } from "~/components/tunnel-scene";
import { TourAsk, WelcomeTour } from "~/components/welcome-tour";
import { servicesContext } from "~/context";
import { DEFAULT_EXPERIENCE, EXPERIENCE_LABELS } from "~/lib/experience";
import { agoText, sinceText, startsText, WIDGETS, type WidgetKey } from "~/lib/dashboard";
import { getDashboard, getWidgetOrder, startHomeVisit, type DashboardItem } from "~/lib/dashboard.server";
import { listCustomForms } from "~/lib/custom-forms.server";
import { FEEDBACK_FORM_IDS, FEEDBACK_KIND_LIST, FEEDBACK_KINDS } from "~/lib/feedback";
import { countFeedback, listFeedback } from "~/lib/feedback.server";
import { FORMS, isFormId } from "~/lib/form-wording";
import { hiddenForms } from "~/lib/form-wording.server";
import { wordingOf } from "~/lib/registration-wording";
import { getRegistrationWording } from "~/lib/registration-wording.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { getWelcome } from "~/lib/welcome.server";
import type { DoorKey } from "~/lib/immersive";
import type { loader as layoutLoader } from "./layout";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Limicon" }];
}

/** Home's widgets sit straight on the sky, not on the page sheet. */
export const handle = { bare: true };

const MENTION_TEXT: Record<string, string> = {
  mention: "mentioned you",
  everyone: "tagged @everyone",
  comment: "commented on your post",
  reply: "replied to your comment",
};

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, ended } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const now = new Date();
  const [previous, order, welcome, zone, hidden, custom, feedback] = await Promise.all([
    startHomeVisit(db, userId),
    getWidgetOrder(db, userId),
    edition ? getWelcome(db, userId, edition.id) : null,
    getViewerZone(db, userId, request.headers.get("Cookie")),
    hiddenForms(db),
    listCustomForms(db),
    edition ? countFeedback(db, userId, edition.id) : null,
  ]);
  const dashboard = await getDashboard(db, userId, edition?.id ?? null, previous, now);
  const ago = (item: DashboardItem) => agoText(new Date(item.at), now, zone.zone);

  // Help Shape Limicon: the forms only this member can finish, each opening its own form.
  const wording = await getRegistrationWording(db);
  const owed = await Promise.all(
    FEEDBACK_KIND_LIST.filter((kind) => (feedback?.[kind].pending ?? 0) > 0 && !hidden.includes(FEEDBACK_FORM_IDS[kind]))
      .map(async (kind) => (await listFeedback(db, kind, userId, edition!.id))
        .filter((row) => row.submittedAt === null)
        .map((row) => ({ kind, sessionId: row.sessionId, title: row.title, draft: row.draft, endedAt: row.endsAt }))),
  );
  const waiting = owed.flat().map((form) => ({
    id: `${form.kind}:${form.sessionId}`,
    text: `${FEEDBACK_KINDS[form.kind].title} for ${form.title}`,
    when: form.draft ? "Draft saved" : `Session ended ${agoText(new Date(form.endedAt), now, zone.zone).toLowerCase()}`,
    href: `/members/feedback/${form.kind}/${form.sessionId}`,
    /** The form's page, listing the member's open forms of its kind and then the ones they've submitted. */
    list: `/members/feedback/${form.kind}`,
  }));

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
    waiting,
    // Always here, since the tour can be taken again from any page.
    wording: wordingOf(wording, "tour"),
    widgets: {
      updates: dashboard.updates.map((item) => ({ ...item, when: ago(item) })),
      upcoming: dashboard.upcoming.map((item) => ({ ...item, when: startsText(new Date(item.at), now, zone.zone) })),
      newSessions: dashboard.newSessions.map((item) => ({ ...item, when: `${startsText(new Date(item.at), now, zone.zone)}` })),
      content: dashboard.content.map((item) => ({ ...item, when: ago(item) })),
      mentions: dashboard.mentions.map((item) => ({ ...item, text: MENTION_TEXT[item.text] ?? item.text, when: ago(item) })),
      posts: dashboard.posts.map((item) => ({ ...item, when: ago(item) })),
      joined: dashboard.joined.items.map((item) => ({ ...item, when: ago(item) })),
    },
    joinedTotal: dashboard.joined.total,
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

/** Saves the member's widgets in order, without reloading the page's data. */
function saveWidgets(order: WidgetKey[]) {
  const body = new FormData();
  for (const key of order) body.append("widget", key);
  return fetch("/members/dashboard", { method: "POST", body, keepalive: true }).catch(() => null);
}

type Raw = { id: string; text: string; who?: string; when: string; href: string; going?: boolean };

const bold = (text: string) => <b>{text}</b>;

/** Each widget's lines, worded for what it lists. */
const LINES: Record<WidgetKey, (item: Raw) => React.ReactNode> = {
  upcoming: (item) => <>{bold(item.text)}{item.who && ` ${item.who}`}{item.going && <> · <b>you’re going</b></>}</>,
  newSessions: (item) => <>{bold(item.text)}{item.who && ` ${item.who}`}</>,
  content: (item) => <>Shared from {bold(item.text)}</>,
  mentions: (item) => <>{bold(item.who ?? "A member")} {item.text}</>,
  posts: (item) => <>{bold(item.who ?? "A member")}: {item.text.length > 90 ? `${item.text.slice(0, 90)}…` : item.text}</>,
  joined: (item) => bold(item.text),
};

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
  const { widgets, wording } = loaderData;
  const items = (key: WidgetKey): WidgetItem[] => widgets[key].map((item) => ({ id: item.id, text: LINES[key](item), when: item.when, href: item.href }));

  const home = (
    <div className={editing ? "mem-home mem-home-editing" : "mem-home"}>
      <div className="mem-head">
        <h1>Welcome to <span className="mem-wordmark">{name}</span></h1>
        <button type="button" className="mem-edit-btn" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></svg>
          {editing ? "Done" : "Edit dashboard"}
        </button>
      </div>
      <p className="mem-lead">{editing ? "Drag a widget to move it. Hide takes it off your dashboard; add it back from the list on the right." : loaderData.since}</p>
      {loaderData.ended && !editing && (
        <section className="mem-w mem-w-wide mt-5">
          <h2>For year-round events, visit Liminal Calendar</h2>
          <p className="mt-2 max-w-[68ch]">
            {name} has ended. Community Discussions, Content and your chats stay open here, and sessions carry on all year at{" "}
            <a href={loaderData.liminalUrl} className="underline">Liminal Calendar</a>.
          </p>
        </section>
      )}
      {loaderData.closedTitle && (
        <p role="status" className="mem-w mem-w-wide mt-5 font-medium">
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
        <div className="mem-dash" data-tour="dashboard">
          <Widget
            wide
            title="Limicon Updates"
            icon="scroll"
            color="#c7862c"
            items={widgets.updates.map((item) => ({ id: item.id, text: bold(item.text), when: item.when, href: item.href }))}
          />
          {loaderData.waiting.length > 0 && (
            <Widget
              wide
              invite
              title="Help Shape Limicon"
              icon="feedback"
              color="#c06a3a"
              badge={`${loaderData.waiting.length} to share`}
              items={loaderData.waiting.map((item) => ({ ...item, text: bold(item.text) }))}
            />
          )}
          <WidgetColumns
            order={order}
            render={(key) => (
              <Widget
                title={WIDGETS[key].title}
                icon={WIDGETS[key].icon}
                color={WIDGETS[key].color}
                items={items(key)}
                badge={key === "upcoming" ? "Next 24 hours" : key === "joined" && loaderData.joinedTotal > 0 ? `${loaderData.joinedTotal} new` : undefined}
                empty={key === "upcoming" ? "No sessions start in the next 24 hours." : undefined}
                more={key === "joined" && loaderData.joinedTotal > widgets.joined.length
                  ? { text: `and ${loaderData.joinedTotal - widgets.joined.length} more: see who’s new`, href: "/members/people" }
                  : undefined}
              />
            )}
          />
          <Widget wide title="Network map" icon="globe" color="#3d7a8a" badge="Coming soon" items={[]} empty="How members connect: who you’ve met, the sessions you share and the people they know." />
        </div>
      )}
    </div>
  );
  if (!immersive || !shell) return home;
  // Immersive: the doorways, glowing with what's new behind each, and the dashboard beside them.
  const formsTo = loaderData.waiting[0]?.list ?? shell.forms.find((form) => form.to !== "/members/incident")?.to;
  const doors: Record<DoorKey, Door> = {
    updates: { to: "/members/updates", news: shell.unseenUpdates },
    content: { to: "/members/content", news: widgets.content.length },
    host: { to: "/members/host", news: 0, closed: shell.canHost ? undefined : shell.scheduleClosed ? LIMICON_ENDED : HOST_FORM_CLOSED },
    community: { to: "/members/community", news: widgets.posts.length },
    schedule: { to: "/members/schedule", news: widgets.newSessions.length, closed: shell.scheduleClosed ? LIMICON_ENDED : undefined },
    forms: formsTo ? { to: formsTo, news: loaderData.waiting.length } : { to: "", news: 0, closed: "No session forms are open right now." },
  };
  return (
    <>
      <Doorways doors={doors} />
      <section className="mem-imm-panel" aria-label="Your dashboard">{home}</section>
    </>
  );
}
