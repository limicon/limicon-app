import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { Badge, card, dangerButton, FieldError, formatWhen, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { GripDots, useReorder } from "~/components/use-reorder";
import { servicesContext } from "~/context";
import { checkFaqForm, FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, type FaqInput } from "~/lib/admin-forms";
import { FAQ_CATEGORIES, faqLines, faqPlace, groupFaq, moveFaqLine, readFaqOrder } from "~/lib/faq";
import { addFaq, arrangeFaq, deleteFaq, listAllFaq, updateFaq, type AdminFaqEntry } from "~/lib/faq.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/faq";

/** Needs the `website` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("website")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "FAQ · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const params = new URL(request.url).searchParams;
  return { entries: await listAllFaq(services.db()), done: params.get("done"), added: params.get("added"), rearranging: params.has("rearrange") };
}

type ActionData = { entryId: number | null; input: FaqInput; errors: Partial<Record<keyof FaqInput, string>> };

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const by = services.viewer!.userId;
  const form = await request.formData();
  const intent = form.get("intent");
  const id = Number(form.get("entryId"));

  if (intent === "add" || intent === "save") {
    const entryId = intent === "save" ? id : null;
    const result = checkFaqForm(form);
    if (!result.ok) return data<ActionData>({ entryId, input: result.input, errors: result.errors }, { status: 400 });
    if (entryId === null) throw redirect(`/admin/faq?done=added&added=${await addFaq(db, result.values, by)}`);
    await updateFaq(db, entryId, result.values, by);
    throw redirect(`/admin/faq?done=saved#entry-${entryId}`);
  }
  if (intent === "arrange") {
    const order = readFaqOrder(form.getAll("place"));
    if (!order) throw data("Unknown order", { status: 400 });
    await arrangeFaq(db, order);
    throw redirect("/admin/faq?done=arranged");
  }
  if (intent === "delete") {
    await deleteFaq(db, id);
    throw redirect("/admin/faq?done=deleted");
  }
  throw data("Unknown action", { status: 400 });
}

const doneMessages: Record<string, string> = {
  added: "Question added.",
  saved: "Saved.",
  deleted: "Question deleted.",
  arranged: "Order saved.",
};

/** The public FAQ's questions and answers, which admins add to and update as questions come in. */
export default function AdminFaq({ loaderData, actionData }: Route.ComponentProps) {
  const { entries, done, added, rearranging } = loaderData;
  // Each added question brings a fresh, empty add form. Rearranging, saving or deleting another question
  // drops `added` from the address, so the last one is kept: a half-written question stays put.
  const [lastAdded, setLastAdded] = useState(added);
  if (added !== null && added !== lastAdded) setLastAdded(added);
  const busy = useNavigation().state !== "idle";
  const published = entries.filter((e) => e.published).length;
  return (
    <>
      <p className="mb-2 text-sm"><Link to="/admin/website" className="underline">Back to Website</Link></p>
      <PageHeading title="FAQ">
        <p>
          The questions and answers on the public <a href="/faq" className="underline">FAQ page</a>. Drafts stay here until you
          publish them. In answers, a blank line starts a new paragraph, and web and email addresses become links.
        </p>
      </PageHeading>
      {done && doneMessages[done] && !actionData && <Notice>{doneMessages[done]}</Notice>}

      {rearranging && <Rearrange entries={entries} busy={busy} />}

      {/* Hidden rather than taken away while rearranging, so a half-written question is still there after. */}
      <section aria-labelledby="add-heading" hidden={rearranging} className={`${card} mb-8`}>
        <h2 id="add-heading" className="mb-3 text-lg font-semibold">Add a question</h2>
        <FaqForm
          key={lastAdded}
          entryId={null}
          initial={actionData?.entryId === null ? actionData.input : { question: "", answer: "", category: "", published: true }}
          errors={actionData?.entryId === null ? actionData.errors : {}}
          busy={busy}
        />
      </section>

      <section aria-labelledby="questions-heading" hidden={rearranging}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="questions-heading" className="text-xl font-semibold">
            Questions <span className="text-base font-normal opacity-80">· {published} published of {entries.length}</span>
          </h2>
          <Link to="?rearrange=1" className={`${secondaryButton} inline-flex items-center gap-2`}>
            <GripDots /> Rearrange
          </Link>
        </div>
        {groupFaq(entries).map((group) => (
          <section key={group.id} aria-labelledby={`faq-${group.id}`} className="mt-5">
            <h3 id={`faq-${group.id}`} className="text-lg font-semibold">{group.label}</h3>
            {group.entries.length === 0 ? (
              <p className="mt-1 text-sm opacity-80">No questions yet, so this headline isn't on the public page.</p>
            ) : (
              <ul className="mt-2 grid gap-2">
                {group.entries.map((entry) => {
                  const failed = actionData?.entryId === entry.id;
                  return (
                    <li key={entry.id} id={`entry-${entry.id}`} className={questionRow}>
                      <FaqQuestion
                        // A save changes updatedAt, which closes the form again.
                        key={String(entry.updatedAt)}
                        entry={entry}
                        initial={failed ? actionData.input : { question: entry.question, answer: entry.answer, category: entry.category, published: entry.published }}
                        errors={failed ? actionData.errors : {}}
                        startEditing={failed}
                        busy={busy}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </section>
    </>
  );
}

const questionRow = "rounded-lg border border-brand-c9dadc bg-white px-4 py-2.5 dark:border-brand-24363b dark:bg-brand-12201f";

/**
 * The questions alone, under their headlines, dragged into place. The headlines are lines of the
 * same list, so dragging a question past one puts it there, even when it has no questions yet.
 */
function Rearrange({ entries, busy }: { entries: AdminFaqEntry[]; busy: boolean }) {
  const [lines, setLines] = useState(() => faqLines(entries));
  const reorder = useReorder<HTMLUListElement>(
    "column",
    lines.length,
    (from, to) => setLines((current) => moveFaqLine(current, from, to)),
    (from, to) => {
      const { label, place } = faqPlace(moveFaqLine(lines, from, to), Math.max(1, to));
      return `${label}, number ${place}`;
    },
  );
  return (
    <Form method="post" className="mb-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p>Drag questions into order, or under another headline. The public page changes when you save.</p>
        <div className="flex gap-2">
          <Link to="/admin/faq" className={`${secondaryButton} inline-flex items-center`}>Cancel</Link>
          <button type="submit" name="intent" value="arrange" disabled={busy || entries.length === 0} className={primaryButton}>Save order</button>
        </div>
      </div>
      <ul ref={reorder.list} aria-label="Questions in order" className={`grid gap-1.5 ${reorder.dragging === null ? "" : "cursor-grabbing select-none"}`}>
        {lines.map((line, index) =>
          line.entry === null ? (
            // Questions can't go above the first headline, so it isn't a place to drop one.
            <li key={line.category} data-reorder={index === 0 ? undefined : index} className={`${index === 0 ? "" : "pt-4"} pb-0.5 text-lg font-semibold`}>
              {line.label}
            </li>
          ) : (
            <li
              key={line.entry.id}
              {...reorder.item(index)}
              className={`${questionRow} flex items-center gap-2 ${reorder.dragging === null ? "cursor-grab" : ""} ${reorder.dragging === index ? "opacity-70 ring-2 ring-brand-8cc7d3" : ""}`}
            >
              <button {...reorder.handle(index, line.entry.question)} className="-ml-2 shrink-0 cursor-[inherit] touch-none rounded-lg p-1.5 opacity-70 hover:opacity-100">
                <GripDots />
              </button>
              <span className="min-w-0 flex-1">{line.entry.question}</span>
              {!line.entry.published && <Badge tone="amber">Draft</Badge>}
              <input type="hidden" name="place" value={`${faqPlace(lines, index).category}:${line.entry.id}`} />
            </li>
          ),
        )}
      </ul>
      {reorder.announcement}
    </Form>
  );
}

/**
 * One question, without its answer so the list is quick to scan. Edit opens its form in place, with
 * the answer and Delete; it opens by itself when a save needs fixing.
 */
function FaqQuestion({
  entry,
  initial,
  errors,
  startEditing,
  busy,
}: {
  entry: AdminFaqEntry;
  initial: FaqInput;
  errors: Partial<Record<keyof FaqInput, string>>;
  startEditing: boolean;
  busy: boolean;
}) {
  const [editing, setEditing] = useState(startEditing);
  if (editing) {
    return (
      <div className="py-2">
        <p className="mb-3 font-semibold">Editing this question</p>
        <FaqForm entryId={entry.id} initial={initial} errors={errors} busy={busy} onCancel={() => setEditing(false)} />
        <Form method="post" className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs opacity-80">
            Updated {formatWhen(entry.updatedAt)}{entry.updatedBy ? ` by ${entry.updatedBy}` : ""}
          </p>
          <input type="hidden" name="entryId" value={entry.id} />
          <ConfirmButton message={`Delete “${entry.question}”?`} name="intent" value="delete" disabled={busy} className={dangerButton}>
            Delete
          </ConfirmButton>
        </Form>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <p className="min-w-0 flex-1">
        {entry.question} {!entry.published && <Badge tone="amber">Draft</Badge>}
      </p>
      <button type="button" onClick={() => setEditing(true)} aria-label={`Edit "${entry.question}"`} className={secondaryButton}>Edit</button>
    </div>
  );
}

function FaqForm({
  entryId,
  initial,
  errors,
  busy,
  onCancel,
}: {
  entryId: number | null;
  initial: FaqInput;
  errors: Partial<Record<keyof FaqInput, string>>;
  busy: boolean;
  onCancel?: () => void;
}) {
  const key = entryId ?? "new";
  const err = (name: keyof FaqInput) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-${key}-error` } : {});
  return (
    <Form method="post" className="grid gap-3" key={JSON.stringify(initial)}>
      {entryId !== null && <input type="hidden" name="entryId" value={entryId} />}
      <div>
        <label htmlFor={`question-${key}`} className="block text-sm font-medium">Question</label>
        <input id={`question-${key}`} name="question" maxLength={FAQ_QUESTION_MAX} defaultValue={initial.question} className={`${inputClass} mt-1`} {...err("question")} />
        <FieldError id={`question-${key}-error`} message={errors.question} />
      </div>
      <div>
        <label htmlFor={`answer-${key}`} className="block text-sm font-medium">Answer</label>
        <textarea id={`answer-${key}`} name="answer" rows={5} maxLength={FAQ_ANSWER_MAX} defaultValue={initial.answer} className={`${inputClass} mt-1`} {...err("answer")} />
        <FieldError id={`answer-${key}-error`} message={errors.answer} />
      </div>
      <div>
        <label htmlFor={`category-${key}`} className="block text-sm font-medium">Headline</label>
        <select id={`category-${key}`} name="category" defaultValue={initial.category} className={`${inputClass} mt-1 sm:w-auto`} {...err("category")}>
          <option value="" disabled>Choose a headline</option>
          {FAQ_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
        </select>
        <FieldError id={`category-${key}-error`} message={errors.category} />
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="published" defaultChecked={initial.published} className="size-4" />
        <span>Show on the public FAQ page</span>
      </label>
      <div>
        <button type="submit" name="intent" value={entryId === null ? "add" : "save"} disabled={busy} className={entryId === null ? primaryButton : secondaryButton}>
          {entryId === null ? "Add question" : "Save"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className={`${secondaryButton} ml-2`}>Cancel</button>
        )}
      </div>
    </Form>
  );
}
