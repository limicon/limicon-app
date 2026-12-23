import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, FieldError, formatWhen, inputClass, Notice, primaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { DiscountCodesSection } from "~/components/discount-codes-section";
import { checkEmailField, checkEmailList, COMP_EMAILS_MAX } from "~/lib/admin-forms";
import { cancelCompInvitation, issueCompTickets, listCompInvitations, listTiers, type CompInvitation, type CompOutcome } from "~/lib/admin.server";
import { editionFor } from "~/lib/current-edition.server";
import { checkDiscountCodeForm, type DiscountCodeErrors, type DiscountCodeInput } from "~/lib/discount-codes";
import { addDiscountCode, deleteDiscountCode, listDiscountCodes, setDiscountCodeActive } from "~/lib/discount-codes.server";
import type { Route } from "./+types/limicon-discounts";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Discounts · Limicon · Admin · Limicon" }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const db = services.db();
  const [tiers, compInvitations, discountCodes] = await Promise.all([
    listTiers(db, edition.id),
    listCompInvitations(db, edition.id),
    listDiscountCodes(db, edition.id),
  ]);
  return { tiers, compInvitations, discountCodes, saved: new URL(request.url).searchParams.get("saved") };
}

type ActionData =
  | { form: "coupon"; input: DiscountCodeInput; errors: DiscountCodeErrors }
  | { form: "comp"; input: string; error: string }
  | { form: "comp-done"; results: { email: string; outcome: CompOutcome }[]; invalid: string[] }
  | { form: "problem"; message: string };

const compOutcomes: Record<CompOutcome, string> = {
  issued: "Ticket issued: they can open the Members area now",
  invited: "No account yet: the ticket is theirs the first time they sign in with this address",
  "has-ticket": "Already has a ticket for this edition, so nothing changed",
  "already-invited": "Already has a comp waiting for their first sign-in",
};

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "comp") {
    // The ticket and its email would arrive before the Members area it opens.
    if (!edition.live) return data<ActionData>({ form: "comp", input: String(form.get("emails")), error: "Make the event live first, under Settings: a comp ticket is emailed straight away." }, { status: 409 });
    const list = checkEmailList(form);
    if (!list.ok) return data<ActionData>({ form: "comp", input: list.input, error: list.error }, { status: 400 });
    if (!list.emails.length) {
      return data<ActionData>({ form: "comp", input: String(form.get("emails")), error: `These aren't email addresses: ${list.invalid.join(", ")}` }, { status: 400 });
    }
    const tierValue = Number(form.get("tierId"));
    const results = await issueCompTickets(db, {
      editionId: edition.id,
      emails: list.emails,
      tierId: Number.isInteger(tierValue) && tierValue > 0 ? tierValue : null,
      invitedBy: services.viewer!.userId,
    });
    if (results === "bad-tier") return data<ActionData>({ form: "comp", input: String(form.get("emails")), error: "Choose one of this edition's tiers." }, { status: 400 });
    return data<ActionData>({ form: "comp-done", results, invalid: list.invalid });
  }

  if (intent === "cancel-comp") {
    const email = checkEmailField(form);
    if (email.ok) await cancelCompInvitation(db, edition.id, email.email);
    throw redirect(`${path}/discounts?saved=comp-cancelled`);
  }

  if (intent === "add-coupon") {
    const result = checkDiscountCodeForm(form);
    if (!result.ok) return data<ActionData>({ form: "coupon", input: result.input, errors: result.errors }, { status: 400 });
    if ((await addDiscountCode(db, edition.id, result.values)) === "duplicate") {
      const input: DiscountCodeInput = {
        code: result.values.code,
        amount: String(form.get("amount")),
        kind: result.values.kind,
        limited: result.values.maxUses !== null,
        maxUses: String(form.get("maxUses") ?? ""),
      };
      return data<ActionData>({ form: "coupon", input, errors: { code: "There's already a coupon with this code." } }, { status: 400 });
    }
    throw redirect(`${path}/discounts?saved=coupon-added`);
  }

  if (intent === "coupon-on" || intent === "coupon-off") {
    await setDiscountCodeActive(db, edition.id, Number(form.get("codeId")), intent === "coupon-on");
    throw redirect(`${path}/discounts?saved=${intent}`);
  }

  if (intent === "delete-coupon") {
    if (!(await deleteDiscountCode(db, edition.id, Number(form.get("codeId"))))) {
      return data<ActionData>({ form: "problem", message: "Someone has started checkout with that coupon, so it stays for the record. You can turn it off instead." }, { status: 409 });
    }
    throw redirect(`${path}/discounts?saved=coupon-deleted`);
  }

  throw data("Unknown action", { status: 400 });
}

const savedMessages: Record<string, string> = {
  "comp-cancelled": "Comp ticket cancelled.",
  "coupon-added": "Coupon code added. Buyers can use it now.",
  "coupon-on": "Coupon code turned on.",
  "coupon-off": "Coupon code turned off. Anyone already on Stripe's payment page can still finish paying with it.",
  "coupon-deleted": "Coupon code removed.",
};

