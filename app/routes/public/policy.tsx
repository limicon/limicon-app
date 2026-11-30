import { data, redirect } from "react-router";

import { RichText } from "~/components/rich-text";
import { servicesContext } from "~/context";
import { isBuiltInPolicy, policyPath } from "~/lib/site-documents";
import { getSiteDocument, lastUpdatedLabel } from "~/lib/site-documents.server";
import type { Route } from "./+types/policy";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? `${loaderData.title} · Limicon` : "Limicon" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  if (isBuiltInPolicy(params.slug)) throw redirect(policyPath(params.slug));
  const doc = await getSiteDocument(context.get(servicesContext).db(), params.slug);
  if (!doc?.body) throw data("Page not found", { status: 404 });
  return { title: doc.title, body: doc.body, updated: lastUpdatedLabel(doc.updatedAt) };
}

/** A policy admins added in the console, open to everyone. */
export default function Policy({ loaderData }: Route.ComponentProps) {
  const { title, body, updated } = loaderData;
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="mb-6 text-3xl font-semibold break-words">{title}</h1>
      <RichText doc={body} className="max-w-[68ch]" />
      <p className="mt-4 text-sm opacity-80">{updated}</p>
    </main>
  );
}
