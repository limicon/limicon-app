import { useEffect } from "react";
import { data, Form, Link, redirect, useNavigate, useNavigation } from "react-router";

import { servicesContext, type RequestServices } from "~/context";
import { RegistrationFields } from "~/components/registration-fields";
import { Payment, RegistrationProgressBar, TicketChoices, type Tier } from "~/components/registration-steps";
import { SignInForm } from "~/components/sign-in-form";
import { TunnelPage } from "~/components/tunnel-scene";
import { useTrackChange } from "~/components/use-analytics";
import {
  checkRegistrationForm,
  nextStep,
  readRegistrationForm,
  splitFields,
  stepToShow,
  type RegistrationErrors,
  type RegistrationField,
  type RegistrationInput,
} from "~/lib/registration-form";
import { refusedFields } from "~/lib/analytics";
import { listTiers } from "~/lib/admin.server";
import { attachCheckoutSession, closeEarlierCheckout, completeCheckout, completeOrder, startOrder } from "~/lib/checkout.server";
import { normalizeCode } from "~/lib/discount-codes";
import { describeError } from "~/lib/log-error";
import { findUsableCode, LIMITED_CHECKOUT_MINUTES, type UsableCode } from "~/lib/discount-codes.server";
import {
  getEarlierContact,
  getProgress,
  getRegistration,
  getRegistrationFields,
  hasTicket,
  isRegistrationOpen,
  markQuestionsSaved,
  saveRegistration,
  saveTierChoice,
} from "~/lib/registration.server";
import { queueRegistrationNudge } from "~/lib/email-outbox.server";
import { startSignIn } from "~/lib/sign-in.server";
import { finishCompQuestions } from "~/lib/welcome.server";
import { createCheckoutSession, retrieveCheckoutSession } from "~/lib/stripe.server";
import { PAYMENT_ACCOUNT_NAME } from "~/lib/tickets";
import type { Route } from "./+types/tickets";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Register · Limicon" }];
}

/**
 * Where a visitor stands with registration for the current edition, from no account to holding
 * a ticket. Admins can open the form while registration is closed, to try it out. So can comp
 * ticket holders, who already have a ticket and go through every step but paying (`comp`).
 */
async function registrationState(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  const { edition, isAdmin, status, mustRegister: comp } = await services.membership();
  // A ticket can't open a deactivated account.
  if (status === "deactivated") throw redirect("/members-only");
  if (!edition) return { stage: "no-edition" as const };
  const year = edition.year;
  const db = services.db();
  const { viewer } = services;
  // Before anything else, since registration may close while someone is paying at Stripe.
  if (viewer && !comp && (await hasTicket(db, viewer.userId, edition.id))) return { stage: "registered" as const, year };
  const open = await isRegistrationOpen(db, edition.id);
  if (!open && !isAdmin && !comp) return { stage: "closed" as const, year };
  if (!viewer) return { stage: "signed-out" as const, year };
  return { stage: "form" as const, year, open, comp, userId: viewer.userId, editionId: edition.id, email: viewer.email };
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  // Back from Stripe Checkout: complete the order now rather than wait for the webhook.
  const sessionId = query.get("session");
  if (sessionId && services.settings.stripeSecretKey && services.viewer) {
    const session = await retrieveCheckoutSession(services.settings.stripeSecretKey, sessionId).catch(() => null);
    const result = session ? await completeCheckout(services.db(), session) : null;
    if (result === "has-ticket") {
      // They got a ticket another way while paying: say so, rather than thank them for buying.
      console.warn("Paid order for someone who already holds a ticket", sessionId);
      throw redirect("/tickets?paid=again");
    }
    throw redirect(session?.status === "complete" ? "/tickets?paid=1" : "/tickets");
  }
  const state = await registrationState(context);
  const paid = query.get("paid");
  if (state.stage !== "form") {
    return { state, paid, googleEnabled: services.settings.googleSignInEnabled, form: null, look: "tunnel" as const };
  }
  const { fields, saved, progress, tiers, next } = await savedRegistration(services.db(), state);
  if (state.comp && next === "payment") {
    // Nothing to pay. This also covers someone given their ticket after answering everything.
    await finishCompQuestions(services.db(), state.userId, state.editionId);
    throw redirect("/tickets?paid=free");
  }
  const step = stepToShow(query.get("step"), next);
  if (!progress && state.open && !state.comp) {
    // Registering goes on if the email can't be queued.
    await queueRegistrationNudge(services.db(), state).catch((error) => console.error({ message: "Couldn't queue the unfinished registration email", error: describeError(error) }));
  }
  // Someone who's registered before starts from the details they gave last time.
  const earlier = !progress && step === "contact" ? await getEarlierContact(services.db(), state.userId, state.editionId, fields) : {};
  const prefilled = Object.entries(earlier).filter(([key]) => !saved.answers[key]);
  return {
    state: { stage: state.stage, year: state.year, open: state.open, comp: state.comp, email: state.email },
    paid,
    googleEnabled: false,
    form: {
      step,
      next,
      fields: step === "payment" ? [] : splitFields(fields)[step],
      input: { ...saved, answers: { ...saved.answers, ...Object.fromEntries(prefilled) } },
      prefilled: prefilled.length > 0,
      tiers,
      tierId: progress?.tierId ?? null,
      selling: services.settings.stripeSecretKey !== null,
      cancelled: query.has("cancelled"),
    },
    look: "tunnel" as const,
  };
}

