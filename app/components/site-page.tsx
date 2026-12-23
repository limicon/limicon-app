import { Link } from "react-router";

import { PageEditor } from "~/components/page-editor";
import { SiteSections, titleOnPaper } from "~/components/site-sections";
import type { EventDetails } from "~/lib/event.server";
import { pageLook, pagePath, type PageErrors } from "~/lib/site-pages";
import type { PageDraft, SitePage as Page } from "~/lib/site-pages.server";

/**
 * A public page as visitors see it, or, for an admin with `?edit=1`, as the page editor. Admins
 * also get an "Edit this page" button and a note on drafts.
 */
export function SitePage({
  page,
  draft,
  event,
  isAdmin,
  editing,
  saved,
  signedIn,
  errors,
}: {
  page: Page;
  draft?: PageDraft | null;
  event: EventDetails | null;
  isAdmin: boolean;
  editing: boolean;
  saved: boolean;
  signedIn: boolean;
  errors?: PageErrors;
}) {
  const path = pagePath(page.slug);
  if (editing) {
    return (
      <PageEditor
        key={page.updatedAt.toString()}
        meta={page}
        sections={page.sections}
        draft={draft}
        isHome={page.slug === "home"}
        event={event}
        errors={errors}
        cancelHref={path}
      />
    );
  }
  const night = pageLook(page.sections) === "night";
  return (
    <>
      {isAdmin && (saved || !page.published) && (
        <div role="status" className="border-b border-[#C9A227] bg-[#FFF8E1] px-4 py-2 text-sm text-[#3A3214]">
          <div className="mx-auto max-w-5xl">
            {saved ? "Saved. This is what visitors see now." : "Draft: only admins can see this page. Publish it in its page settings."}
          </div>
        </div>
      )}
      <main>
        {/* Every page has one main heading for screen readers. The dock draws LIMICON as a picture, and
            other pages may show no title, so theirs is there to be read out, not seen. */}
        {!night && !page.sections.some((section) => section.type === "event") && (
          <h1 className="sr-only">{page.slug === "home" ? (event?.name ?? "Limicon") : page.title}</h1>
        )}
        {/* A page on the night writes its title on its first paper scroll, or else over the photo. */}
        {night && !titleOnPaper(page.sections) && (
          <div className="lc-night lc-night-pad">
            <h1 className="lc-pub-title">{page.title}</h1>
          </div>
        )}
        {page.sections.length ? (
          <SiteSections sections={page.sections} event={event} signedIn={signedIn} title={night ? page.title : undefined} />
        ) : (
          <p className="mx-auto max-w-5xl px-4 py-16 opacity-80">{isAdmin ? "This page has no sections yet." : ""}</p>
        )}
      </main>
      {isAdmin && (
        <Link
          to={`${path}?edit=1`}
          aria-label="Edit this page"
          title="Edit this page"
          className="lc-edit-page fixed right-4 bottom-4 z-30 rounded-lg bg-warm-2a1e14 px-5 py-3 font-semibold max-md:right-2 max-md:grid max-md:size-11 max-md:place-items-center max-md:p-0 max-md:text-xl text-warm-f3e6d7 shadow-lg hover:bg-warm-3d2c1e"
        >
          <span aria-hidden="true">✎<span className="max-md:hidden"> Edit this page</span></span>
        </Link>
      )}
    </>
  );
}
