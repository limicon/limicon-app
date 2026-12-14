import type { ShouldRevalidateFunctionArgs } from "react-router";

import { SitePage } from "~/components/site-page";
import { servicesContext } from "~/context";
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
  return loadSitePage(context.get(servicesContext), request, "home");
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
  return <SitePage {...loaderData} errors={actionData && "errors" in actionData ? actionData.errors : undefined} />;
}
