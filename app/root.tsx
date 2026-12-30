import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteLoaderData,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { useEffect } from "react";

import "~/components/install-prompt";
import { usePageViews } from "~/components/use-analytics";
import { NewVersionBanner } from "~/components/new-version-banner";
import { SkipLink } from "~/components/skip-link";
import { StaleErrorNotice } from "~/components/stale-error-notice";
import { useStaleErrorPage, useStaleTabCheck } from "~/components/use-stale-tab";
import type { Route } from "./+types/root";
import { servicesContext } from "./context";
import { analyticsOn } from "./lib/analytics.server";
import { isLiminalPath, tabIcons } from "./lib/liminal";
import { DEFAULT_THEME, themeCss } from "./lib/site-theme";
import { getTheme } from "./lib/site-theme.server";
import { servicesMiddleware } from "./middleware/services.server";
import "./fonts";
import "./app.css";

export const middleware: Route.MiddlewareFunction[] = [servicesMiddleware];

/**
 * The site's theme (app/lib/site-theme.ts), for every page, and whether pages report what's opened
 * and used (docs/feature-analytics.md). Liminal Calendar keeps its own look and isn't counted.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  if (isLiminalPath(new URL(request.url).pathname)) return { theme: DEFAULT_THEME, analytics: false };
  const db = context.get(servicesContext).db();
  const [theme, analytics] = await Promise.all([getTheme(db), analyticsOn(db)]);
  return { theme, analytics };
}

/** The theme changes only when the page editor saves one, so nothing else fetches it again. */
export function shouldRevalidate({ formData }: ShouldRevalidateFunctionArgs) {
  return formData?.get("intent") === "save-theme";
}

export function Layout({ children }: { children: React.ReactNode }) {
  // Error pages may have no loader data; they keep the starting theme.
  const root = useRouteLoaderData<typeof loader>("root");
  const theme = root?.theme ?? DEFAULT_THEME;
  const { pathname } = useLocation();
  const icons = tabIcons(pathname);
  return (
    <html lang="en" data-analytics={root?.analytics ? "" : undefined}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href={icons.ico} sizes="32x32 48x48" />
        <link rel="icon" href={icons.png} type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href={icons.apple} />
        {/* LIMICON as an app on a phone's Home Screen (docs/feature-phone-app.md). */}
        {!isLiminalPath(pathname) && <link rel="manifest" href="/limicon.webmanifest" />}
        {!isLiminalPath(pathname) && <meta name="apple-mobile-web-app-title" content="LIMICON" />}
        <Meta />
        <Links />
        <style>{themeCss(theme)}</style>
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  // Marks the page once React has taken over, so browser tests wait for buttons and pop-ups to
  // respond before clicking.
  useEffect(() => {
    document.documentElement.dataset.hydrated = "";
  }, []);
  useStaleTabCheck();
  usePageViews();
  return (
    <>
      <SkipLink />
      <Outlet />
      <NewVersionBanner />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const staleness = useStaleErrorPage();

  let message = "Something went wrong";
  let details = "An unexpected error occurred.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "Page not found" : "Error";
    details =
      error.status === 404
        ? "The page you're looking for doesn't exist."
        : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="mx-auto max-w-2xl p-4 pt-16">
      <h1 className="text-2xl font-semibold">{message}</h1>
      <p className="mt-2">{details}</p>
      <StaleErrorNotice {...staleness} />
      {stack && (
        <pre className="mt-4 w-full overflow-x-auto p-4">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
