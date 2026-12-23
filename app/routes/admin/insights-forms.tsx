import { card } from "~/components/admin-ui";
import { Bar, CountedNote, InsightFilterBar, RefusedFieldList, WhatCounts } from "~/components/insights-ui";
import { servicesContext } from "~/context";
import { FEEDBACK_FORM_IDS, FEEDBACK_KIND_LIST, FEEDBACK_KINDS, type FeedbackKind } from "~/lib/feedback";
import { getMemberForm } from "~/lib/form-wording.server";
import { getFormUse, getOwnForms, type FormUse, type OwnForm } from "~/lib/insight-forms.server";
import { getRefusedFields } from "~/lib/insight-funnels.server";
import { fieldLabel } from "~/lib/insight-labels";
import { readInsightRequest } from "~/lib/insight-request.server";
import { countOf, OUTCOMES, shareOf, SOONNESS, type Outcome, type Soonness } from "~/lib/insights";
import type { Route } from "./+types/insights-forms";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Forms · Insights · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const recorded = recording.since !== null && !recording.over;
  const [uses, own, details] = await Promise.all([
    getFormUse(db, edition.id, filters, recording),
    getOwnForms(db, filters),
    Promise.all(FEEDBACK_KIND_LIST.map(async (kind) => {
      const [form, refused] = await Promise.all([getMemberForm(db, FEEDBACK_FORM_IDS[kind]), recorded ? getRefusedFields(db, edition.id, kind, filters) : null]);
      return { shown: form.shown, refused: refused && { ...refused, fields: refused.fields.map((f) => ({ label: fieldLabel(f.field), people: f.people })) } };
    })),
  ]);
  return { year: edition.year, filters, recording, forms: uses.map((use, i) => ({ ...use, ...details[i]! })), own, countedAt: new Date() };
}

const ASKED: Record<FeedbackKind, string> = {
  host: "Each host and co-host is asked for one for each session they hosted, once it ends.",
  harvest: "Each member with a place in a session is asked for one, once it ends.",
  content: "Each host and co-host is asked for one for each session they hosted, once it ends, though they may have nothing to share.",
};

const OUTCOME_LABELS: Record<Outcome, { label: string; counts: string }> = {
  sent: { label: "Sent", counts: "The form was submitted." },
  draft: { label: "Saved as a draft", counts: "Started, saved and not submitted." },
  opened: { label: "Opened, not sent", counts: "The form was opened, and neither saved nor submitted." },
  unopened: { label: "Not opened", counts: "The form hasn't been opened." },
  unknown: { label: "Not sent, can't tell more", counts: "Not sent or saved, and whether it was opened isn't known: the session ended before recording began, or the member turned off having their visits counted." },
};

const SOON_LABELS: Record<Soonness, string> = { day: "within a day", three_days: "in 1 to 3 days", week: "in 3 to 7 days", later: "after more than a week" };

/** Whether people send the forms the app asks for (docs/feature-analytics.md → Feedback forms). */
export default function InsightsForms({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, forms, own, countedAt } = loaderData;
  return (
    <>
      <p className="mb-4 max-w-[68ch]">
        Whether people send the forms Limicon {year} asks for after a session. These count forms, not people, since someone is asked once for each session. What anyone answered isn't here: that's in Admin → Forms.
      </p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="forms" />
      <CountedNote recording={recording} countedAt={countedAt} />
      {forms.map((form) => <FormCard key={form.kind} form={form} dated={filters.from !== null || filters.to !== null} />)}
      <OwnForms forms={own} />
    </>
  );
}

function FormCard({ form, dated }: { form: FormUse & { shown: boolean; refused: Parameters<typeof RefusedFieldList>[0] | null }; dated: boolean }) {
  const id = `${form.kind}-heading`;
  const rows = OUTCOMES.filter((key) => key !== "unknown" || form.outcomes.unknown > 0);
  return (
    <section aria-labelledby={id} className={`${card} mb-6`}>
      <h2 id={id} className="text-xl font-semibold">{FEEDBACK_KINDS[form.kind].title}</h2>
      <p className="mt-1 text-sm opacity-80">{ASKED[form.kind]}{dated && " The dates chosen are when the session ended."}</p>
      {!form.shown && <p className="mt-2 font-semibold">This form is hidden from members, so nobody can send it now.</p>}
      {form.asked === 0 ? <p className="mt-3">Nobody has been asked for one yet, since no session has ended.</p> : (
        <>
          <p className="mt-3 font-semibold">{countOf(form.outcomes.sent, form.asked)} sent.</p>
          <dl className="mt-4 space-y-3">
            {rows.map((key) => (
              <div key={key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[13rem_1fr_7rem]">
                <dt className="font-medium">{OUTCOME_LABELS[key].label}</dt>
                <dd className="contents">
                  <span className="order-3 col-span-2 sm:order-none sm:col-span-1"><Bar share={form.outcomes[key] / form.asked} /></span>
                  <span className="text-right font-semibold tabular-nums">{form.outcomes[key]}{shareOf(form.outcomes[key], form.asked)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <ul className="mt-4 list-disc space-y-1 pl-5">
            {form.outcomes.sent > 0 && <li>How soon after the session: {SOONNESS.filter((key) => form.sent[key] > 0).map((key) => `${SOON_LABELS[key]}, ${form.sent[key]}`).join("; ")}.</li>}
            {form.recent > 0 && <li>{form.recent} of those not sent {form.recent === 1 ? "is" : "are"} for sessions that ended in the last 7 days, so {form.recent === 1 ? "it" : "they"} may still come.</li>}
          </ul>
        </>
      )}
      {form.kind === "harvest" && form.unasked > 0 && <p className="mt-3">{form.unasked} more {form.unasked === 1 ? "was" : "were"} sent by members who had no place in that session, such as someone who joined without an RSVP.</p>}
      {form.refused && (form.refused.fields.length > 0 || form.refused.hidden > 0) && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer">Questions that sent the form back</summary>
          <div className="mt-2"><RefusedFieldList {...form.refused} /></div>
        </details>
      )}
      <WhatCounts rows={rows.map((key) => OUTCOME_LABELS[key])}>
        <p>Every form asked for is in one row, the furthest it got.</p>
      </WhatCounts>
    </section>
  );
}

function OwnForms({ forms }: { forms: OwnForm[] }) {
  return (
    <section aria-labelledby="own-heading" className="mb-6">
      <h2 id="own-heading" className="text-xl font-semibold">Forms the team made</h2>
      <p className="mt-1 max-w-[68ch] text-sm">How many answers each has, by when they were sent. Nobody in particular is asked for these, and who opens one isn't counted here, so there's no share.</p>
      {forms.length === 0 ? <p className={`${card} mt-3`}>The team hasn't made any forms.</p> : (
        <div role="region" aria-labelledby="own-heading" tabIndex={0} className="mt-3 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
          <table className="w-full text-left text-sm">
            <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Form</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Answers</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Last 7 days</th>
              </tr>
            </thead>
            <tbody>
              {forms.map((form) => (
                <tr key={form.id} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                  <th scope="row" className="min-w-40 px-3 py-2 font-semibold wrap-anywhere">{form.title}{!form.shown && <span className="font-normal"> (hidden from members)</span>}</th>
                  <td className="px-3 py-2 text-right tabular-nums">{form.answers}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{form.lastWeek}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
