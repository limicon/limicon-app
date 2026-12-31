import { data, Link, redirect, useRouteLoaderData } from "react-router";

import { AddFormDialog } from "~/components/add-form-dialog";
import { Badge, card, formatWhen, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { formEntries, REPORTED_POSTS, type FormEntry } from "~/lib/form-entries";
import { countFormTotals } from "~/lib/form-entries.server";
import { checkCustomFormDetails, customFormAdminPath, customFormPath } from "~/lib/custom-forms";
import { addCustomForm, listCustomForms } from "~/lib/custom-forms.server";
import { countAdditions, CUSTOM } from "~/lib/form-builder";
import { FORMS, isFormId } from "~/lib/form-wording";
import { listFormEdits } from "~/lib/form-wording.server";
import { STITCHFEST_EVENT_PATH } from "~/lib/stitchfest";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/forms";
import type { loader as layoutLoader } from "./layout";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Forms · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const services = context.get(servicesContext);
  const db = services.db();
  const [edits, custom, { edition }, privileges] = await Promise.all([listFormEdits(db), listCustomForms(db), services.membership(), services.privileges()]);
  const totals: Record<string, number> = await countFormTotals(db, services.viewer!.userId, edition?.id ?? null);
  const responses = new Map(custom.map((form) => [`custom:${form.slug}`, form.responses]));
  const saved = params.get("saved");
  const savedTitle = isFormId(saved) ? FORMS[saved].title : (custom.find((form) => form.slug === saved)?.title ?? null);
  return {
    // Totals only for what the viewer may open.
    entries: formEntries(privileges, custom).map((entry) => ({ ...entry, total: entry.opens ? (responses.get(entry.key) ?? totals[entry.key] ?? 0) : null })),
    edits,
    custom: custom.map(({ slug, title, intro, additions, shown, updatedAt, updatedBy }) => ({
      slug,
      title,
      intro,
      shown,
      ...countAdditions(CUSTOM, additions),
      updatedAt,
      updatedBy,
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

/**
 * Every form in alphabetical order, each with Submissions, View, Edit and Share, and a window for
 * adding more. The red number beside Submissions is the form's badge, as in the menu.
 */
export default function AdminForms({ loaderData }: Route.ComponentProps) {
  const { entries, edits, custom, savedTitle, deleted } = loaderData;
  const badges = useRouteLoaderData<typeof layoutLoader>("routes/admin/layout")?.forms ?? [];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title="Forms">
            <p>
              Submissions opens what people have sent, with how many there are in all. View shows a form as people see
              it, and Share gives you a link to it. In Edit you can reword its questions, and on most forms hide
              optional ones, add your own questions and sections, and choose whether members see the form at all.
              Changes show on the form straight away, and answers people already gave stay as they were. The
              registration form is under{" "}
              <Link to="/admin/limicon/tickets#registration" className="underline">Limicon</Link>.
            </p>
          </PageHeading>
        </div>
        {/* A new key after each add gives the next form an empty window. */}
        <div className="mb-6">
          <AddFormDialog key={custom.length} />
        </div>
      </div>
      {savedTitle && <Notice>{savedTitle} saved. The changes show now.</Notice>}
      {deleted && <Notice>{deleted} deleted.</Notice>}
      <ul className="grid gap-3">
        {entries.map((entry) => {
          const submissions = <Submissions entry={entry} waiting={badges.find((badge) => badge.key === entry.key)} />;
          const made = custom.find((form) => `custom:${form.slug}` === entry.key);
          if (made) {
            const preview = customFormAdminPath(made.slug, "preview");
            return (
              <FormRow
                key={entry.key}
                title={entry.title}
                titleTo={preview}
                hidden={!made.shown}
                summary={made.intro || null}
                note={`${count(made.added, "question", "questions")}${made.sections > 0 ? `, ${count(made.sections, "section", "sections")}` : ""}. Last edited ${formatWhen(made.updatedAt)}${made.updatedBy ? ` by ${made.updatedBy}` : ""}.`}
              >
                {submissions}
                <Link to={preview} aria-label={`View ${entry.title}`} className={`${secondaryButton} py-2`}>View</Link>
                <Link to={customFormAdminPath(made.slug)} aria-label={`Edit ${entry.title}`} className={primaryButton}>Edit</Link>
                <ShareFormButton title={entry.title} path={customFormPath(made.slug)} />
              </FormRow>
            );
          }
          if (entry.key === REPORTED_POSTS) {
            return (
              <FormRow
                key={entry.key}
                title={entry.title}
                titleTo={entry.to}
                summary="Community Discussions posts and comments that members reported."
                note="Members report from the post or comment itself, so there's no form to view, edit or share."
              >
                {submissions}
              </FormRow>
            );
          }
          const edit = edits.find((form) => form.id === entry.key);
          if (!edit) return null;
          const form = FORMS[edit.id];
          const preview = `/admin/forms/${edit.id}/preview`;
          return (
            <FormRow key={entry.key} title={entry.title} titleTo={preview} hidden={!edit.shown} summary={form.summary} note={changeSummary(edit, edit.updatedAt, edit.updatedBy)}>
              {submissions}
              <Link to={preview} aria-label={`View ${entry.title}`} className={`${secondaryButton} py-2`}>View</Link>
              <Link to={`/admin/forms/${edit.id}`} aria-label={`Edit ${entry.title}`} className={primaryButton}>Edit</Link>
              <ShareFormButton title={entry.title} path={form.memberPath} kind={edit.id === "contact" ? "contact" : "form"} />
              {edit.id === "stitchfest" && <Link to={STITCHFEST_EVENT_PATH} className={`${secondaryButton} py-2`}>Edit event</Link>}
            </FormRow>
          );
        })}
      </ul>
    </>
  );
}

function FormRow({ title, titleTo, hidden = false, summary, note, children }: {
  title: string;
  titleTo: string;
  hidden?: boolean;
  summary: string | null;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <li className={`${card} flex flex-wrap items-center gap-4`}>
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-lg font-semibold break-words">
          <Link to={titleTo} className="hover:underline">{title}</Link>
          {hidden && <HiddenBadge />}
        </h2>
        {summary && <p className="line-clamp-3 text-sm whitespace-pre-line">{summary}</p>}
        <p className="mt-1 text-sm opacity-80">{note}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );
}

/** Opens what people sent on the form, for those who may read it. */
function Submissions({ entry, waiting }: { entry: Pick<FormEntry, "title" | "to"> & { total: number | null }; waiting?: { count: number; words: string } }) {
  if (entry.total === null) return null;
  return (
    <Link to={entry.to} className={`${secondaryButton} py-2`}>
      Submissions ({entry.total})<span className="sr-only"> for {entry.title}</span>
      {waiting && waiting.count > 0 && (
        <span className="ml-2 rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold text-white">{waiting.count} {waiting.words}</span>
      )}
    </Link>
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
