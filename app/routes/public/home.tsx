import type { ShouldRevalidateFunctionArgs } from "react-router";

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
  const [page, { edition }] = await Promise.all([loadSitePage(services, request, "home"), services.membership()]);
  // Between Limicons, the front page points to Liminal Calendar's year-round events (LIM-19).
  // Today in UTC: close enough at either end of a month-long event.
  const betweenLimicons = !limiconInSession(edition, new Date().toISOString().slice(0, 10));
  return { ...page, liminalUrl: betweenLimicons ? services.settings.liminalUrl : null };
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
  const { liminalUrl, ...page } = loaderData;
  return <SitePage {...page} errors={actionData && "errors" in actionData ? actionData.errors : undefined} notice={liminalUrl ? <LiminalNote url={liminalUrl} /> : null} />;
}

/** Between Limicons: some events run all year, on Liminal Calendar. */
function LiminalNote({ url }: { url: string }) {
  return (
    <section aria-labelledby="liminal-note" className="border-b border-[#D8C7E8] bg-[#F1EAF8] px-4 py-6 text-[#3E2A57] dark:border-[#4A3A58] dark:bg-[#33263F] dark:text-[#E4D6F3]">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h2 id="liminal-note" className="text-lg font-semibold">Some events run year round</h2>
          <p className="mt-1">
            Limicon happens once a year, but many of its hosts keep their sessions going in between. Find them on Liminal Calendar while you wait for the next Limicon.
          </p>
        </div>
        <a href={url} className="rounded bg-[#3E2A57] px-5 py-2.5 font-semibold text-white hover:bg-[#2E1F41] dark:bg-[#E4D6F3] dark:text-[#3E2A57]">
          Go to Liminal Calendar
        </a>
      </div>
    </section>
  );
}
