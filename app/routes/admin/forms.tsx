import { Link } from "react-router";

import { card, formatWhen, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { FORMS, isFormId } from "~/lib/form-wording";
import { listFormEdits } from "~/lib/form-wording.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/forms";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Forms · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const saved = new URL(request.url).searchParams.get("saved");
  return { forms: await listFormEdits(context.get(servicesContext).db()), saved: isFormId(saved) ? saved : null };
}

/** The members' forms, each with View, Edit and Share, like the Policies page. */
export default function AdminForms({ loaderData }: Route.ComponentProps) {
  const { forms, saved } = loaderData;
  return (
    <>
      <PageHeading title="Forms">
        <p>
          The forms members fill in. View one as members see it, edit it, or share a link to it. In Edit you can
          reword any question, hide optional ones, and add your own questions and sections, including sections that
          show only after a particular answer. Changes show on the form straight away, and answers people already
          gave stay as they were. The registration form is under{" "}
          <Link to="/admin/settings#tickets" className="underline">Settings</Link>.
        </p>
      </PageHeading>
      {saved && <Notice>{FORMS[saved].title} saved. Members see the changes now.</Notice>}
      <ul className="grid gap-3">
        {forms.map(({ id, edited, added, sections, hidden, updatedAt, updatedBy }) => {
          const form = FORMS[id];
          return (
            <li key={id} className={`${card} flex flex-wrap items-center gap-4`}>
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="text-lg font-semibold break-words">
                  <Link to={`/admin/forms/${id}/preview`} className="hover:underline">{form.title}</Link>
                </h2>
                <p className="text-sm">{form.summary}</p>
                <p className="mt-1 text-sm opacity-80">
                  {changeSummary({ edited, added, sections, hidden }, updatedAt, updatedBy)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/admin/forms/${id}/preview`} className={`${secondaryButton} py-2`}>View</Link>
                <Link to={`/admin/forms/${id}`} className={primaryButton}>Edit</Link>
                <ShareFormButton title={form.title} path={form.memberPath} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What admins changed on a form, such as "2 texts reworded, 3 questions added." */
function changeSummary(
  changes: { edited: number; added: number; sections: number; hidden: number },
  updatedAt: Date | string | null,
  updatedBy: string | null,
) {
  const parts = [
    changes.edited && `${count(changes.edited, "text", "texts")} reworded`,
    changes.added && `${count(changes.added, "question", "questions")} added`,
    changes.sections && `${count(changes.sections, "section", "sections")} added`,
    changes.hidden && `${count(changes.hidden, "question", "questions")} hidden`,
  ].filter(Boolean);
  if (parts.length === 0 || !updatedAt) return "Not edited here yet: the form is as it was built.";
  const list = parts.join(", ");
  return `${list[0]!.toUpperCase()}${list.slice(1)}. Last edited ${formatWhen(updatedAt)}${updatedBy ? ` by ${updatedBy}` : ""}.`;
}
