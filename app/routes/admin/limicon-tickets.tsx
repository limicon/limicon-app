import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, formatWhen, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { AutomationForm } from "~/components/automation-form";
import { ConfirmButton } from "~/components/confirm-button";
import { RegistrationFields } from "~/components/registration-fields";
import { checkTierForm, formatDollars, TIER_NAME_MAX, type TierInput } from "~/lib/admin-forms";
import { addTier, deleteTier, listTiers, updateTier } from "~/lib/admin.server";
import { checkAutomationForm, type AutomationErrors } from "~/lib/automation-form";
import { AUTOMATIONS } from "~/lib/automations";
import { getAutomationText, resetAutomationText, saveAutomationText } from "~/lib/automations.server";
import { editionFor } from "~/lib/current-edition.server";
import { blankRegistration } from "~/lib/registration-form";
import { getRegistrationFields } from "~/lib/registration.server";
import { wordingOf } from "~/lib/registration-wording";
import { getRegistrationWording } from "~/lib/registration-wording.server";
import type { Route } from "./+types/limicon-tickets";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Tickets · Limicon · Admin · Limicon" }];
}

/** The automated emails that bring someone their ticket, also under Emails → Automations. */
const ticketEmails = AUTOMATIONS.filter((a) => a.category === "Tickets");

/** Wording emails takes the same privilege here as under Emails → Automations. */
const canEditEmails = (privileges: ReadonlySet<string>) => privileges.has("admin") || privileges.has("email");

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const db = services.db();
  const [tiers, fields, texts, privileges, wording] = await Promise.all([
    listTiers(db, edition.id),
    getRegistrationFields(db, edition.id),
    Promise.all(ticketEmails.map((a) => getAutomationText(db, a))),
    services.privileges(),
    getRegistrationWording(db),
  ]);
  return {
    year: edition.year,
    tiers,
    fields,
    wording: wordingOf(wording, "contact"),
    emails: ticketEmails.map((automation, i) => ({ automation, text: texts[i]! })),
    canEditEmails: canEditEmails(privileges),
    origin: services.settings.appUrl,
    saved: new URL(request.url).searchParams.get("saved"),
  };
}

type ActionData =
  | { form: "tier"; tierId: number | null; input: TierInput; errors: Partial<Record<keyof TierInput, string>> }
  | { form: "email"; key: string; errors: AutomationErrors }
  | { form: "problem"; message: string };

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");
  const tierId = Number(form.get("tierId"));

  if (intent === "add-tier" || intent === "update-tier") {
    const id = intent === "update-tier" ? tierId : null;
    const result = checkTierForm(form);
    if (!result.ok) return data<ActionData>({ form: "tier", tierId: id, input: result.input, errors: result.errors }, { status: 400 });
    const outcome = id === null ? await addTier(db, edition.id, result.values) : await updateTier(db, edition.id, id, result.values);
    if (outcome === "duplicate") {
      return data<ActionData>(
        { form: "tier", tierId: id, input: { name: result.values.name, price: String(form.get("price")), sortOrder: String(form.get("sortOrder")) }, errors: { name: "Another tier already has this name." } },
        { status: 400 },
      );
    }
    throw redirect(`${path}/tickets?saved=${id === null ? "tier-added" : "tier-saved"}`);
  }

  if (intent === "delete-tier") {
    if (!(await deleteTier(db, edition.id, tierId))) {
      return data<ActionData>({ form: "problem", message: "Someone has a ticket in that tier or has started checkout with it, so it stays for the record. You can rename it or change its price instead." }, { status: 409 });
    }
    throw redirect(`${path}/tickets?saved=tier-deleted`);
  }

  if (intent === "save-wording" || intent === "reset-wording") {
    if (!canEditEmails(await services.privileges())) throw data("Your admin role doesn't include editing emails.", { status: 403 });
    const automation = ticketEmails.find((a) => a.key === form.get("automation"));
    if (!automation) throw data("Unknown email", { status: 400 });
    if (intent === "reset-wording") {
      await resetAutomationText(db, automation.key);
      throw redirect(`${path}/tickets?saved=email-reset`);
    }
    const result = checkAutomationForm(form, automation);
    if (!result.ok) return data<ActionData>({ form: "email", key: automation.key, errors: result.errors }, { status: 400 });
    await saveAutomationText(db, automation.key, { ...result.values, userId: services.viewer!.userId });
    throw redirect(`${path}/tickets?saved=email`);
  }

  throw data("Unknown action", { status: 400 });
}

