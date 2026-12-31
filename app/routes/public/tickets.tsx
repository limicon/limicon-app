import { useEffect, type ComponentProps } from "react";
import { data, redirect, useNavigate } from "react-router";

import { servicesContext, type RequestServices } from "~/context";
import { AlreadyRegisteredPage, AnswersForm, ClosedPage, ConnectPage, ReturningPage, StartPage, ThankYouPage } from "~/components/registration-pages";
import { Payment, RegistrationProgressBar, TicketChoices, type Tier } from "~/components/registration-steps";
import { TunnelPage } from "~/components/tunnel-scene";
import { useTrackChange } from "~/components/use-analytics";
import {
  checkRegistrationForm,
  nextStep,
  readRegistrationForm,
  REGISTRATION_STEPS,
  splitFields,
  stepToShow,
  type RegistrationErrors,
  type RegistrationField,
  type RegistrationValues,
} from "~/lib/registration-form";
import { refusedFields } from "~/lib/analytics";
import { listTiers } from "~/lib/admin.server";
import { attachCheckoutSession, closeEarlierCheckout, completeCheckout, completeOrder, startOrder, type Buyer } from "~/lib/checkout.server";
import { normalizeCode } from "~/lib/discount-codes";
import { describeError } from "~/lib/log-error";
import { findUsableCode, LIMITED_CHECKOUT_MINUTES, type UsableCode } from "~/lib/discount-codes.server";
import {
  claimGuest,
  getGuest,
  guestCookie,
  guestInput,
  guestSecret,
  readGuestCookie,
  saveGuest,
  secretForCheckout,
  setGuestEmail,
  startGuestGoogle,
  type Guest,
  type GuestStep,
} from "~/lib/guest-registration.server";
import {
  getEarlierContact,
  getProgress,
  getRegistration,
  getRegistrationFields,
  hasReturningMembers,
  hasTicket,
  isRegistrationOpen,
  markQuestionsSaved,
  saveRegistration,
  saveTierChoice,
  startRegistration,
} from "~/lib/registration.server";
import { fillIn, mayEditRegistration, registrationEditor, wordingOf, type PreviewStep } from "~/lib/registration-wording";
import { getRegistrationWording } from "~/lib/registration-wording.server";
import { queueRegistrationNudge } from "~/lib/email-outbox.server";
import { signInWithCode, startSignIn } from "~/lib/sign-in.server";
import { ARRIVED } from "~/lib/tunnel";
import { normalizeEmail } from "~/lib/validation";
import { finishCompQuestions } from "~/lib/welcome.server";
import { createCheckoutSession, retrieveCheckoutSession } from "~/lib/stripe.server";
import type { Route } from "./+types/tickets";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Register · Limicon" }];
}

/**
 * Where a visitor stands with registration for the current edition, from their first look to holding
 * a ticket. Nobody needs an account to register: until they verify an email, after paying, what
 * they've saved belongs to this browser (`guest`, guest-registration.server.ts). Admins can open the
 * form while registration is closed, to try it out. So can comp ticket holders, who already have a
 * ticket and go through every step but paying (`comp`).
 */
