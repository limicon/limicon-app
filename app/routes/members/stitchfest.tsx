import { useEffect, useRef } from "react";
import { Link } from "react-router";

import { card, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichText } from "~/components/rich-text";
import { StitchPhoto } from "~/components/stitch-ui";
import { servicesContext } from "~/context";
import { relabel } from "~/lib/form-wording";
import { getMemberForm } from "~/lib/form-wording.server";
import { fullTime, fullTimeRange } from "~/lib/format-time";
import { LOOKING_FOR_OPTIONS, lookingForText, STITCHFEST_APPLY_PATH, STITCHFEST_EVENT_PATH } from "~/lib/stitchfest";
import { getStitchfestEvent, listOwnWaiting, listStitches, type Stitch } from "~/lib/stitchfest.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/stitchfest";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Stitchfest · Members · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const [{ edition }, privileges, { zone }, form] = await Promise.all([
    services.membership(),
    services.privileges(),
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getMemberForm(db, "stitchfest"),
  ]);
  const [event, stitches, waiting] = edition
    ? await Promise.all([getStitchfestEvent(db, edition.id), listStitches(db, edition.id), listOwnWaiting(db, edition.id, userId)])
    : [null, [], []];
  const options = relabel(LOOKING_FOR_OPTIONS, form.wording, "lookingFor");
  return {
    when: event?.startsAt ? (event.endsAt ? fullTimeRange(event.startsAt, event.endsAt, zone) : fullTime(event.startsAt, zone)) : null,
    description: event?.description ?? null,
    stitches: stitches.map((stitch) => ({ ...stitch, lookingFor: lookingForText(stitch.lookingFor, stitch.lookingForOther, options) })),
    waiting,
    open: edition !== null && form.shown,
    canEdit: edition !== null && privileges.has("settings"),
    sent: new URL(request.url).searchParams.has("sent"),
  };
}

/** Stitchfest: the event, the way to apply, and every application admins approved. */
export default function Stitchfest({ loaderData }: Route.ComponentProps) {
  const { when, description, stitches, waiting, open, canEdit, sent } = loaderData;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Stitchfest</h1>
        {canEdit && <Link to={STITCHFEST_EVENT_PATH} className={secondaryButton}>Edit</Link>}
      </div>
      {sent && <Sent />}
      <section aria-label="The event" className={`${card} mt-6 grid gap-4`}>
        <p className="text-lg font-semibold">{when ?? "The date and time are still to come."}</p>
        {description && <RichText doc={description} />}
      </section>
      {open && (
        <p className="mt-6">
          <Link to={STITCHFEST_APPLY_PATH} className={`${primaryButton} inline-block`}>Submit my application</Link>
        </p>
      )}
      {waiting.length > 0 && (
        <p className="mt-4">
          Waiting for the Organizing Team's approval: {waiting.map((w) => `“${w.title}”`).join(", ")}
        </p>
      )}
      <section aria-labelledby="stitches-heading" className="mt-8">
        <h2 id="stitches-heading" className="text-xl font-semibold">
          Presenting at this year's Stitchfest<span className="ml-2 text-base font-normal opacity-75">{stitches.length}</span>
        </h2>
        {stitches.length === 0 ? (
          <p className="mt-4">Nobody is presenting yet.</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {stitches.map((stitch) => <StitchCard key={stitch.id} stitch={stitch} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function StitchCard({ stitch }: { stitch: Omit<Stitch, "lookingFor"> & { lookingFor: string } }) {
  return (
    <li className={`${card} flex flex-col gap-4 sm:flex-row`}>
      <StitchPhoto stitch={stitch} />
      <div className="min-w-0 flex-1">
        <h3 className="text-lg font-semibold wrap-anywhere">{stitch.title}</h3>
        <p>
          <Link to={`/members/people/${stitch.profileId}`} className="underline-offset-2 wrap-anywhere hover:underline">{stitch.name}</Link>
        </p>
        <p className="mt-2 whitespace-pre-line wrap-anywhere">{stitch.description}</p>
        <p className="mt-2 wrap-anywhere"><span className="font-medium">Looking for:</span> {stitch.lookingFor}</p>
        {stitch.projectLink && (
          <p className="mt-2">
            <a href={stitch.projectLink} target="_blank" rel="noopener noreferrer" className="font-medium underline">
              View the project<span className="sr-only">: {stitch.title} (opens in a new tab)</span>
            </a>
          </p>
        )}
      </div>
    </li>
  );
}

function Sent() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${card} mt-6 grid gap-1`}>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">Thank you. Your application was sent.</h2>
      <p>It shows on this page once the Organizing Team approves it.</p>
    </section>
  );
}
