import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { servicesContext, type RequestServices } from "~/context";
import { RegistrationFields } from "~/components/registration-fields";
import {
  checkRegistrationForm,
  readRegistrationForm,
  type RegistrationErrors,
  type RegistrationField,
  type RegistrationInput,
} from "~/lib/registration-form";
import { formatDollars } from "~/lib/admin-forms";
import { listTiers } from "~/lib/admin.server";
import { attachCheckoutSession, closeEarlierCheckout, completeCheckout, completeOrder, startOrder } from "~/lib/checkout.server";
import { describeDiscount, discountedPrice, normalizeCode, type Discount } from "~/lib/discount-codes";
import { findUsableCode, LIMITED_CHECKOUT_MINUTES, type UsableCode } from "~/lib/discount-codes.server";
import { getRegistration, getRegistrationFields, hasTicket, isRegistrationOpen, saveRegistration } from "~/lib/registration.server";
import { createCheckoutSession, retrieveCheckoutSession } from "~/lib/stripe.server";
import type { Route } from "./+types/tickets";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Register · Limicon" }];
}

/**
 * Where a visitor stands with registration for the current edition, from no account to holding
 * a ticket. Admins can open the form while registration is closed, to try it out.
 */
async function registrationState(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  const { edition, isAdmin, status } = await services.membership();
  // A ticket can't open a deactivated account.
  if (status === "deactivated") throw redirect("/members-only");
  if (!edition) return { stage: "no-edition" as const };
  const year = edition.year;
  const db = services.db();
  const open = await isRegistrationOpen(db, edition.id);
  if (!open && !isAdmin) return { stage: "closed" as const, year };
  if (!services.viewer) return { stage: "signed-out" as const, year };
  const userId = services.viewer.userId;
  if (await hasTicket(db, userId, edition.id)) return { stage: "registered" as const, year };
  return { stage: "form" as const, year, open, userId, editionId: edition.id, email: services.viewer.email };
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  // Back from Stripe Checkout: complete the order now rather than wait for the webhook.
  const sessionId = query.get("session");
  if (sessionId && services.settings.stripeSecretKey && services.viewer) {
    const session = await retrieveCheckoutSession(services.settings.stripeSecretKey, sessionId).catch(() => null);
    if (session) await completeCheckout(services.db(), session);
    throw redirect(session?.status === "complete" ? "/tickets?paid=1" : "/tickets");
  }
  const state = await registrationState(context);
  const empty = { input: null, fields: [] as RegistrationField[], submitted: false, saved: false, tiers: [] as Tier[], selling: false, cancelled: false };
  if (state.stage !== "form") return { ...empty, state, paid: query.get("paid") };
  const db = services.db();
  const fields = await getRegistrationFields(db, state.editionId);
  const [{ input, submitted }, tiers] = await Promise.all([
    getRegistration(db, state.userId, state.editionId, fields),
    listTiers(db, state.editionId),
  ]);
  return {
    state: { stage: state.stage, year: state.year, open: state.open, email: state.email },
    input,
    fields,
    submitted,
    saved: query.has("saved"),
    tiers: tiers.map(({ id, name, priceCents }) => ({ id, name, priceCents })),
    selling: services.settings.stripeSecretKey !== null,
    cancelled: query.has("cancelled"),
    paid: null,
  };
}

type Tier = { id: number; name: string; priceCents: number };

export async function action({ request, context }: Route.ActionArgs) {
  const state = await registrationState(context);
  if (state.stage !== "form") throw redirect("/tickets");
  const services = context.get(servicesContext);
  const db = services.db();
  const fields = await getRegistrationFields(db, state.editionId);
  const form = await request.formData();
  if (form.get("intent") === "coupon") {
    const found = await readCoupon(form, db, state);
    if (!found.ok) return data({ couponError: found.error }, { status: 400 });
    if (!found.coupon) return data({ couponError: "Enter a coupon code." }, { status: 400 });
    const { code, kind, value } = found.coupon;
    return { coupon: { code, kind, value } };
  }
  if (form.get("intent") === "checkout") return checkout(form, request, services, state, fields);
  const input = readRegistrationForm(form, fields);
  const result = checkRegistrationForm(input, fields);
  if (!result.ok) return data({ input, errors: result.errors }, { status: 400 });
  await saveRegistration(db, state.userId, state.editionId, result.values, fields);
  throw redirect("/tickets?saved=1#ticket");
}