async function registrationState(context: Route.LoaderArgs["context"], request: Request) {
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
  const guest = await getGuest(db, readGuestCookie(request.headers.get("Cookie")), edition.id);
  // They've paid, here or on another device, and only have an email to connect. An account they've
  // signed in to meanwhile can take the ticket, but only when they say so: the browser may be shared.
  if (guest?.finished === "paid") return { stage: "connect" as const, year, guest, email: viewer?.email ?? null, userId: viewer?.userId ?? null };
  const open = await isRegistrationOpen(db, edition.id);
  if (!open && !isAdmin && !comp) return { stage: "closed" as const, year };
  const who = viewer ? { userId: viewer.userId, guest: null, email: viewer.email } : { userId: null, guest, email: null };
  return { stage: "form" as const, year, open, comp, editionId: edition.id, ...who };
}
type FormState = Extract<Awaited<ReturnType<typeof registrationState>>, { stage: "form" }>;

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  // The emailed link for someone who paid and left: this browser takes over their registration.
  const finish = guestSecret(query.get("finish"));
  if (query.has("finish")) throw redirect("/tickets", { headers: finish ? { "Set-Cookie": guestCookie(finish) } : {} });
  // Back from Stripe Checkout: complete the order now rather than wait for the webhook.
  const sessionId = query.get("session");
  if (sessionId && services.settings.stripeSecretKey) {
    const session = await retrieveCheckoutSession(services.settings.stripeSecretKey, sessionId).catch(() => null);
    const result = session ? await completeCheckout(services.db(), session) : null;
    if (result === "has-ticket") {
      // They got a ticket another way while paying: say so, rather than thank them for buying.
      console.warn("Paid order for someone who already holds a ticket", sessionId);
      throw redirect("/tickets?paid=again");
    }
    // Paying may have opened another browser on the way, such as from an app's own to the phone's.
    const secret = session ? await secretForCheckout(services.db(), session.id) : null;
    throw redirect(session?.status === "complete" ? "/tickets?paid=1" : "/tickets", { headers: secret ? { "Set-Cookie": guestCookie(secret) } : {} });
  }
  const state = await registrationState(context, request);
  const paid = query.get("paid");
  const canEdit = mayEditRegistration(await services.privileges());
  const wording = await getRegistrationWording(services.db());
  const base = { paid, canEdit, googleEnabled: services.settings.googleSignInEnabled, look: "tunnel" as const };

  const connect = (email: string | null, guest: Guest, year: number) => ({
    ...base,
    state: { stage: "connect" as const, year, free: guest.finished === "free", email, asked: guest.email },
    form: null,
    wording: wordingOf(wording, "connect"),
  });
  if (state.stage === "connect") return connect(state.email, state.guest, state.year);
  if (state.stage !== "form") return { ...base, state, form: null, wording: wordingOf(wording, "start", "contact", "thanks") };
  // Nothing to pay, so verifying an email is all that's left, unless they go back to change something.
  if (state.guest?.finished === "free" && !query.has("step")) return connect(null, state.guest, state.year);

  const { fields, saved, progress, tiers, next } = await savedRegistration(services.db(), state);
  if (state.comp && next === "payment") {
    // Nothing to pay. This also covers someone given their ticket after answering everything.
    await finishCompQuestions(services.db(), state.userId!, state.editionId);
    throw redirect(paid === "again" ? "/tickets?paid=again" : "/tickets?paid=free");
  }
  // Signing in first, for someone who has an account: from the question below, or the first page's link.
  const returning = query.has("returning");
  // Once there's an earlier Limicon to fill details in from, ask before someone types them all again.
  if (!state.userId && (returning || (!progress && !query.has("new") && (await hasReturningMembers(services.db(), state.editionId))))) {
    return { ...base, state: { stage: "start" as const, year: state.year, returning }, form: null, wording: wordingOf(wording, "start", "contact") };
  }
  const step = stepToShow(query.get("step"), next);
  if (state.userId && !progress && state.open && !state.comp) {
    // Registering goes on if the email can't be queued.
    await queueRegistrationNudge(services.db(), { userId: state.userId, editionId: state.editionId })
      .catch((error) => console.error({ message: "Couldn't queue the unfinished registration email", error: describeError(error) }));
  }
  // Someone who's registered before starts from the details they gave last time.
  const earlier = state.userId && !progress && step === "contact" ? await getEarlierContact(services.db(), state.userId, state.editionId, fields) : {};
  const prefilled = Object.entries(earlier).filter(([key]) => !saved.answers[key]);
  return {
    ...base,
    state: { stage: state.stage, year: state.year, open: state.open, comp: state.comp, email: state.email },
    wording: wordingOf(wording, "contact", "questions", "tickets", "payment"),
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
  };
}

