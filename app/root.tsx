import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import { useEffect } from "react";

import { NewVersionBanner } from "~/components/new-version-banner";
import { checkLiveBuild, useTabIsStale, useStaleTabCheck } from "~/components/use-stale-tab";
import type { Route } from "./+types/root";
import { servicesMiddleware } from "./middleware/services.server";
import "./app.css";

export const middleware: Route.MiddlewareFunction[] = [servicesMiddleware];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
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
  return (
    <>
      <Outlet />
      <NewVersionBanner />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  // Code a deploy replaced can fail against the new server, so an error is a good moment to ask.
  useEffect(() => {
    void checkLiveBuild({ force: true });
  }, []);
  const stale = useTabIsStale();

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
      {stale && (
        <p className="mt-4">
          A new version of the app is out, and this page is still running the old one.{" "}
          <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
            Reload
          </button>{" "}
          to try again on the new version.
        </p>
      )}
      {stack && (
        <pre className="mt-4 w-full overflow-x-auto p-4">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