/** The coupon code a buyer entered, if any, checked for use now. */
async function readCoupon(
  form: FormData,
  db: ReturnType<RequestServices["db"]>,
  state: { userId: string; editionId: number },
): Promise<{ ok: true; coupon: UsableCode | null } | { ok: false; error: string }> {
  const code = normalizeCode(form.get("coupon"));
  if (!code) return { ok: true, coupon: null };
  const found = await findUsableCode(db, { editionId: state.editionId, userId: state.userId, code });
  if (found === "invalid") return { ok: false, error: "That coupon code isn't valid. Check the spelling, or clear it to continue without one." };
  if (found === "used-up") return { ok: false, error: "That coupon code has no uses left right now. Clear it to continue without one." };
  return { ok: true, coupon: found };
}

/**
 * Starts paying for the chosen tier: records a pending order at the tier's price, less any
 * coupon, and sends the member to Stripe Checkout for that amount, once the page from any
 * earlier checkout is closed. With nothing to pay, the order completes at once.
 */
async function checkout(
  form: FormData,
  request: Request,
  services: RequestServices,
  state: { userId: string; editionId: number; year: number; email: string | null },
  fields: RegistrationField[],
) {
  const { settings } = services;
  const db = services.db();
  if (!settings.stripeSecretKey) return data({ checkoutError: "Ticket sales aren't open yet." }, { status: 409 });
  const { submitted } = await getRegistration(db, state.userId, state.editionId, fields);
  if (!submitted) return data({ checkoutError: "Save your answers above first." }, { status: 400 });
  const found = await readCoupon(form, db, state);
  if (!found.ok) return data({ couponError: found.error }, { status: 400 });
  const { coupon } = found;
  const earlier = await closeEarlierCheckout(db, settings.stripeSecretKey, state);
  if (earlier === "paid") throw redirect("/tickets?paid=1");
  if (earlier === "processing") {
    return data({ checkoutError: "Your earlier payment is still processing. If it doesn't go through, email team@limicon.org." }, { status: 409 });
  }
  if (earlier === "unavailable") {
    return data({ checkoutError: "We couldn't close your earlier checkout, so we haven't started a new one. Try again in a moment." }, { status: 409 });
  }
  const tierId = Number(form.get("tierId"));
  const order = Number.isInteger(tierId) && tierId > 0 ? await startOrder(db, { editionId: state.editionId, userId: state.userId, tierId, discount: coupon }) : null;
  if (!order) return data({ checkoutError: "Choose a ticket." }, { status: 400 });
  if (order.amountCents === 0) {
    await completeOrder(db, { orderId: order.orderId, amountCents: 0, sessionId: null });
    throw redirect("/tickets?paid=free");
  }
  const origin = new URL(request.url).origin;
  const session = await createCheckoutSession(settings.stripeSecretKey, {
    orderId: order.orderId,
    amountCents: order.amountCents,
    description: `Limicon ${state.year} ticket: ${order.tierName}`,
    email: state.email,
    successUrl: `${origin}/tickets?session={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/tickets?cancelled=1#ticket`,
    // Closes before the buyer's hold on a limited coupon ends.
    expiresAt: coupon?.limited ? new Date(Date.now() + LIMITED_CHECKOUT_MINUTES * 60_000) : undefined,
  });
  await attachCheckoutSession(db, order.orderId, session.id);
  if (!session.url) return data({ checkoutError: "Stripe didn't open a checkout page. Try again in a moment." }, { status: 502 });
  throw redirect(session.url, 303);
}