/** Everything they've saved towards registering, and the first step left. */
async function savedRegistration(db: ReturnType<RequestServices["db"]>, { userId, guest, editionId, comp }: FormState) {
  const fields = await getRegistrationFields(db, editionId);
  const [saved, progress, allTiers] = await Promise.all([
    userId ? getRegistration(db, userId, editionId, fields) : guestInput(guest, fields),
    userId ? getProgress(db, userId, editionId) : (guest?.progress ?? null),
    listTiers(db, editionId),
  ]);
  // A comp ticket's holder has nothing to choose.
  const tiers: Tier[] = comp ? [] : allTiers.map(({ id, name, priceCents }) => ({ id, name, priceCents }));
  return { fields, saved, progress, tiers, next: nextStep({ fields, saved, progress, tierIds: tiers.map((t) => t.id) }) };
}

/** Saves a checked page, to the account or, before there is one, to this browser's registration. */
async function savePage(db: ReturnType<RequestServices["db"]>, state: FormState, values: RegistrationValues, fields: RegistrationField[], step: GuestStep): Promise<Response> {
  const { userId, guest, editionId } = state;
  if (!userId) {
    const secret = await saveGuest(db, { guest, editionId, values, fields, ...step });
    return redirect("/tickets", { headers: { "Set-Cookie": guestCookie(secret) } });
  }
  await saveRegistration(db, userId, editionId, values, fields);
  await startRegistration(db, userId, editionId);
  if (step.questionsSaved) await markQuestionsSaved(db, userId, editionId);
  if (step.tierId !== undefined) await saveTierChoice(db, userId, editionId, step.tierId);
  return redirect("/tickets");
}

export async function action({ request, context }: Route.ActionArgs) {
  const state = await registrationState(context, request);
  const services = context.get(servicesContext);
  const form = await request.formData();
  const intent = form.get("intent");
  const db = services.db();

  // Connecting an email once everything else is done, or signing in to start from saved details.
  const finished = state.stage === "connect" ? state.guest : state.stage === "form" && state.guest?.finished ? state.guest : null;
  if (!services.viewer && (state.stage === "connect" || state.stage === "form")) {
    if (intent === "code") return signInWithCode(request, form, services);
    if (intent === "email" || intent === "google") {
      const email = normalizeEmail(form.get("email"));
      if (finished && intent === "google") await startGuestGoogle(db, finished.id);
      if (finished && intent === "email" && email) await setGuestEmail(db, finished.id, email);
      return startSignIn(request, form, services.supabase, services.track);
    }
  }
  if (state.stage === "connect") {
    if (intent !== "connect" || !state.userId) throw redirect("/tickets");
    const claim = await claimGuest(db, state.guest.id, state.userId, { here: true });
    if (claim === "has-ticket") console.warn("Paid order for someone who already holds a ticket", state.userId);
    throw redirect(claim === "ticket" ? ARRIVED : claim === "has-ticket" ? "/tickets?paid=again" : "/tickets", { headers: { "Set-Cookie": guestCookie(null) } });
  }
  if (state.stage !== "form") throw redirect("/tickets");

  // Nobody who already has a comp ticket can be charged for another.
  if (state.comp && (intent === "coupon" || intent === "checkout")) throw redirect("/tickets");
  const registration = await savedRegistration(db, state);

  if (intent === "coupon" || intent === "checkout") {
    // Nobody pays before finishing the steps, agreements included.
    const buyer: Buyer | null = state.userId ? { userId: state.userId } : state.guest ? { guestId: state.guest.id } : null;
    if (!buyer || registration.next !== "payment") throw redirect("/tickets");
    if (intent === "checkout") return checkout(form, request, services, { ...state, buyer }, registration.progress?.tierId ?? null);
    const found = await readCoupon(form, db, { ...state, buyer });
    if (!found.ok) return data({ couponError: found.error }, { status: 400 });
    if (!found.coupon) return data({ couponError: "Enter a coupon code." }, { status: 400 });
    const { code, kind, value } = found.coupon;
    return { coupon: { code, kind, value } };
  }

  if (intent !== "contact" && intent !== "questions" && intent !== "tickets") throw redirect("/tickets");
  // The pages come in order, and a change to an earlier one may ask for more.
  if (REGISTRATION_STEPS.indexOf(intent) > REGISTRATION_STEPS.indexOf(registration.next)) throw redirect("/tickets");
  const fields = splitFields(registration.fields)[intent];
  const { firstName, lastName } = registration.saved;
  const typed = readRegistrationForm(form, fields);
  const input = intent === "contact" ? typed : { ...typed, firstName, lastName };
  const result = checkRegistrationForm(input, fields);
  const errors: RegistrationErrors = result.ok ? {} : result.errors;
  const tier = registration.tiers.find((t) => String(t.id) === form.get("tierId")) ?? null;
  if (intent === "tickets" && !tier && registration.tiers.length > 0) errors.tierId = "Choose a ticket.";
  if (!result.ok || errors.tierId) {
    services.track("form_rejected", { form: "registration", fields: refusedFields(errors) });
    return data({ input, errors, tierId: tier?.id ?? null }, { status: 400 });
  }
  // A tier chosen before getting a comp ticket stays, in case the comp is removed.
  const step: GuestStep =
    intent === "questions" ? { questionsSaved: true } : intent === "tickets" && !state.comp ? { tierId: tier?.id ?? null } : {};
  throw await savePage(db, state, result.values, fields, step);
}

