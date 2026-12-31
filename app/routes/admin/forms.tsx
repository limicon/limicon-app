import { data, Link, redirect } from "react-router";

import { AddFormDialog } from "~/components/add-form-dialog";
import { Badge, card, formatWhen, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { checkCustomFormDetails, customFormAdminPath, customFormPath } from "~/lib/custom-forms";
import { addCustomForm, listCustomForms } from "~/lib/custom-forms.server";
import { countAdditions, CUSTOM } from "~/lib/form-builder";
import { FORMS, isFormId } from "~/lib/form-wording";
import { listFormEdits } from "~/lib/form-wording.server";
import { STITCHFEST_APPLICATIONS_PATH, STITCHFEST_EVENT_PATH } from "~/lib/stitchfest";
import { countStitchApplications } from "~/lib/stitchfest.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/forms";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Forms · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const services = context.get(servicesContext);
  const db = services.db();
  const [forms, custom, { edition }] = await Promise.all([listFormEdits(db), listCustomForms(db), services.membership()]);
  const stitches = edition ? await countStitchApplications(db, edition.id) : { total: 0, pending: 0 };
  const saved = params.get("saved");
  const savedTitle = isFormId(saved) ? FORMS[saved].title : (custom.find((form) => form.slug === saved)?.title ?? null);
  return {
    forms,
    stitches,
    custom: custom.map(({ slug, title, intro, additions, shown, updatedAt, updatedBy, responses }) => ({
      slug,
      title,
      intro,
      shown,
      ...countAdditions(CUSTOM, additions),
      updatedAt,
      updatedBy,
      responses,
    })),
    savedTitle,
    deleted: params.get("deleted"),
  };
}

/** Adds a form from the Add New Form window, and goes on to its editor to add questions. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const checked = checkCustomFormDetails(await request.formData());
  if (!checked.ok) return data({ errors: checked.errors }, { status: 400 });
  const slug = await addCustomForm(services.db(), checked.value.title, checked.value.intro, services.viewer!.userId);
  throw redirect(customFormAdminPath(slug));
}

/** The members' forms, each with View, Edit and Share, like the Policies page, and a window for adding more. */
export default function AdminForms({ loaderData }: Route.ComponentProps) {
  const { forms, stitches, custom, savedTitle, deleted } = loaderData;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title="Forms">
            <p>
              The forms members fill in. View one as members see it, edit it, or share a link to it. In Edit you can
              reword any question, hide optional ones, and add your own questions and sections, including sections that
              show only after a particular answer, and choose whether members see the form at all. Changes show on the
              form straight away, and answers people already gave stay as they were. Add New Form makes a form of your
              own questions. The registration form is under{" "}
              <Link to="/admin/limicon/tickets#registration" className="underline">Limicon</Link>.
            </p>
          </PageHeading>
        </div>
        {/* A new key after each add gives the next form an empty window. */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Link to="/admin/forms/submissions" className={`${secondaryButton} py-2`}>Submissions</Link>
          <AddFormDialog key={custom.length} />
        </div>
      </div>
      {savedTitle && <Notice>{savedTitle} saved. Members see the changes now.</Notice>}
      {deleted && <Notice>{deleted} deleted.</Notice>}
      <ul className="grid gap-3">
        {forms.map(({ id, edited, added, sections, hidden, deleted, sectionsDeleted, requiredChanged, shown, updatedAt, updatedBy }) => {
          const form = FORMS[id];
          return (
            <li key={id} className={`${card} flex flex-wrap items-center gap-4`}>
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="text-lg font-semibold break-words">
                  <Link to={`/admin/forms/${id}/preview`} className="hover:underline">{form.title}</Link>
                  {!shown && <HiddenBadge />}
                </h2>
                <p className="text-sm">{form.summary}</p>
                <p className="mt-1 text-sm opacity-80">
                  {changeSummary({ edited, added, sections, hidden, deleted, sectionsDeleted, requiredChanged }, updatedAt, updatedBy)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/admin/forms/${id}/preview`} className={`${secondaryButton} py-2`}>View</Link>
                <Link to={`/admin/forms/${id}`} className={primaryButton}>Edit</Link>
                <ShareFormButton title={form.title} path={form.memberPath} />
                {id === "stitchfest" && (
                  <>
                    <Link to={STITCHFEST_APPLICATIONS_PATH} className={`${secondaryButton} py-2`}>
                      Applications ({stitches.total})
                      {stitches.pending > 0 && <span className="ml-2 rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold text-white">{stitches.pending} to approve</span>}
                    </Link>
                    <Link to={STITCHFEST_EVENT_PATH} className={`${secondaryButton} py-2`}>Edit event</Link>
                  </>
                )}
              </div>
            </li>
          );
        })}
        {custom.map((form) => (
          <li key={form.slug} className={`${card} flex flex-wrap items-center gap-4`}>
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-semibold break-words">
                <Link to={customFormAdminPath(form.slug, "preview")} className="hover:underline">{form.title}</Link>
                {!form.shown && <HiddenBadge />}
              </h2>
              {form.intro && <p className="line-clamp-2 text-sm whitespace-pre-line">{form.intro}</p>}
              <p className="mt-1 text-sm opacity-80">
                {count(form.added, "question", "questions")}
                {form.sections > 0 && `, ${count(form.sections, "section", "sections")}`}. Last edited {formatWhen(form.updatedAt)}
                {form.updatedBy ? ` by ${form.updatedBy}` : ""}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link to={customFormAdminPath(form.slug, "preview")} className={`${secondaryButton} py-2`}>View</Link>
              <Link to={customFormAdminPath(form.slug)} className={primaryButton}>Edit</Link>
              <ShareFormButton title={form.title} path={customFormPath(form.slug)} />
              <Link to={customFormAdminPath(form.slug, "responses")} className={`${secondaryButton} py-2`}>
                Responses ({form.responses})
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Beside a form's title while members can't see it. */
function HiddenBadge() {
  return (
    <span className="ml-2 align-middle">
      <Badge tone="gray">Hidden from members</Badge>
    </span>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What admins changed on a form, such as "2 texts reworded, 3 questions added." */
function changeSummary(
  changes: { edited: number; added: number; sections: number; hidden: number; deleted?: number; sectionsDeleted?: number; requiredChanged?: number },
  updatedAt: Date | string | null,
  updatedBy: string | null,
) {
  const parts = [
    changes.edited && `${count(changes.edited, "text", "texts")} reworded`,
    changes.added && `${count(changes.added, "question", "questions")} added`,
    changes.sections && `${count(changes.sections, "section", "sections")} added`,
    changes.hidden && `${count(changes.hidden, "question", "questions")} hidden`,
    changes.deleted && `${count(changes.deleted, "question", "questions")} deleted`,
    changes.sectionsDeleted && `${count(changes.sectionsDeleted, "section", "sections")} deleted`,
    changes.requiredChanged && `${count(changes.requiredChanged, "question", "questions")} with Required field changed`,
  ].filter(Boolean);
  if (parts.length === 0 || !updatedAt) return "Not edited here yet: the form is as it was built.";
  const list = parts.join(", ");
  return `${list[0]!.toUpperCase()}${list.slice(1)}. Last edited ${formatWhen(updatedAt)}${updatedBy ? ` by ${updatedBy}` : ""}.`;
}
