import { Link, redirect, type ShouldRevalidateFunctionArgs } from "react-router";

import { PageEditor } from "~/components/page-editor";
import { servicesContext } from "~/context";
import { getEventDetails } from "~/lib/event.server";
import { savePageAction } from "~/lib/page-route.server";
import { newSection, pagePath, type PageMeta } from "~/lib/site-pages";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/website-page";

/** Needs the `website` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("website")];

/** The editor shows the page as the public site lays it out, edge to edge (admin layout). */
export const handle = { fullWidth: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.meta.title || "New page"} · Website · Admin · Limicon` }];
}

/** Autosaving a draft changes nothing the page loads, so it doesn't load the page again. */
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return formData?.get("intent") === "save-draft" ? false : defaultShouldRevalidate;
}

/**
 * `new` starts a blank page with one text section. A page that exists is edited on the site
 * itself, where it looks exactly as visitors see it.
 */
export async function loader({ context, params }: Route.LoaderArgs) {
  if (params.slug !== "new") throw redirect(`${pagePath(params.slug)}?edit=1`);
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const event = edition ? await getEventDetails(services.db(), edition.id) : null;
  const meta: PageMeta = { title: "", slug: "", menuLabel: "", inMenu: true, published: false };
  return { isNew: true, meta, sections: [newSection("text", "intro")], draft: null, updatedAt: "new", event };
}

/** Once saved, the new page goes on being edited on the site. */
export async function action({ context, request, params }: Route.ActionArgs) {
  return savePageAction(request, context.get(servicesContext), params.slug === "new" ? null : params.slug, (slug) => `${pagePath(slug)}?edit=1`);
}

export default function AdminWebsitePage({ loaderData, actionData }: Route.ComponentProps) {
  const { isNew, meta, sections, draft, event } = loaderData;
  return (
    <div className="-mx-4 -my-8 md:-mx-10 md:-my-10">
      <p className="px-4 pt-4 md:px-10">
        <Link to="/admin/website" className="underline">Back to Website</Link>
        {!isNew && (
          <>
            {" · "}
            <a href={pagePath(meta.slug)} className="underline">View the page</a>
          </>
        )}
      </p>
      <div className="site-preview mt-2 bg-white text-gray-900 dark:bg-gray-950 dark:text-gray-100">
        <PageEditor
          key={loaderData.updatedAt}
          meta={meta}
          sections={sections}
          draft={draft}
          isHome={meta.slug === "home"}
          isNew={isNew}
          event={event}
          errors={actionData && "errors" in actionData ? actionData.errors : undefined}
          cancelHref="/admin/website"
        />
      </div>
    </div>
  );
}
