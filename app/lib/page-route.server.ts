/**
 * What the public site's pages share: loading a page for a visitor or for an admin editing it,
 * and saving it from the page editor. Used by the front page, every other page and the console.
 */
import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { getEventDetails } from "~/lib/event.server";
import { cleanMeta, cleanStoredSections, pageLook, pagePath, parsePagePost, readPageForm } from "~/lib/site-pages";
import { discardDraft, getDraft, getPage, saveDraft, savePage } from "~/lib/site-pages.server";
import { cleanTheme } from "~/lib/site-theme";
import { saveTheme } from "~/lib/site-theme.server";

/**
 * A page for the viewer: published pages for everyone, drafts for admins only. `?edit=1` opens
 * the editor for admins. Throws not-found otherwise.
 */
export async function loadSitePage(services: RequestServices, request: Request, slug: string) {
  const db = services.db();
  const [page, membership, privileges] = await Promise.all([getPage(db, slug), services.membership(), services.privileges()]);
  const isAdmin = membership.isAdmin;
  // Admins see drafts; editing needs the `website` privilege.
  const canEdit = privileges.has("website");
  if (!page || (!page.published && !isAdmin)) throw data("Page not found", { status: 404 });
  const query = new URL(request.url).searchParams;
  const needsEvent = query.has("edit") || page.sections.some((s) => s.type === "event");
  const event = needsEvent && membership.edition ? await getEventDetails(db, membership.edition.id) : null;
  const editing = canEdit && query.get("edit") === "1";
  // The editor opens on unpublished changes, if an editor left some.
  const draft = editing ? await getDraft(db, page.id, slug === "home") : null;
  // The editor draws the page as visitors will see it, so its menu and footer go by the draft too.
  const sections = draft?.sections ?? page.sections;
  return {
    page,
    draft,
    event,
    isAdmin: canEdit,
    editing,
    saved: query.has("saved"),
    signedIn: services.viewer !== null,
    // The public layout reads it to turn its menu white over the night, and to drop its footer
    // from a page that is only the full-screen dock.
    look: pageLook(sections),
    dockOnly: sections.length > 0 && sections.every((s) => s.type === "dock"),
  };
}

/**
 * What the page editor posts, for admins with the `website` privilege only. `slug` is the page
 * being edited, or null for a new one. `intent` says what to do:
 * - `save-draft`: keeps the editor's work without publishing it (an autosave).
 * - `discard-draft`: drops it, and reopens the editor on the published page.
 * - `save-theme`: makes the theme tried out in the editor the whole site's.
 * - otherwise publishes the page and goes to `after(slug)`, or returns the problems.
 */
export async function savePageAction(
  request: Request,
  services: RequestServices,
  slug: string | null,
  after: (savedSlug: string) => string = (s) => `${pagePath(s)}?saved=1`,
) {
  if (!(await services.privileges()).has("website")) throw data("Not found", { status: 404 });
  const form = await request.formData();
  const intent = form.get("intent");
  const by = services.viewer!.userId;
  if (intent === "save-theme") {
    let posted: unknown = null;
    try {
      posted = JSON.parse(String(form.get("theme") ?? ""));
    } catch {
      // A theme that can't be read is the starting one.
    }
    await saveTheme(services.db(), cleanTheme(posted), by);
    return { themeSaved: true as const };
  }
  if (intent === "save-draft") {
    // A new page has nowhere to keep a draft until it's first saved.
    const posted = parsePagePost(form.get("page"));
    if (slug === null || !posted) return data({ draftSavedAt: null }, { status: 400 });
    const savedAt = await saveDraft(services.db(), slug, cleanMeta(posted.meta, slug === "home"), cleanStoredSections(posted.sections), by);
    return { draftSavedAt: savedAt ? savedAt.toISOString() : null };
  }
  if (intent === "discard-draft") {
    if (slug !== null) await discardDraft(services.db(), slug);
    throw redirect(slug === null ? "/admin/website" : `${new URL(request.url).pathname}?edit=1`);
  }
  const result = readPageForm(form, slug === "home");
  if (!result.ok) return data({ errors: result.errors }, { status: 400 });
  const outcome = await savePage(services.db(), slug, result.meta, result.sections, services.viewer!.userId);
  if (outcome === "taken") return data({ errors: { slug: "Another page already uses that address. Choose another." } }, { status: 409 });
  if (outcome === "gone") {
    return data({ errors: { sections: "This page was deleted or its address changed while you were editing, so nothing was saved. Copy what you need, then open the page again from Website." } }, { status: 404 });
  }
  throw redirect(after(result.meta.slug));
}
