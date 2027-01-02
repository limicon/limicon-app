import { data, Link, redirect } from "react-router";

import { AddPolicyDialog, type AddPolicyErrors } from "~/components/add-policy-dialog";
import { card, formatWhen, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { readRichText } from "~/lib/rich-text";
import { MEMBERS_ONLY_POLICIES, POLICY_TITLE_MAX, policyPath } from "~/lib/site-documents";
import { addSiteDocument, listSiteDocuments } from "~/lib/site-documents.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/policies";

/** Needs the `website` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("website")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Policies · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const documents = await listSiteDocuments(context.get(servicesContext).db());
  return {
    documents: documents.map(({ slug, title, body, updatedAt, updatedBy }) => ({ slug, title, edited: body !== null, updatedAt, updatedBy })),
    saved: new URL(request.url).searchParams.get("saved"),
  };
}

/** Adds a policy from the Add New Policy window. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const title = String(form.get("title") ?? "").trim();
  const body = readRichText(form.get("body"));
  const errors: AddPolicyErrors = {};
  if (!title) errors.title = "Give the policy a title.";
  else if ([...title].length > POLICY_TITLE_MAX) errors.title = `Keep the title to ${POLICY_TITLE_MAX} characters.`;
  if (!body) errors.body = "Write the policy's text.";
  if (!body || errors.title) return data({ errors }, { status: 400 });
  const slug = await addSiteDocument(services.db(), title, body, services.viewer!.userId);
  throw redirect(`/admin/policies?saved=${slug}`);
}

/** Every policy, each with View, Edit and Share like the Forms page, and a window for adding more. */
export default function AdminPolicies({ loaderData }: Route.ComponentProps) {
  const { documents, saved } = loaderData;
  const savedTitle = documents.find((d) => d.slug === saved)?.title;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title="Policies">
            <p>
              The policies on the public site, and the Host Guidelines members accept before hosting a session.
              Registrants agree to the Privacy Policy and the Code of Conduct, so a change to either applies to everyone
              who registers after it. Edit any of them here like a document: no code needed.
            </p>
          </PageHeading>
        </div>
        {/* A new key after each save gives the next policy an empty window. */}
        <div className="mb-6">
          <AddPolicyDialog key={documents.length} />
        </div>
      </div>
      {savedTitle && <Notice>{savedTitle} saved. Its page shows it now.</Notice>}
      <ul className="grid gap-3">
        {documents.map((d) => (
          <li key={d.slug} className={`${card} flex flex-wrap items-center gap-4`}>
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-semibold break-words">
                <a href={policyPath(d.slug)} className="hover:underline">{d.title}</a>
              </h2>
              <p className="text-sm opacity-80">
                {d.edited
                  ? `Last edited ${formatWhen(d.updatedAt)}${d.updatedBy ? ` by ${d.updatedBy}` : ""}`
                  : "Not edited here yet: the page shows the original text."}
                {MEMBERS_ONLY_POLICIES.includes(d.slug) && " Only members can open it."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a href={policyPath(d.slug)} className={`${secondaryButton} py-2`}>View</a>
              <Link to={`/admin/policies/${d.slug}`} className={primaryButton}>Edit</Link>
              <ShareFormButton title={d.title} path={policyPath(d.slug)} kind={MEMBERS_ONLY_POLICIES.includes(d.slug) ? "members" : "policy"} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