/** Limicon Events → Discounts: comp tickets (REG-9) and coupon codes (REG-5). */
export default function LimiconDiscounts({ loaderData, actionData }: Route.ComponentProps) {
  const { saved } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {saved && savedMessages[saved] && !actionData && <Notice>{savedMessages[saved]}</Notice>}
      {actionData?.form === "problem" && <Notice tone="problem">{actionData.message}</Notice>}
      <section aria-labelledby="comp-tickets-heading">
        <h2 id="comp-tickets-heading" className="text-xl font-semibold">Issue comp tickets</h2>
        <CompTickets
          tiers={loaderData.tiers}
          invitations={loaderData.compInvitations}
          result={actionData?.form === "comp-done" ? actionData : null}
          problem={actionData?.form === "comp" ? actionData : null}
          busy={busy}
        />
      </section>
      <DiscountCodesSection codes={loaderData.discountCodes} problem={actionData?.form === "coupon" ? actionData : null} busy={busy} />
    </>
  );
}

/**
 * Comp tickets for one or more addresses at once (REG-9), what happened to each after issuing,
 * and the comps still waiting for someone's first sign-in.
 */
function CompTickets({
  tiers,
  invitations,
  result,
  problem,
  busy,
}: {
  tiers: { id: number; name: string }[];
  invitations: CompInvitation[];
  result: { results: { email: string; outcome: CompOutcome }[]; invalid: string[] } | null;
  problem: { input: string; error: string } | null;
  busy: boolean;
}) {
  return (
    <div className={`${card} mt-4 grid gap-3`}>
      {/* Staying put keeps the outcome, shown below the form, in view. */}
      <Form method="post" preventScrollReset className="grid gap-3" key={problem ? problem.input : result ? "done" : "comp"}>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_12rem_auto]">
          <div>
            <label htmlFor="comp-emails" className="block text-sm font-medium">Their emails, separated by commas</label>
            <textarea
              id="comp-emails"
              name="emails"
              rows={2}
              autoComplete="off"
              spellCheck={false}
              placeholder="ana@example.com, sam@example.org"
              defaultValue={problem?.input ?? ""}
              className={`${inputClass} mt-1`}
              {...(problem ? { "aria-invalid": true, "aria-describedby": "comp-email-error" } : {})}
            />
          </div>
          <div>
            <label htmlFor="comp-tier" className="block text-sm font-medium">Tier</label>
            <select id="comp-tier" name="tierId" defaultValue="" className={`${inputClass} mt-1`}>
              <option value="">No tier</option>
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <button type="submit" name="intent" value="comp" disabled={busy} className={primaryButton}>Issue tickets</button>
        </div>
        <FieldError id="comp-email-error" message={problem?.error} />
        <p className="text-sm opacity-80">
          Up to {COMP_EMAILS_MAX} at a time. Someone without an account gets the ticket the first time they sign in with
          that address. Before the Members area opens, everyone with a comp ticket fills in the registration form and
          accepts its agreements, without paying. The app emails each person once the ticket is theirs, in the wording under{" "}
          <Link to="../tickets#emails" relative="path" className="underline">Tickets</Link>, so let anyone without an account know yourself. Remove a comp from the person's page under Users.
        </p>
      </Form>

      {result && (
        <div role="status" className="rounded-lg border border-brand-c9dadc p-3 text-sm dark:border-brand-24363b">
          <p className="font-semibold">
            {result.results.filter((r) => r.outcome === "issued").length} issued,{" "}
            {result.results.filter((r) => r.outcome === "invited").length} waiting for a first sign-in
          </p>
          <ul className="mt-2 grid gap-1">
            {result.results.map((r) => (
              <li key={r.email}>
                <span className="font-medium break-all">{r.email}</span>: {compOutcomes[r.outcome]}.
              </li>
            ))}
          </ul>
          {result.invalid.length > 0 && (
            <p className="mt-2 text-[#7A1C14] dark:text-[#F4B7B0]">
              Skipped, not email addresses: {result.invalid.join(", ")}
            </p>
          )}
        </div>
      )}

      {invitations.length > 0 && (
        <div>
          <h3 className="font-semibold">Waiting for a first sign-in ({invitations.length})</h3>
          <ul className="mt-2 grid gap-2 text-sm">
            {invitations.map((i) => (
              <li key={i.email} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium break-all">{i.email}</span>
                <span className="opacity-80">
                  {i.tier ?? "No tier"} · {formatWhen(i.invitedAt)}
                  {i.invitedBy ? ` by ${i.invitedBy}` : ""}
                </span>
                <Form method="post" className="ml-auto">
                  <input type="hidden" name="email" value={i.email} />
                  <ConfirmButton message={`Cancel the comp ticket for ${i.email}?`} name="intent" value="cancel-comp" disabled={busy} className="text-sm underline">
                    Cancel
                  </ConfirmButton>
                </Form>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