/** Everything the signed-in member has saved towards registering, and the first step left. */
async function savedRegistration(
  db: ReturnType<RequestServices["db"]>,
  { userId, editionId, comp }: { userId: string; editionId: number; comp: boolean },
) {
  const fields = await getRegistrationFields(db, editionId);
  const [saved, progress, allTiers] = await Promise.all([
    getRegistration(db, userId, editionId, fields),
    getProgress(db, userId, editionId),
    listTiers(db, editionId),
  ]);
  // A comp ticket's holder has nothing to choose.
  const tiers: Tier[] = comp ? [] : allTiers.map(({ id, name, priceCents }) => ({ id, name, priceCents }));
  return { fields, saved, progress, tiers, next: nextStep({ fields, saved, progress, tierIds: tiers.map((t) => t.id) }) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const state = await registrationState(context);
  const services = context.get(servicesContext);
  const form = await request.formData();
  const intent = form.get("intent");
  if (state.stage === "signed-out" && (intent === "email" || intent === "google")) {
    return startSignIn(request, form, services.supabase, services.track);
  }
  if (state.stage !== "form") throw redirect("/tickets");
  const db = services.db();

  // Nobody who already has a comp ticket can be charged for another.
  if (state.comp && (intent === "coupon" || intent === "checkout")) throw redirect("/tickets");

  if (intent === "coupon") {
    const found = await readCoupon(form, db, state);
    if (!found.ok) return data({ couponError: found.error }, { status: 400 });
    if (!found.coupon) return data({ couponError: "Enter a coupon code." }, { status: 400 });
    const { code, kind, value } = found.coupon;
    return { coupon: { code, kind, value } };
  }

  const registration = await savedRegistration(db, state);
  const { contact, questions } = splitFields(registration.fields);

  if (intent === "contact") {
    const input = readRegistrationForm(form, contact);
    const result = checkRegistrationForm(input, contact);
    const errors: RegistrationErrors = result.ok ? {} : result.errors;
    const tier = registration.tiers.find((t) => String(t.id) === form.get("tierId")) ?? null;
    if (!tier && registration.tiers.length > 0) errors.tierId = "Choose a ticket.";
    if (!result.ok || errors.tierId) {
      services.track("form_rejected", { form: "registration", fields: refusedFields(errors) });
      return data({ input, errors, tierId: tier?.id ?? null }, { status: 400 });
    }
    await saveRegistration(db, state.userId, state.editionId, result.values, contact);
    // A tier chosen before getting a comp ticket stays, in case the comp is removed.
    const tierId = state.comp ? (registration.progress?.tierId ?? null) : (tier?.id ?? null);
    await saveTierChoice(db, state.userId, state.editionId, tierId);
    throw redirect("/tickets");
  }

  if (intent === "questions") {
    // The contact details come first, and a change to them may ask for more.
    if (registration.next === "contact") throw redirect("/tickets");
    const { firstName, lastName } = registration.saved;
    const input = { ...readRegistrationForm(form, questions), firstName, lastName };
    const result = checkRegistrationForm(input, questions);
    if (!result.ok) {
      services.track("form_rejected", { form: "registration", fields: refusedFields(result.errors) });
      return data({ input, errors: result.errors, tierId: null }, { status: 400 });
    }
    await saveRegistration(db, state.userId, state.editionId, result.values, questions);
    await markQuestionsSaved(db, state.userId, state.editionId);
    throw redirect("/tickets");
  }

  if (intent === "checkout") {
    // Nobody pays before finishing the steps, agreements included.
    if (registration.next !== "payment") throw redirect("/tickets");
    return checkout(form, request, services, state, registration.progress?.tierId ?? null);
  }
  throw redirect("/tickets");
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
  tierId: number | null,
) {
  const { settings } = services;
  const db = services.db();
  if (!settings.stripeSecretKey) return data({ checkoutError: "Ticket sales aren't open yet." }, { status: 409 });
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
  const order = tierId !== null ? await startOrder(db, { editionId: state.editionId, userId: state.userId, tierId, discount: coupon }) : null;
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
    cancelUrl: `${origin}/tickets?cancelled=1`,
    // Closes before the buyer's hold on a limited coupon ends.
    expiresAt: coupon?.limited ? new Date(Date.now() + LIMITED_CHECKOUT_MINUTES * 60_000) : undefined,
  }).catch((error) => {
    console.error({ message: "Couldn't open a checkout page", error: describeError(error) });
    return null;
  });
  if (session) await attachCheckoutSession(db, order.orderId, session.id);
  // The 502 also takes back the order.
  if (!session?.url) services.track("checkout_failed", { tier: tierId });
  if (!session?.url) return data({ checkoutError: "Stripe didn't open a checkout page. Try again in a moment." }, { status: 502 });
  throw redirect(session.url, 303);
}