export default function Tickets({ loaderData, actionData }: Route.ComponentProps) {
  const { state } = loaderData;
  const name = "year" in state && state.year ? `Limicon ${state.year}` : "Limicon";

  const { input } = loaderData;
  if (state.stage !== "form" || !input) {
    return (
      <main className="mx-auto max-w-md p-4 pt-16">
        <h1 className="text-2xl font-semibold">Register for {name}</h1>
        {state.stage === "registered" ? (
          <p role={loaderData.paid ? "status" : undefined} className="mt-4">
            {loaderData.paid === "free"
              ? "Thank you: you're registered, with nothing to pay. "
              : loaderData.paid
                ? "Thank you: your ticket is paid and you're registered. Stripe emails your receipt. "
                : "You're registered. "}
            <Link to="/members" className="underline">Go to the Members area</Link>.
          </p>
        ) : state.stage === "signed-out" ? (
          <p className="mt-4">
            Registering starts with a Limicon account.{" "}
            <Link to="/sign-in" className="underline">Create an account or sign in</Link>, then come back here.
          </p>
        ) : (
          <p className="mt-4">
            Registration isn't open yet. Once it is, this is where you'll register and choose a ticket.
          </p>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl p-4 pt-16 pb-16">
      <h1 className="text-3xl font-semibold">Register for {name}</h1>
      {!state.open && (
        <p className="mt-4 rounded border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]">
          Registration is closed to the public. You can see this form because you're an admin.
        </p>
      )}
      {loaderData.saved ? (
        <p role="status" className="mt-4 rounded border border-[#4C8C5A] bg-[#EAF5EC] p-3 dark:bg-[#17301C]">
          Your answers are saved. {loaderData.selling ? "Now choose your ticket below." : "Choosing a ticket and paying comes next; ticket sales aren't open yet."}
        </p>
      ) : (
        <p className="mt-4 max-w-[68ch]">
          Tell us about yourself and what you hope for from Limicon. Then you'll choose a ticket.
          {loaderData.submitted && " You've answered these already; you can change your answers."}
        </p>
      )}
      <RegistrationForm
        fields={loaderData.fields}
        input={actionData && "input" in actionData ? actionData.input : input}
        errors={actionData && "errors" in actionData ? actionData.errors : {}}
        email={state.email}
      />
      {loaderData.submitted && loaderData.selling && (
        <TicketPicker
          tiers={loaderData.tiers}
          error={actionData && "checkoutError" in actionData ? actionData.checkoutError : null}
          coupon={actionData && "coupon" in actionData ? actionData.coupon : null}
          couponError={actionData && "couponError" in actionData ? actionData.couponError : null}
          cancelled={loaderData.cancelled}
        />
      )}
    </main>
  );
}

function RegistrationForm({
  fields,
  input,
  errors,
  email,
}: {
  fields: RegistrationField[];
  input: RegistrationInput;
  errors: RegistrationErrors;
  email: string | null;
}) {
  const navigation = useNavigation();
  const saving = navigation.state === "submitting";
  const hasErrors = Object.keys(errors).length > 0;

  return (
    <Form method="post" className="mt-6 grid gap-6" noValidate>
      {hasErrors && (
        <p role="alert" className="rounded border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          Some answers need fixing. They're marked below.
        </p>
      )}

      <RegistrationFields fields={fields} input={input} errors={errors} email={email} />

      <div>
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-[#1F5F68] px-4 py-2 font-medium text-white disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save and continue"}
        </button>
      </div>
    </Form>
  );
}

/**
 * The tiers, all giving the same access (REG-3), with what the member pays shown on each, and
 * the button that takes them to Stripe to pay that amount. Applying a coupon shows its prices
 * first; the server checks the code again at checkout.
 */
function TicketPicker({
  tiers,
  error,
  coupon,
  couponError,
  cancelled,
}: {
  tiers: Tier[];
  error: string | null;
  coupon: (Discount & { code: string }) | null;
  couponError: string | null;
  cancelled: boolean;
}) {
  const navigation = useNavigation();
  const [code, setCode] = useState(coupon?.code ?? "");
  // Editing the code after applying it goes back to full prices.
  const applied = coupon && normalizeCode(code) === coupon.code ? coupon : null;
  const price = (cents: number) => (cents === 0 ? "Free" : formatDollars(cents));
  const busy = navigation.state !== "idle";
  const going = navigation.state !== "idle" && navigation.formData?.get("intent") === "checkout";
  return (
    <section id="ticket" aria-labelledby="ticket-heading" className="mt-10 scroll-mt-4 border-t border-[#C9DADC] pt-8 dark:border-[#24363B]">
      <h2 id="ticket-heading" className="text-2xl font-semibold">Choose your ticket</h2>
      <ul className="mt-3 grid max-w-[68ch] list-disc gap-1 pl-5">
        <li>Every ticket gives the same access. Pick what you can afford.</li>
        <li>Limicon aims to be financially accessible. If you can't pay, email <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a> for a discount code.</li>
        <li>If you'd like to give more than the highest tier, get in touch.</li>
        <li>Your card statement will show "Transdisciplinary Lead East York".</li>
      </ul>
      {cancelled && !error && (
        <p role="status" className="mt-4 rounded border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]">
          You left checkout before paying, so nothing was charged. Choose a ticket to try again.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">{error}</p>
      )}
      {tiers.length === 0 ? (
        <p className="mt-4">Tickets aren't priced yet. Check back soon.</p>
      ) : (
        <Form method="post" preventScrollReset className="mt-5 grid gap-4">
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Ticket</legend>
            {tiers.map((tier, i) => (
              <label
                key={tier.id}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#C9DADC] p-4 has-[:checked]:border-[#1F5F68] has-[:checked]:ring-2 has-[:checked]:ring-[#1F5F68] dark:border-[#24363B]"
              >
                <input type="radio" name="tierId" value={tier.id} defaultChecked={i === 0} required className="size-4" />
                <span className="flex-1 font-medium">{tier.name}</span>
                <span className="text-right text-lg font-semibold tabular-nums">
                  {applied && discountedPrice(tier.priceCents, applied) !== tier.priceCents && (
                    <>
                      <span className="sr-only">Was </span>
                      <s className="mr-2 text-base font-normal opacity-70">{price(tier.priceCents)}</s>
                      <span className="sr-only">now </span>
                    </>
                  )}
                  {price(discountedPrice(tier.priceCents, applied))}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="max-w-md">
            <label htmlFor="coupon" className="block font-medium">Coupon code <span className="font-normal">(optional)</span></label>
            <div className="mt-1 flex gap-2">
              <input
                id="coupon"
                name="coupon"
                type="text"
                maxLength={60}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="w-full min-w-0 rounded border border-[#9DB5B9] bg-white px-3 py-2 uppercase aria-[invalid=true]:border-[#B3261E] dark:border-[#3A5359] dark:bg-[#0F1C1E]"
                {...(couponError ? { "aria-invalid": true, "aria-describedby": "coupon-error" } : {})}
              />
              {/* First in the form, so pressing Enter in the box applies the code rather than checking out. */}
              <button type="submit" name="intent" value="coupon" disabled={busy} className="rounded border border-[#1F5F68] px-4 py-2 font-medium disabled:opacity-60 dark:border-[#8CC7D3]">
                Apply
              </button>
            </div>
            {couponError && (
              <p id="coupon-error" role="alert" className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{couponError}</p>
            )}
            <p role="status" className="mt-1 text-sm font-medium">
              {applied && `${applied.code} applied: ${describeDiscount(applied)}.`}
            </p>
          </div>
          <div>
            <button
              type="submit"
              name="intent"
              value="checkout"
              disabled={busy}
              className="rounded bg-[#1F5F68] px-4 py-2 font-medium text-white disabled:opacity-60"
            >
              {going ? "Opening checkout…" : "Continue to payment"}
            </button>
            <p className="mt-2 text-sm opacity-80">If there's anything to pay, you'll pay on Stripe's secure page, then come back here.</p>
          </div>
        </Form>
      )}
    </section>
  );
}
