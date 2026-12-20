import type { ShouldRevalidateFunctionArgs } from "react-router";

import { MailingListSignup } from "~/components/mailing-list-signup";
import { SitePage } from "~/components/site-page";
import { servicesContext } from "~/context";
import { limiconInSession } from "~/lib/liminal";
import { loadSitePage, savePageAction } from "~/lib/page-route.server";
import type { Route } from "./+types/home";

export function meta({ loaderData }: Route.MetaArgs) {
  const name = loaderData?.event?.name ?? "Limicon";
  return [
    { title: name },
    { name: "description", content: loaderData?.event?.teaser ?? "Limicon, an open-space convention around the spring equinox." },
  ];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [page, { status, edition }] = await Promise.all([loadSitePage(services, request, "home"), services.membership()]);
  // Between Limicons, visitors without a ticket can join the mailing list; ticket holders already
  // get the team's email. Today in UTC: close enough at either end of a month-long event.
  const signup = status !== "member" && !limiconInSession(edition, new Date().toISOString().slice(0, 10));
  return { ...page, signup };
}

/** Autosaving a draft changes nothing the page loads, so it doesn't load the page again. */
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return formData?.get("intent") === "save-draft" ? false : defaultShouldRevalidate;
}

export async function action({ context, request }: Route.ActionArgs) {
  return savePageAction(request, context.get(servicesContext), "home");
}

/** The front page, built from sections admins arrange; it starts with the event. */
export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { signup, ...page } = loaderData;
  return (
    <>
      <SitePage {...page} errors={actionData && "errors" in actionData ? actionData.errors : undefined} />
      {signup && !page.editing && <MailingListSignup />}
    </>
  );
}
