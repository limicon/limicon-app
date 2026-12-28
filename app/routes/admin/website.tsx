import { data, Form, Link, redirect, useNavigation } from "react-router";

import { Badge, card, dangerButton, formatWhen, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { servicesContext } from "~/context";
import { listAllFaq } from "~/lib/faq.server";
import { isRegistrationOpen } from "~/lib/registration.server";
import { registrationEditor } from "~/lib/registration-wording";
import { pagePath } from "~/lib/site-pages";
import { deletePage, listPages, movePage, setPageFlags } from "~/lib/site-pages.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/website";

/** Needs the `website` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("website")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Website · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const { edition } = await services.membership();
  const pages = await listPages(db);
  const faq = await listAllFaq(db);
  const query = new URL(request.url).searchParams;
  return {
    pages: pages.map(({ slug, title, menuLabel, inMenu, published, sections, updatedAt, updatedBy }) => ({
      slug,
      title,
      menuLabel,
      inMenu,
      published,
      sectionCount: sections.length,
      updatedAt,
      updatedBy,
    })),
    faq: { published: faq.filter((entry) => entry.published).length, total: faq.length },
    registrationOpen: edition ? await isRegistrationOpen(db, edition.id) : null,
    saved: query.get("saved"),
    done: query.get("done"),
  };
}

export async function action({ context, request }: Route.ActionArgs) {
  const db = context.get(servicesContext).db();
  const form = await request.formData();
  const slug = String(form.get("slug") ?? "");
  switch (form.get("intent")) {
    case "up":
    case "down":
      await movePage(db, slug, form.get("intent") === "up" ? -1 : 1);
      throw redirect("/admin/website");
    case "publish":
    case "unpublish":
      await setPageFlags(db, slug, { published: form.get("intent") === "publish" });
      throw redirect(`/admin/website?done=${form.get("intent")}`);
    case "show":
    case "hide":
      await setPageFlags(db, slug, { inMenu: form.get("intent") === "show" });
      throw redirect("/admin/website");
    case "delete":
      await deletePage(db, slug);
      throw redirect("/admin/website?done=deleted");
  }
  throw data("Unknown action", { status: 400 });
}

const doneMessages: Record<string, string> = {
  publish: "Published: anyone can see the page now.",
  unpublish: "Unpublished: only admins can see the page now.",
  deleted: "Page deleted.",
};

/**
 * The public website's pages: open one to edit it on the site itself or here, add pages, order
 * the menu, publish or hide them.
 */
export default function AdminWebsite({ loaderData }: Route.ComponentProps) {
  const { pages, faq, registrationOpen, saved, done } = loaderData;
  const busy = useNavigation().state !== "idle";
  const others = pages.filter((p) => p.slug !== "home");
  const savedPage = pages.find((p) => p.slug === saved);

  return (
    <>
      <PageHeading title="Website">
        <p>
          The public website's pages. Edit a page on the website itself, where you see it as visitors do, or here in the
          console. Pages are built from sections: text, images, image beside text, columns and buttons. Pages in the menu
          appear in this order, before FAQ and Members.
        </p>
      </PageHeading>
      {savedPage && <Notice>“{savedPage.title}” saved.</Notice>}
      {done && doneMessages[done] && <Notice>{doneMessages[done]}</Notice>}

      <div className="mb-6 flex flex-wrap gap-3">
        <Link to="/admin/website/new" className={primaryButton}>+ Add a page</Link>
        <a href="/?edit=1" className={secondaryButton}>Edit the website, starting at the home page</a>
        <a href="/?edit=1&panel=theme" className={secondaryButton}>🎨 Change the site's colors and fonts</a>
      </div>

      <ul className="grid gap-3">
        {pages.map((p) => {
          const index = others.findIndex((o) => o.slug === p.slug);
          return (
            <li key={p.slug} className={`${card} grid gap-3`}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-lg font-semibold">
                  {p.title} <span className="text-sm font-normal opacity-70">{pagePath(p.slug)}</span>
                </h2>
                {p.slug === "home" ? <Badge tone="blue">Front page</Badge> : (
                  <>
                    <Badge tone={p.published ? "green" : "amber"}>{p.published ? "Published" : "Draft"}</Badge>
                    <Badge tone={p.inMenu ? "blue" : "gray"}>{p.inMenu ? `In menu as “${p.menuLabel || p.title}”` : "Not in menu"}</Badge>
                  </>
                )}
              </div>
              <p className="text-sm opacity-80">
                {p.sectionCount} {p.sectionCount === 1 ? "section" : "sections"} · updated {formatWhen(p.updatedAt)}
                {p.updatedBy ? ` by ${p.updatedBy}` : ""}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a href={`${pagePath(p.slug)}?edit=1`} className={primaryButton}>Edit</a>
                <a href={pagePath(p.slug)} className="px-2 text-sm underline">View</a>
                {p.slug !== "home" && (
                  <Form method="post" className="ml-auto flex flex-wrap gap-1">
                    <input type="hidden" name="slug" value={p.slug} />
                    <button type="submit" name="intent" value="up" disabled={busy || index === 0} aria-label={`Move ${p.title} up the menu`} className={`${secondaryButton} disabled:opacity-40`}>↑</button>
                    <button type="submit" name="intent" value="down" disabled={busy || index === others.length - 1} aria-label={`Move ${p.title} down the menu`} className={`${secondaryButton} disabled:opacity-40`}>↓</button>
                    <ConfirmButton message={p.inMenu ? `Take “${p.title}” out of the site menu?` : null} name="intent" value={p.inMenu ? "hide" : "show"} disabled={busy} className={secondaryButton}>
                      {p.inMenu ? "Take out of menu" : "Put in menu"}
                    </ConfirmButton>
                    <ConfirmButton message={p.published ? `Unpublish “${p.title}”? Only admins will be able to see it.` : null} name="intent" value={p.published ? "unpublish" : "publish"} disabled={busy} className={secondaryButton}>
                      {p.published ? "Unpublish" : "Publish"}
                    </ConfirmButton>
                    <DeleteButton title={p.title} busy={busy} />
                  </Form>
                )}
              </div>
            </li>
          );
        })}
        {registrationOpen !== null && (
          <li className={`${card} grid gap-3`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-semibold">
                Registration <span className="text-sm font-normal opacity-70">/tickets</span>
              </h2>
              <Badge tone={registrationOpen ? "green" : "gray"}>{registrationOpen ? "Open" : "Closed"}</Badge>
            </div>
            <p className="text-sm opacity-80">
              Every step from the email to the welcome tour, with nothing to fill in. Edit the wording beside each one.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link to={registrationEditor("website")} className={primaryButton} aria-label="Edit Registration">Edit</Link>
              <Link to="/admin/limicon/registration?from=website" className="px-2 text-sm underline" aria-label="View Registration">View</Link>
            </div>
          </li>
        )}
        <li className={`${card} grid gap-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold">
              FAQ <span className="text-sm font-normal opacity-70">/faq</span>
            </h2>
            <Badge tone="green">Published</Badge>
            <Badge tone="blue">Always in menu</Badge>
          </div>
          <p className="text-sm opacity-80">
            {faq.total} {faq.total === 1 ? "question" : "questions"} · {faq.published} published
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/admin/faq" className={primaryButton} aria-label="Edit FAQ">Edit</Link>
            <a href="/faq" className="px-2 text-sm underline" aria-label="View FAQ">View</a>
          </div>
        </li>
      </ul>
    </>
  );
}

/** Delete, after a browser confirmation, since a deleted page can't be brought back. */
function DeleteButton({ title, busy }: { title: string; busy: boolean }) {
  return (
    <ConfirmButton
      message={`Delete “${title}” for good? This can't be undone.`}
      name="intent"
      value="delete"
      disabled={busy}
      className={dangerButton}
    >
      Delete
    </ConfirmButton>
  );
}
