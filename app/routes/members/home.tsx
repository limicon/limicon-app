import { useState } from "react";
import { Link, useNavigate, useRouteLoaderData, useSearchParams } from "react-router";

import { HOST_FORM_CLOSED, HostClosed, LIMICON_ENDED } from "~/components/host-closed";
import { Arrival } from "~/components/tunnel-scene";
import { UnseenCount } from "~/components/unseen-count";
import { WelcomeTour } from "~/components/welcome-tour";
import { servicesContext } from "~/context";
import { customFormPath } from "~/lib/custom-forms";
import { listCustomForms } from "~/lib/custom-forms.server";
import { FEEDBACK_FORM_IDS, FEEDBACK_KIND_LIST, FEEDBACK_KINDS, type FeedbackKind } from "~/lib/feedback";
import { countFeedback } from "~/lib/feedback.server";
import { FORMS, isFormId } from "~/lib/form-wording";
import { hiddenForms } from "~/lib/form-wording.server";
import { getWelcome } from "~/lib/welcome.server";
import type { loader as layoutLoader } from "./layout";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, canHost, ended, isAdmin } = await services.membership();
  // The Host Feedback and session content boxes show once a session the member hosted has ended, and the Harvest box once
  // any session they could harvest has. Each badge counts the forms still to submit, drafts included.
  // A form admins hid in Admin → Forms has no box at all.
  const db = services.db();
  const userId = services.viewer!.userId;
  const [[feedback, welcome], hidden, custom] = await Promise.all([
    edition ? Promise.all([countFeedback(db, userId, edition.id), getWelcome(db, userId, edition.id)]) : [null, null],
    hiddenForms(db),
    listCustomForms(db),
  ]);
  // A hidden form's address sends members here, to say so.
  const closed = new URL(request.url).searchParams.get("closed");
  return {
    editionYear: edition?.year ?? null,
    canHost,
    // Once Limicon has ended, members' Schedule closes and the page points them to Liminal Calendar.
    ended,
    scheduleClosed: ended && !isAdmin,
    liminalUrl: services.settings.liminalUrl,
    feedback,
    hidden,
    customForms: custom.filter((form) => form.shown).map(({ slug, title, intro }) => ({ slug, title, intro })),
    closedTitle: isFormId(closed) ? FORMS[closed].title : (custom.find((form) => form.slug === closed)?.title ?? null),
    tourStop: welcome?.step === "tour" ? welcome.tourStop : null,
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

const feedbackText: Record<FeedbackKind, string> = {
  host: "Tell the Organizing Team how the sessions you hosted went.",
  harvest: "Share what you took away from the sessions you joined.",
  content: "Share the files and recordings from the sessions you hosted.",
};

const areaBox = "block h-full rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f";

type Area = { to: string; title: string; text: string; pending?: number };

const areas: Area[] = [
  { to: "/members/updates", title: "Updates", text: "News and announcements from the Organizing Team." },
  { to: "/members/schedule", title: "Schedule", text: "Every session on the calendar, and the ones you've joined." },
  { to: "/members/host", title: "Host a session", text: "Offer a session of your own. Anyone with a ticket can host." },
  { to: "/members/community", title: "Community", text: "Talk with other members, and find people who share your interests." },
  { to: "/members/content", title: "Content", text: "Recordings, slides and notes from the sessions that have happened." },
];

/** The last box while shown, so it's in the same place whichever feedback boxes show. */
const incidentArea: Area = {
  to: "/members/incident",
  title: "Incident Report",
  text: "Tell the Organizing Team if someone was hurt or felt unsafe, or if something went against our Code of Conduct.",
};

export default function MembersHome({ loaderData }: Route.ComponentProps) {
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  // The tour opens by itself until it's finished or skipped. Taking it again saves nothing.
  const [tour, setTour] = useState<"welcome" | "again" | null>(loaderData.tourStop === null ? null : "welcome");
  // Just finished registering: up through the light first, then the tour.
  const [searchParams] = useSearchParams();
  const [arriving, setArriving] = useState(() => searchParams.has("arrived"));
  const navigate = useNavigate();
  // The Members layout counts the posts this member hasn't seen.
  const unseenUpdates = useRouteLoaderData<typeof layoutLoader>("routes/members/layout")?.unseenUpdates ?? 0;
  const { hidden } = loaderData;
  const feedbackAreas = FEEDBACK_KIND_LIST
    .filter((kind) => (loaderData.feedback?.[kind].sessions ?? 0) > 0 && !hidden.includes(FEEDBACK_FORM_IDS[kind]))
    .map((kind) => ({ to: `/members/feedback/${kind}`, title: FEEDBACK_KINDS[kind].title, text: feedbackText[kind], pending: loaderData.feedback![kind].pending }));
  const customAreas: Area[] = loaderData.customForms.map((form) => ({ to: customFormPath(form.slug), title: form.title, text: form.intro }));
  return (
    <>
      <h1 className="text-3xl font-semibold">Welcome to {name}</h1>
      <p className="mt-3">
        Everything for members is here.{" "}
        <button type="button" onClick={() => setTour("again")} className="underline">Take the tour</button>
      </p>
      {loaderData.ended && (
        <section className="mt-6 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f">
          <h2 className="text-xl font-semibold">For year-round events, visit Liminal Calendar</h2>
          <p className="mt-2 max-w-[68ch]">
            {name} has ended. Community, Content and your chats stay open here, and sessions carry on all year at{" "}
            <a href={loaderData.liminalUrl} className="underline">Liminal Calendar</a>.
          </p>
        </section>
      )}
      {loaderData.closedTitle && (
        <p role="status" className="mt-4 rounded bg-brand-e3eef0 px-4 py-3 font-medium dark:bg-brand-24363b">
          The {loaderData.closedTitle} form isn't open right now.
        </p>
      )}
      {arriving && (
        <Arrival
          onDone={() => {
            setArriving(false);
            void navigate("/members", { replace: true, preventScrollReset: true });
          }}
        />
      )}
      {tour && !arriving && (
        <WelcomeTour
          start={tour === "welcome" ? (loaderData.tourStop ?? 0) : 0}
          onStop={tour === "welcome" ? (stop) => void saveTour("tour-stop", stop) : undefined}
          onEnd={() => {
            if (tour === "welcome") void saveTour("tour-end");
            setTour(null);
          }}
        />
      )}
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {[...areas, ...feedbackAreas, ...customAreas, ...(hidden.includes("incident") ? [] : [incidentArea])].map((area) => (
          <li key={area.to}>
            {(area.to === "/members/host" && !loaderData.canHost) || (area.to === "/members/schedule" && loaderData.scheduleClosed) ? (
              <HostClosed className={`${areaBox} border-dashed`} reason={loaderData.ended ? LIMICON_ENDED : HOST_FORM_CLOSED}>
                <span className="block text-lg font-semibold">{area.title}</span>
                <span className="mt-1 block">{area.text}</span>
                <span className="mt-2 block text-sm font-semibold" aria-hidden="true">{loaderData.ended ? LIMICON_ENDED : HOST_FORM_CLOSED}</span>
              </HostClosed>
            ) : (
              <Link
                to={area.to}
                className={`${areaBox} hover:border-brand-15383f dark:hover:border-brand-8cc7d3`}
              >
                <span className="block text-lg font-semibold">
                  {area.title}
                  {area.to === "/members/updates" && <UnseenCount count={unseenUpdates} />}
                  {area.pending !== undefined && <UnseenCount count={area.pending} noun={["Form", "Forms"]} />}
                </span>
                {area.text && <span className="mt-1 line-clamp-3 whitespace-pre-line">{area.text}</span>}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