/** The coupon code a buyer entered, if any, checked for use now. */
async function readCoupon(
  form: FormData,
  db: ReturnType<RequestServices["db"]>,
  state: { buyer: Buyer; editionId: number },
): Promise<{ ok: true; coupon: UsableCode | null } | { ok: false; error: string }> {
  const code = normalizeCode(form.get("coupon"));
  if (!code) return { ok: true, coupon: null };
  const found = await findUsableCode(db, { editionId: state.editionId, buyer: state.buyer, code });
  if (found === "invalid") return { ok: false, error: "That coupon code isn't valid. Check the spelling, or clear it to continue without one." };
  if (found === "used-up") return { ok: false, error: "That coupon code has no uses left right now. Clear it to continue without one." };
  return { ok: true, coupon: found };
}

/**
 * Starts paying for the chosen tier: records a pending order at the tier's price, less any
 * coupon, and sends the member to Stripe Checkout for that amount, once the page from any
 * earlier checkout is closed. With nothing to pay, a member's order completes at once.
 */
async function checkout(
  form: FormData,
  request: Request,
  services: RequestServices,
  state: { buyer: Buyer; editionId: number; year: number; email: string | null },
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
  const order = tierId !== null ? await startOrder(db, { editionId: state.editionId, buyer: state.buyer, tierId, discount: coupon }) : null;
  if (!order) return data({ checkoutError: "Choose a ticket." }, { status: 400 });
  if (order.amountCents === 0) {
    // Without an account, the order waits for an email to be verified, which then gives the ticket.
    if ("guestId" in state.buyer) throw redirect("/tickets");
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
  const { state, form, paid, wording, canEdit } = loaderData;
  const name = "year" in state && state.year ? `Limicon ${state.year}` : "Limicon";
  useTrackChange(form?.cancelled ? "cancelled" : null, "checkout_cancelled", {});
  const edit = (step: PreviewStep, version: string) => (canEdit ? registrationEditor("tickets", step, version) : null);
  const sign = {
    googleEnabled: loaderData.googleEnabled,
    sentTo: actionData && "sentTo" in actionData ? actionData.sentTo : null,
    error: actionData && "error" in actionData ? actionData.error : null,
  };

  if (state.stage === "registered" && paid && paid !== "again") return <ThankYou wording={wording} name={name} free={paid === "free"} edit={edit("thanks", paid === "free" ? "free" : "paid")} />;

  if (state.stage === "connect") {
    return (
      <TunnelPage step="connect" fromPayment={paid !== null} edit={edit("connect", sign.sentTo ? "sent" : state.email ? "signed-in" : state.free ? "free" : "paid")} progress={<RegistrationProgressBar current="connect" reached="connect" guest paid={!state.free} />}>
        <ConnectPage wording={wording} name={name} free={state.free} account={state.email} asked={state.asked} {...sign} />
      </TunnelPage>
    );
  }

  if (state.stage === "start") {
    return (
      <TunnelPage step="start" edit={edit("start", state.returning ? (sign.sentTo ? "sent" : "returning") : "new")}>
        {state.returning ? <ReturningPage wording={wording} name={name} {...sign} /> : <StartPage wording={wording} name={name} />}
      </TunnelPage>
    );
  }

  if (state.stage !== "form" || !form) {
    return (
      <TunnelPage
        step={state.stage === "registered" ? "connect" : "start"}
        edit={state.stage === "registered" ? edit("thanks", paid === "again" ? "again" : "already") : edit("start", "closed")}
      >
        {state.stage === "registered" ? <AlreadyRegisteredPage wording={wording} name={name} paidAgain={paid === "again"} /> : <ClosedPage wording={wording} name={name} />}
      </TunnelPage>
    );
  }

  const answered = actionData && "input" in actionData ? actionData : null;
  // The editor opens on the version of the step this admin is looking at.
  const version =
    form.step === "payment" ? (paid !== null ? "processing" : form.cancelled ? "cancelled" : !form.selling ? "not-selling" : "ready")
    : form.step === "contact" && form.prefilled ? "returning"
    : state.comp ? "comp" : "new";
  return (
    <TunnelPage
      step={form.step}
      edit={edit(form.step, version)}
      progress={<RegistrationProgressBar current={form.step} reached={form.next} comp={state.comp} guest={state.email === null} />}
    >
      <h1>{fillIn(wording.title!, { edition: name })}</h1>
      {!state.open && !state.comp && (
        <p className="mt-4 rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]">
          Registration is closed to the public. You can see this form because you're an admin.
        </p>
      )}
      {form.step === "payment" ? (
        <Payment
          wording={wording}
          tier={form.tiers.find((tier) => tier.id === form.tierId) ?? null}
          selling={form.selling}
          error={actionData && "checkoutError" in actionData ? actionData.checkoutError : null}
          coupon={actionData && "coupon" in actionData ? actionData.coupon : null}
          couponError={actionData && "couponError" in actionData ? actionData.couponError : null}
          cancelled={form.cancelled}
          processing={paid !== null}
          guest={state.email === null}
        />
      ) : (
        // Keyed by the step, so one page's boxes never carry over to the next.
        <AnswersForm
          key={form.step}
          wording={wording}
          step={form.step}
          fields={form.fields}
          input={answered?.input ?? form.input}
          errors={answered?.errors ?? {}}
          email={state.email}
          prefilled={form.prefilled}
          comp={state.comp}
        >
          {form.step === "tickets" && !state.comp && (
            <TicketChoices wording={wording} tiers={form.tiers} chosen={answered ? answered.tierId : form.tierId} missing={!!answered?.errors.tierId} />
          )}
        </AnswersForm>
      )}
    </TunnelPage>
  );
}

const THANK_YOU_MS = 5_000;

/**
 * Shown to someone with an account after paying, then goes on by itself to the welcome in the
 * Members area.
 */
function ThankYou({ edit, ...page }: ComponentProps<typeof ThankYouPage> & { edit: string | null }) {
  const navigate = useNavigate();
  useEffect(() => {
    const timer = window.setTimeout(() => void navigate(ARRIVED), THANK_YOU_MS);
    return () => window.clearTimeout(timer);
  }, [navigate]);
  return (
    <TunnelPage step="connect" edit={edit} fromPayment>
      <ThankYouPage {...page} />
    </TunnelPage>
  );
}
