import { useEffect, useRef } from "react";
import { useLocation, useMatches, useRouteLoaderData } from "react-router";

import type { BrowserEventName, EventProps } from "~/lib/analytics";
import { EXPERIENCES, PHONE_QUERY, shownExperience, type Experience } from "~/lib/experience";
import { isFeedbackKind } from "~/lib/feedback";
import { arrivedFrom, routePattern, widthOf } from "~/lib/page-view";

/** This screen's width, for the events that compare phones with computers. */
export const screenWidth = () => widthOf(matchMedia(PHONE_QUERY).matches, window.innerWidth);

/**
 * Records something a member or visitor did (docs/feature-analytics.md). Sends nothing until an admin
 * turns statistics on, which the root layout marks on <html>, and never gets in the page's way.
 */
export function track<Name extends BrowserEventName>(name: Name, props: EventProps[Name], about: { route?: string; session?: string } = {}) {
  if (document.documentElement.dataset.analytics === undefined) return;
  try {
    navigator.sendBeacon("/api/events", JSON.stringify({ name, props, ...about }));
  } catch {
    // A browser that blocks it simply isn't counted.
  }
}

/**
 * Records an event each time `key` changes to something, such as a search that found nothing. With
 * `skipFirst`, what the page opened with doesn't count.
 */
export function useTrackChange<Name extends BrowserEventName>(key: string | null, name: Name, props: EventProps[Name], skipFirst = false) {
  const last = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (last.current === key) return;
    const first = last.current === undefined;
    last.current = key;
    if (key !== null && !(first && skipFirst)) track(name, props);
  }, [key]);
}

/** The last address counted, kept outside React so its development double run counts once. */
let counted: string | null = null;

/**
 * Records each page as it opens. Changes to the rest of the address, such as a search, and the
 * page's own reloads don't count. In the Members area it says which look is on screen, once the
 * member has chosen one; the first look before that isn't their choice.
 */
export function usePageViews() {
  const { pathname } = useLocation();
  const params = useMatches().at(-1)?.params ?? {};
  const members = useRouteLoaderData("routes/members/layout") as { experience: Experience | null; settingUp: boolean } | undefined;
  useEffect(() => {
    if (counted === pathname) return;
    const arriving = counted === null;
    counted = pathname;
    const width = screenWidth();
    const inMembers = /^\/members(\/|$)/.test(pathname);
    track(
      "page_viewed",
      {
        width,
        ...(members?.experience && !members.settingUp ? { view: EXPERIENCES[shownExperience(members.experience, width === "small")]! } : {}),
        // A session's host is asked for two forms, which its route alone can't tell apart.
        ...(pathname.startsWith("/members/feedback/") && isFeedbackKind(params.kind) ? { form: params.kind } : {}),
        ...(inMembers ? {} : { from: arriving ? arrivedFrom(document.referrer, location.host) : "limicon" }),
      },
      { route: routePattern(pathname, params), session: params.sessionId },
    );
  }, [pathname]);
}