export default function Tickets({ loaderData, actionData }: Route.ComponentProps) {
  const { state, form, paid } = loaderData;
  const name = "year" in state && state.year ? `Limicon ${state.year}` : "Limicon";
  useTrackChange(form?.cancelled ? "cancelled" : null, "checkout_cancelled", {});

  if (state.stage === "registered" && paid && paid !== "again") return <ThankYou name={name} free={paid === "free"} />;

  if (state.stage !== "form" || !form) {
    const sentTo = actionData && "sentTo" in actionData ? actionData.sentTo : null;
    return (
      <TunnelPage
        step={state.stage === "registered" ? "profile" : "email"}
        progress={state.stage === "signed-out" && <RegistrationProgressBar current="email" reached="email" />}
      >
        <h1>{sentTo ? "Check Your Email" : state.stage === "registered" ? "You're Registered" : `Register for ${name}`}</h1>
        {state.stage === "registered" ? (
          <AlreadyRegistered name={name} paidAgain={paid === "again"} />
        ) : state.stage === "signed-out" ? (
          <>
            {sentTo ? (
              <p role="status" className="mt-6">
                We sent a link to <strong>{sentTo}</strong>. Open it to confirm your email and carry on
                registering.
              </p>
            ) : (
              <>
                <p className="mt-6">
                  Enter your email, and we'll send you a link to confirm it's yours. If you've been to Limicon before, use
                  the same email as last time. If you've already started registering, this takes you back to where you
                  left off.
                </p>
                <SignInForm
                  googleEnabled={loaderData.googleEnabled}
                  error={actionData && "error" in actionData ? actionData.error : null}
                  submitLabel="Email me a link"
                />
              </>
            )}
          </>
        ) : (
          <p className="mt-4">
            Registration isn't open yet. Once it is, this is where you'll register and choose a ticket.
          </p>
        )}
      </TunnelPage>
    );
  }

  const answered = actionData && "input" in actionData ? actionData : null;
  return (
    <TunnelPage step={form.step} progress={<RegistrationProgressBar current={form.step} reached={form.next} comp={state.comp} />}>
      <h1>Register for {name}</h1>
      {!state.open && !state.comp && (
        <p className="mt-4 rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]">
          Registration is closed to the public. You can see this form because you're an admin.
        </p>
      )}
      {form.step === "payment" ? (
        <Payment
          tier={form.tiers.find((tier) => tier.id === form.tierId) ?? null}
          selling={form.selling}
          error={actionData && "checkoutError" in actionData ? actionData.checkoutError : null}
          coupon={actionData && "coupon" in actionData ? actionData.coupon : null}
          couponError={actionData && "couponError" in actionData ? actionData.couponError : null}
          cancelled={form.cancelled}
          processing={paid !== null}
        />
      ) : (
        // Keyed by the step, so one page's boxes never carry over to the next.
        <AnswersForm
          key={form.step}
          step={form.step}
          fields={form.fields}
          input={answered?.input ?? form.input}
          errors={answered?.errors ?? {}}
          email={state.email}
          prefilled={form.prefilled}
          comp={state.comp}
        >
          {form.step === "contact" && !state.comp && (
            <TicketChoices tiers={form.tiers} chosen={answered ? answered.tierId : form.tierId} error={answered?.errors.tierId} />
          )}
        </AnswersForm>
      )}
    </TunnelPage>
  );
}

