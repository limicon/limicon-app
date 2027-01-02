import { useEffect, useRef, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichTextEditor } from "~/components/rich-text-editor";
import { HostGuidelines } from "~/content/host-guidelines";
import { CodeOfConduct, PrivacyPolicy } from "~/content/policies";
import { servicesContext } from "~/context";
import { readRichText, type RichDoc } from "~/lib/rich-text";
import { MEMBERS_ONLY_POLICIES, policyPath } from "~/lib/site-documents";
import { getSiteDocument, saveSiteDocument } from "~/lib/site-documents.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/policy-edit";

/** Needs the `website` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("website")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Policy"} · Admin · Limicon` }];
}

async function load(context: Route.LoaderArgs["context"], slug: string) {
  const services = context.get(servicesContext);
  const doc = await getSiteDocument(services.db(), slug);
  if (!doc) throw data("Not found", { status: 404 });
  return { services, doc, slug };
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { doc, slug } = await load(context, params.slug);
  return { slug, title: doc.title, body: doc.body };
}

export async function action({ context, params, request }: Route.ActionArgs) {
  const { services, slug } = await load(context, params.slug);
  const body = readRichText((await request.formData()).get("body"));
  if (!body) return data({ error: "The policy can't be empty." }, { status: 400 });
  await saveSiteDocument(services.db(), slug, body, services.viewer!.userId);
  throw redirect(`/admin/policies?saved=${slug}`);
}

/** The built-in text each editor starts from. The guidelines' names no year, so a saved copy never goes out of date. */
const original = { privacy: PrivacyPolicy, conduct: CodeOfConduct, "host-guidelines": () => <HostGuidelines year={null} /> } as const;

/** A policy in the rich text editor, starting from the text that ships with the app until edited. */
export default function AdminPolicyEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { slug, title, body } = loaderData;
  const busy = useNavigation().state !== "idle";
  const membersOnly = MEMBERS_ONLY_POLICIES.includes(slug);
  return (
    <>
      <p>
        <Link to="/admin/policies" className="underline">Back to Policies</Link>
      </p>
      <div className="mt-4">
        <PageHeading title={`Edit ${title}`}>
          <p>
            Change the text as you would in a document. The "Last updated" date at the foot of the page changes to today by itself when you save.{" "}
            <a href={policyPath(slug)} className="underline" target="_blank" rel="noopener">{membersOnly ? "See the members' page" : "See the public page"}</a> (opens in a new tab).
          </p>
          {slug === "host-guidelines" && <p>Members accept these before hosting their first session. Anyone who has already accepted them this year isn't asked again when you change them.</p>}
        </PageHeading>
      </div>
      {actionData?.error && <Notice tone="problem">{actionData.error}</Notice>}
      <Form method="post" className="grid gap-4">
        {body || !(slug in original) ? (
          <RichTextEditor name="body" initial={body} label={title} />
        ) : (
          <FromOriginal Original={original[slug as keyof typeof original]} title={title} />
        )}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>Save</button>
          <Link to="/admin/policies" className={secondaryButton}>Cancel</Link>
        </div>
      </Form>
    </>
  );
}

/**
 * Opens the editor on the policy's built-in text: draws it out of sight, then hands its HTML to
 * the editor, which keeps only what it supports.
 */
function FromOriginal({ Original, title }: { Original: () => React.ReactElement; title: string }) {
  const source = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => setHtml(source.current?.innerHTML ?? ""), []);
  return (
    <>
      <div ref={source} hidden aria-hidden="true">
        <Original />
      </div>
      {html === null ? <p>Loading the editor…</p> : <RichTextEditor name="body" initial={html as string | RichDoc} label={title} />}
    </>
  );
}
