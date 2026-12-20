import { Link } from "react-router";

import { servicesContext } from "~/context";
import { getLiminalAccess } from "~/lib/liminal.server";
import type { Route } from "./+types/about";

export function meta({}: Route.MetaArgs) {
  return [{ title: "About · Liminal Calendar" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const access = await getLiminalAccess(context.get(servicesContext));
  return { signedIn: access.signedIn };
}

/**
 * Liminal Calendar's About page, with the welcome text from Erik's earlier Liminal Calendar site
 * (LIM-5). Plain until Liminal's fonts and colors are chosen.
 */
export default function LiminalAbout({ loaderData }: Route.ComponentProps) {
  const { signedIn } = loaderData;
  const button = "font-semibold underline";
  return (
    <main className="mx-auto grid max-w-2xl gap-4 px-4 py-8">
      <h1 className="text-3xl font-semibold">Welcome to the Liminal Calendar.</h1>
      <p>Here you will find a variety of events — different people, different time zones, different styles and modalities.</p>
      <p>
        What every event on this calendar has in common, other than all being free and open for all members to attend, is a desire to
        connect people in new and exciting ways, to encourage us to relate, explore and collaborate with each other more deeply.
      </p>
      {!signedIn && (
        <p>
          <Link to="/liminal" className={button}>
            Enter as Guest →
          </Link>
        </p>
      )}
      <p>
        You are free to explore the calendar and its contents, but if you wish to participate you will need to sign up. Doing this will not
        only allow you to attend all of the events, but also to receive notifications, reminders, updates and to give your feedback. It also
        ensures that events are attended by real humans and not bots or AI pilots.
      </p>
      <p>Please feel free to be yourself and to get the most out of the rich and varied experiences available here.</p>
      {!signedIn && (
        <p>
          <Link to="/liminal/sign-in" className={button}>
            Sign Up →
          </Link>
        </p>
      )}
      <p>
        If you do encounter anything that puzzles or troubles you, there is an onboarding and feedback session scheduled every Tuesday which
        is intended, as the title suggests, for users to drop in with any questions, suggestions or problems. You can also send an email to{" "}
        <a href="mailto:support@liminalcalendar.com" className="underline">
          support@liminalcalendar.com
        </a>{" "}
        if you are unable to get there.
      </p>
      <p>Enjoy your ride.</p>
    </main>
  );
}