/** One page of the registration form. `children` go after its fields. */
function AnswersForm({
  step,
  fields,
  input,
  errors,
  email,
  prefilled,
  comp,
  children,
}: {
  step: "contact" | "questions";
  fields: RegistrationField[];
  input: RegistrationInput;
  errors: RegistrationErrors;
  email: string | null;
  prefilled: boolean;
  comp: boolean;
  children: React.ReactNode;
}) {
  const saving = useNavigation().state !== "idle";
  return (
    <Form method="post" className="mt-6 grid gap-6" noValidate>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          Some answers need fixing. They're marked below.
        </p>
      ) : prefilled ? (
        <p role="status" className="rounded-lg border border-[#4C8C5A] bg-[#EAF5EC] p-3 dark:bg-[#17301C]">
          <strong>Welcome back!</strong> We've filled in your details from last time. Is anything out of date? Update it
          here. If not, {comp ? "just continue. Your ticket is free, so there's nothing to pay." : "just choose your ticket and continue."}
        </p>
      ) : (
        <p className="max-w-[68ch]">
          {step === "questions"
            ? `Tell us what you hope for from Limicon, and read and accept the agreements. ${comp ? "Your profile" : "Payment"} comes next.`
            : comp
              ? "You have a free ticket, so there's nothing to pay. Before you go into the Members area, tell us how to reach you. Next, you'll answer a few questions and accept the agreements."
              : "Tell us how to reach you, and choose your ticket. You'll pay in a later step."}
        </p>
      )}

      <RegistrationFields fields={fields} input={input} errors={errors} email={email} withName={step === "contact"} />
      {children}

      <div>
        <button
          type="submit"
          name="intent"
          value={step}
          disabled={saving}
          className="rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save and continue"}
        </button>
      </div>
    </Form>
  );
}

/**
 * For someone who already holds a ticket: there's nothing more to buy, so the page never offers
 * to pay. `paidAgain` is for the rare payment made anyway, such as a comp ticket given while they
 * were paying at Stripe; that order stays pending, and they ask the team for a refund.
 */
function AlreadyRegistered({ name, paidAgain }: { name: string; paidAgain: boolean }) {
  return (
    <div role="status" className="mt-6 grid gap-3 rounded-lg border border-[#4C8C5A] bg-[#EAF5EC] p-4 dark:bg-[#17301C]">
      <p className="font-semibold">You already have a ticket for {name}.</p>
      {paidAgain ? (
        <p>
          You were just charged for a second one, which you don't need. Email{" "}
          <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a> and we'll refund it.
        </p>
      ) : (
        <p>There's nothing more to buy. Everything is in the Members area.</p>
      )}
      <p>
        <Link to="/members" className="inline-block rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white">Go to the Members area</Link>
      </p>
    </div>
  );
}

const THANK_YOU_MS = 5_000;

/**
 * Shown after paying, then goes on to the Members area by itself. Its layout opens whichever step
 * is left there, starting with the profile.
 */
function ThankYou({ name, free }: { name: string; free: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    const timer = window.setTimeout(() => void navigate("/members"), THANK_YOU_MS);
    return () => window.clearTimeout(timer);
  }, [navigate]);
  return (
    <TunnelPage step="profile" fadeToExit progress={<RegistrationProgressBar current="profile" reached="profile" />}>
      <h1>Thank You!</h1>
      <div role="status" className="mt-6 grid gap-3">
        <p>
          You're registered for {name}. {free ? "There was nothing to pay." : `Your ticket is paid, and Stripe will email your receipt from ${PAYMENT_ACCOUNT_NAME}.`}
        </p>
        <p>Next, set up your profile. We'll take you there in a few seconds.</p>
      </div>
      <p className="mt-6">
        <Link to="/members" className="rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white">Continue now</Link>
      </p>
    </TunnelPage>
  );
}