const savedMessages: Record<string, string> = {
  form: "Registration form saved. Registrants see the new form now.",
  "tier-added": "Tier added.",
  "tier-saved": "Tier saved.",
  "tier-deleted": "Tier removed.",
  email: "Email saved, here and under Emails → Automations. The next one sent uses the new wording.",
  "email-reset": "The email is back to its original wording.",
};

/** Limicon Events → Tickets: the tiers (REG-3), the emails that bring people their tickets, and the registration form. */
export default function LimiconTickets({ loaderData, actionData }: Route.ComponentProps) {
  const { tiers, fields, year, saved, emails } = loaderData;
  const busy = useNavigation().state !== "idle";

  return (
    <>
      {saved && savedMessages[saved] && !actionData && <Notice>{savedMessages[saved]}</Notice>}
      {actionData?.form === "problem" && <Notice tone="problem">{actionData.message}</Notice>}

      <section aria-labelledby="tiers-heading">
        <h2 id="tiers-heading" className="text-xl font-semibold">Ticket tiers</h2>
        <p className="mt-1">Every tier gives the same access (REG-3). Lower order numbers show first.</p>
        <ul className="mt-4 grid gap-3">
          {tiers.map((tier) => (
            <li key={tier.id} className={card}>
              <TierForm
                tierId={tier.id}
                initial={
                  actionData?.form === "tier" && actionData.tierId === tier.id
                    ? actionData.input
                    : { name: tier.name, price: (tier.priceCents / 100).toFixed(tier.priceCents % 100 ? 2 : 0), sortOrder: String(tier.sortOrder) }
                }
                errors={actionData?.form === "tier" && actionData.tierId === tier.id ? actionData.errors : {}}
                busy={busy}
              />
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <span>
                  {tier.tickets} {tier.tickets === 1 ? "ticket" : "tickets"} · {formatDollars(tier.priceCents)}
                </span>
                {tier.tickets === 0 && (
                  <Form method="post">
                    <input type="hidden" name="tierId" value={tier.id} />
                    <ConfirmButton name="intent" value="delete-tier" message={`Remove the ${tier.name} tier?`} className={dangerButton}>Remove tier</ConfirmButton>
                  </Form>
                )}
              </div>
            </li>
          ))}
          <li className={`${card} border-dashed`}>
            <h3 className="mb-3 font-semibold">Add a tier</h3>
            <TierForm
              tierId={null}
              initial={actionData?.form === "tier" && actionData.tierId === null ? actionData.input : { name: "", price: "", sortOrder: String(tiers.length) }}
              errors={actionData?.form === "tier" && actionData.tierId === null ? actionData.errors : {}}
              busy={busy}
            />
          </li>
        </ul>
      </section>

      <section id="emails" aria-labelledby="emails-heading" className="mt-10 scroll-mt-4">
        <h2 id="emails-heading" className="text-xl font-semibold">Ticket emails</h2>
        <p className="mt-1 max-w-[68ch]">
          What people are emailed with their ticket.{" "}
          {loaderData.canEditEmails ? (
            <>These are the same emails as under <Link to="/admin/automations" className="underline">Emails → Automations</Link>: a change in either place shows in both.</>
          ) : (
            "Changing the wording takes a role that sends emails from team@limicon.org."
          )}
        </p>
        <ul className="mt-4 grid gap-3">
          {emails.map(({ automation, text }) => (
            <li key={automation.key} className={card}>
              <h3 className="text-lg font-semibold">{automation.name}</h3>
              <p className="text-sm">{automation.when}</p>
              <p className="mt-1 text-sm break-words opacity-80">Subject: {text.subject}</p>
              <p className="mt-1 text-sm opacity-80">
                {text.edited && text.updatedAt ? `Wording edited ${formatWhen(text.updatedAt)}${text.updatedBy ? ` by ${text.updatedBy}` : ""}.` : "Original wording."}
              </p>
              {loaderData.canEditEmails && (
                <details className="group mt-3">
                  <summary className={`${secondaryButton} inline-block cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label={`Edit the wording of ${automation.name}`}>
                    <span className="group-open:hidden">Edit wording</span>
                    <span className="hidden group-open:inline">Close</span>
                  </summary>
                  <div className="mt-4">
                    {/* A new key once it's saved or reset starts the form from the wording as it is now. */}
                    <AutomationForm
                      key={text.updatedAt?.toISOString() ?? "original"}
                      automation={automation}
                      text={text}
                      origin={loaderData.origin}
                      errors={actionData?.form === "email" && actionData.key === automation.key ? actionData.errors : {}}
                    />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section id="registration" aria-labelledby="registration-heading" className="mt-10 scroll-mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="registration-heading" className="text-xl font-semibold">What registrants see</h2>
            <p className="max-w-[68ch] text-sm opacity-80">
              The registration form's questions, all together. Preview registration opens every step as people see it, from their
              contact info to the welcome tour, with nothing to fill in, and lets you edit the wording around the questions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="../form" relative="path" className={`${secondaryButton} py-2`}>Edit questions</Link>
            <Link to="../registration" relative="path" className={primaryButton}>Preview registration</Link>
          </div>
        </div>
        <div className="mt-4 grid gap-6 rounded-lg border-2 border-dashed border-brand-c9dadc bg-brand-f4f7f7 p-4 dark:border-brand-24363b dark:bg-brand-0b1417" aria-label="Preview of the registration form">
          <p className="text-2xl font-semibold">Register for Limicon {year}</p>
          <RegistrationFields wording={loaderData.wording} fields={fields} input={blankRegistration(fields)} email={null} preview />
        </div>
      </section>
    </>
  );
}

function TierForm({
  tierId,
  initial,
  errors,
  busy,
}: {
  tierId: number | null;
  initial: TierInput;
  errors: Partial<Record<keyof TierInput, string>>;
  busy: boolean;
}) {
  const key = tierId ?? "new";
  const err = (name: keyof TierInput) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-${key}-error` } : {});
  return (
    <Form method="post" className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_6rem_auto]" key={JSON.stringify(initial)}>
      {tierId !== null && <input type="hidden" name="tierId" value={tierId} />}
      <div>
        <label htmlFor={`name-${key}`} className="block text-sm font-medium">Name</label>
        <input id={`name-${key}`} name="name" maxLength={TIER_NAME_MAX} defaultValue={initial.name} className={`${inputClass} mt-1`} {...err("name")} />
        <FieldError id={`name-${key}-error`} message={errors.name} />
      </div>
      <div>
        <label htmlFor={`price-${key}`} className="block text-sm font-medium">Price (USD)</label>
        <input id={`price-${key}`} name="price" inputMode="decimal" defaultValue={initial.price} className={`${inputClass} mt-1`} {...err("price")} />
        <FieldError id={`price-${key}-error`} message={errors.price} />
      </div>
      <div>
        <label htmlFor={`sortOrder-${key}`} className="block text-sm font-medium">Order</label>
        <input id={`sortOrder-${key}`} name="sortOrder" type="number" step="1" defaultValue={initial.sortOrder} className={`${inputClass} mt-1`} {...err("sortOrder")} />
        <FieldError id={`sortOrder-${key}-error`} message={errors.sortOrder} />
      </div>
      <button type="submit" name="intent" value={tierId === null ? "add-tier" : "update-tier"} disabled={busy} className={tierId === null ? primaryButton : secondaryButton}>
        {tierId === null ? "Add tier" : "Save"}
      </button>
    </Form>
  );
}
