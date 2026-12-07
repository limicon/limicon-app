import { useState } from "react";
import { Link, useRouteLoaderData } from "react-router";

import { HOST_FORM_CLOSED, HostClosed } from "~/components/host-closed";
import { UnseenCount } from "~/components/unseen-count";
import { WelcomeTour } from "~/components/welcome-tour";
import { servicesContext } from "~/context";
import { FEEDBACK_KINDS, type FeedbackKind } from "~/lib/feedback";
import { countFeedback } from "~/lib/feedback.server";
import { getWelcome } from "~/lib/welcome.server";
import type { loader as layoutLoader } from "./layout";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, canHost } = await services.membership();
  // The Host Feedback box shows once a session the member hosted has ended, and the Harvest box once
  // any session they could harvest has. Each badge counts the forms still to submit, drafts included.
  const db = services.db();
  const userId = services.viewer!.userId;
  const [feedback, welcome] = edition
    ? await Promise.all([countFeedback(db, userId, edition.id), getWelcome(db, userId, edition.id)])
    : [null, null];
  return { editionYear: edition?.year ?? null, canHost, feedback, tourStop: welcome?.step === "tour" ? welcome.tourStop : null };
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
};

const areaBox = "block h-full rounded-lg border border-[#C9DADC] bg-white p-5 dark:border-[#24363B] dark:bg-[#12201F]";

type Area = { to: string; title: string; text: string; pending?: number };

const areas: Area[] = [
  { to: "/members/updates", title: "Updates", text: "News and announcements from the Organizing Team." },
  { to: "/members/schedule", title: "Schedule", text: "Every session on the calendar, and the ones you've joined." },
  { to: "/members/host", title: "Host a session", text: "Offer a session of your own. Anyone with a ticket can host." },
  { to: "/members/community", title: "Community", text: "Talk with other members, and find people who share your interests." },
];

/** Always the last box, so it's in the same place whichever feedback boxes show. */
const incidentArea: Area = {
  to: "/members/incident",
  title: "Incident Report",
  text: "Tell the Organizing Team if someone was hurt or felt unsafe, or if something went against our Code of Conduct.",
};

export default function MembersHome({ loaderData }: Route.ComponentProps) {
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  // The tour opens by itself until it's finished or skipped. Taking it again saves nothing.
  const [tour, setTour] = useState<"welcome" | "again" | null>(loaderData.tourStop === null ? null : "welcome");
  // The Members layout counts the posts this member hasn't seen.
  const unseenUpdates = useRouteLoaderData<typeof layoutLoader>("routes/members/layout")?.unseenUpdates ?? 0;
  const feedbackAreas = (["host", "harvest"] as const)
    .filter((kind) => (loaderData.feedback?.[kind].sessions ?? 0) > 0)
    .map((kind) => ({ to: `/members/feedback/${kind}`, title: FEEDBACK_KINDS[kind].title, text: feedbackText[kind], pending: loaderData.feedback![kind].pending }));
  return (
    <>
      <h1 className="text-3xl font-semibold">Welcome to {name}</h1>
      <p className="mt-3">
        Everything for members is here.{" "}
        <button type="button" onClick={() => setTour("again")} className="underline">Take the tour</button>
      </p>
      {tour && (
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
        {[...areas, ...feedbackAreas, incidentArea].map((area) => (
          <li key={area.to}>
            {area.to === "/members/host" && !loaderData.canHost ? (
              <HostClosed className={`${areaBox} border-dashed`}>
                <span className="block text-lg font-semibold">{area.title}</span>
                <span className="mt-1 block">{area.text}</span>
                <span className="mt-2 block text-sm font-semibold" aria-hidden="true">{HOST_FORM_CLOSED}</span>
              </HostClosed>
            ) : (
              <Link
                to={area.to}
                className={`${areaBox} hover:border-[#15383F] dark:hover:border-[#8CC7D3]`}
              >
                <span className="block text-lg font-semibold">
                  {area.title}
                  {area.to === "/members/updates" && <UnseenCount count={unseenUpdates} />}
                  {area.pending !== undefined && <UnseenCount count={area.pending} noun={["Form", "Forms"]} />}
                </span>
                <span className="mt-1 block">{area.text}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
