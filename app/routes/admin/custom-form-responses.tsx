import { data, Link } from "react-router";

import { card, formatWhen, PageHeading, primaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { servicesContext } from "~/context";
import { customFormAdminPath } from "~/lib/custom-forms";
import { getCustomForm, listCustomFormResponses } from "~/lib/custom-forms.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/custom-form-responses";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Responses to ${loaderData?.title ?? "a form"} · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const db = context.get(servicesContext).db();
  const form = await getCustomForm(db, params.slug);
  if (!form) throw data("Not found", { status: 404 });
  return { slug: form.slug, title: form.title, responses: await listCustomFormResponses(db, form.id) };
}

/** Everything members sent on a form made from scratch, newest first, with who sent it and when. */
export default function AdminCustomFormResponses({ loaderData }: Route.ComponentProps) {
  const { slug, title, responses } = loaderData;
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title={`Responses to ${title}`}>
            <p>
              {responses.length === 0
                ? "Nobody has sent this form yet."
                : `${responses.length} ${responses.length === 1 ? "response" : "responses"}, newest first. Each shows the questions as they were worded when it was sent.`}
            </p>
          </PageHeading>
        </div>
        <div className="mb-6">
          <Link to={customFormAdminPath(slug)} className={primaryButton}>Edit form</Link>
        </div>
      </div>
      <ul className="grid gap-3">
        {responses.map((response) => (
          <li key={response.id} className={`${card} grid gap-3`}>
            <p className="text-sm">
              <span className="font-semibold">{response.name ?? response.email ?? "A member who has left"}</span>
              {response.name && response.email && <span className="opacity-80"> · {response.email}</span>}
              <span className="opacity-80"> · {formatWhen(response.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            </p>
            {response.answers.length === 0 ? (
              <p className="text-sm opacity-80">No questions answered.</p>
            ) : (
              <dl className="grid gap-3">
                {response.answers.map((answer) => (
                  <div key={answer.id}>
                    <dt className="font-medium whitespace-pre-line">{answer.question}</dt>
                    <dd className="whitespace-pre-line"><LinkedText text={Array.isArray(answer.answer) ? answer.answer.join(", ") : answer.answer} /></dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
