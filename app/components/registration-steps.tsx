import { useEffect, useState } from "react";
import { Form, Link, useNavigation } from "react-router";

import { formatDollars } from "~/lib/admin-forms";
import { describeDiscount, discountedPrice, normalizeCode, type Discount } from "~/lib/discount-codes";
import { PAYMENT_ACCOUNT_NAME, ticketLabel } from "~/lib/tickets";

export type Tier = { id: number; name: string; priceCents: number };

const STEPS = [
  { id: "email", label: "Email" },
  { id: "contact", label: "Details and ticket" },
  { id: "questions", label: "Questions" },
  { id: "payment", label: "Payment" },
  { id: "profile", label: "Profile" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

const price = (cents: number) => (cents === 0 ? "Free" : formatDollars(cents));
const primary = "rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white disabled:opacity-60";
const problem = "rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]";
const note = "rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]";

/**
 * Where the registrant is. `reached` is the first step left to do: the ticket steps up to it
 * link back, so they can change what they entered. `comp` leaves out the ticket and payment.
 * In the tunnel the steps are lit bubbles along the bottom, and each pops as it's done.
 */
export function RegistrationProgressBar({ current, reached, comp = false }: { current: StepId; reached: StepId; comp?: boolean }) {
  const steps = comp
    ? STEPS.filter((step) => step.id !== "payment").map((step) => (step.id === "contact" ? { ...step, label: "Details" } : step))
    : STEPS;
  const index = (id: StepId) => steps.findIndex((step) => step.id === id);
  const popping = usePopping(index(reached));
  return (
    <nav aria-label="Registration steps" className="lc-pearls">
      <ol>
        {steps.map((step, i) => {
          const here = step.id === current;
          const done = i < index(reached);
          const opens = !here && (step.id === "contact" || step.id === "questions" || step.id === "payment") && i <= index(reached) && reached !== "profile";
          const text = (
            <>
              <i aria-hidden="true">{done && <b>✓</b>}</i>
              <span>{step.label}</span>
              {done && <span className="sr-only"> (done)</span>}
            </>
          );
          return (
            <li key={step.id} aria-current={here ? "step" : undefined} className={here ? "lc-now" : done ? `lc-done${i >= popping ? " lc-pop" : ""}` : undefined}>
              {opens ? <Link to={`/tickets?step=${step.id}`} preventScrollReset>{text}</Link> : text}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

const POPPED = "lc-registration-popped";

/**
 * The first step whose bubble should pop now: one done since this tab last showed the steps. The
 * tab remembers how many it has popped, since some steps end on another site or page (the sign-in
 * email, Stripe), and so that a reload or going back to change something doesn't pop them again.
 */
function usePopping(done: number): number {
  const [from, setFrom] = useState(Infinity);
  useEffect(() => {
    let popped = 0;
    try {
      popped = Number(sessionStorage.getItem(POPPED)) || 0;
      sessionStorage.setItem(POPPED, String(done));
    } catch {
      // Private browsing can refuse storage: every finished step pops.
    }
    if (done > popped) setFrom(popped);
  }, [done]);
  return from;
}

/**
 * The tiers, all giving the same access (REG-3), under the REG-4 text. It's part of the contact
 * details' form, so one button saves both.
 */
export function TicketChoices({ tiers, chosen, error }: { tiers: Tier[]; chosen: number | null; error?: string }) {
  return (
    <section id="ticket" aria-labelledby="ticket-heading" className="scroll-mt-4">
      <h2 id="ticket-heading" className="text-2xl font-semibold">Choose your ticket</h2>
      <ul className="mt-3 grid max-w-[68ch] list-disc gap-1 pl-5">
        <li>Every ticket gives the same access. Pick what you can afford.</li>
        <li>
          Limicon aims to be financially accessible. If you can't pay, email{" "}
          <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a> for a discount code. You can enter
          it before you pay.
        </li>
        <li>If you'd like to give more than the highest tier, get in touch.</li>
        <li>Your card statement will show "Transdisciplinary Lead East York".</li>
      </ul>
      {tiers.length === 0 ? (
        <p className="mt-4">Tickets aren't priced yet. You can carry on, and choose one once they are.</p>
      ) : (
        <fieldset className="mt-5 grid gap-3 sm:grid-cols-2" aria-describedby={error ? "tierId-error" : undefined}>
          <legend className="sr-only">Ticket</legend>
          {tiers.map((tier) => (
            <label
              key={tier.id}
              className="flex cursor-pointer items-center gap-3 rounded-lg border border-brand-c9dadc p-4 has-[:checked]:border-brand-1f5f68 has-[:checked]:ring-2 has-[:checked]:ring-brand-1f5f68 dark:border-brand-24363b"
            >
              <input type="radio" name="tierId" value={tier.id} defaultChecked={tier.id === chosen} required className="size-4" />
              <span className="flex-1 font-medium">{tier.name}</span>
              <span className="text-lg font-semibold tabular-nums">{price(tier.priceCents)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {error && <p id="tierId-error" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{error}</p>}
    </section>
  );
}

/**
 * What the registrant is about to pay for, with a coupon code box, and the button that takes them
 * to Stripe. Applying a coupon shows its price first; the server checks the code again at
 * checkout.
 */
export function Payment({
  tier,
  selling,
  error,
  coupon,
  couponError,
  cancelled,
  processing,
}: {
  tier: Tier | null;
  selling: boolean;
  error: string | null;
  coupon: (Discount & { code: string }) | null;
  couponError: string | null;
  cancelled: boolean;
  /** They came back from Stripe, and the payment hasn't cleared yet. */
  processing: boolean;
}) {
  const navigation = useNavigation();
  const [code, setCode] = useState(coupon?.code ?? "");
  // Editing the code after applying it goes back to the full price.
  const applied = coupon && normalizeCode(code) === coupon.code ? coupon : null;
  const busy = navigation.state !== "idle";
  const going = busy && navigation.formData?.get("intent") === "checkout";
  const total = tier ? discountedPrice(tier.priceCents, applied) : 0;

  return (
    <section aria-labelledby="payment-heading" className="mt-6">
      <h2 id="payment-heading" className="text-2xl font-semibold">Payment</h2>
      {processing && !error && (
        <p role="status" className={`mt-4 ${note}`}>
          Your payment is still processing, so there's no need to pay again. You'll be registered as soon as it clears.
          If you don't hear from us, email <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a>.
        </p>
      )}
      {cancelled && !error && (
        <p role="status" className={`mt-4 ${note}`}>
          You left checkout before paying, so nothing was charged. You can try again when you're ready.
        </p>
      )}
      {error && <p role="alert" className={`mt-4 ${problem}`}>{error}</p>}
      {!tier ? (
        <p className="mt-4">Your answers are saved. Tickets aren't priced yet. Once they are, come back here to choose one and pay.</p>
      ) : (
        <>
          <div className="mt-4 flex max-w-md items-center justify-between gap-3 rounded-lg border border-brand-c9dadc p-4 dark:border-brand-24363b">
            <span>
              <span className="block font-medium">{ticketLabel(tier.name)}</span>
              <Link to="/tickets?step=contact#ticket" className="text-sm underline">Change your ticket</Link>
            </span>
            <span className="text-right text-lg font-semibold tabular-nums">
              {total !== tier.priceCents && (
                <>
                  <span className="sr-only">Was </span>
                  <s className="mr-2 text-base font-normal opacity-70">{price(tier.priceCents)}</s>
                  <span className="sr-only">now </span>
                </>
              )}
              {price(total)}
            </span>
          </div>
          {!selling ? (
            <p role="status" className="mt-4">
              Your answers are saved. Ticket sales aren't open yet. Once they are, come back here to pay.
            </p>
          ) : !processing && (
            <Form method="post" preventScrollReset className="mt-5 grid gap-4">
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
                    className="w-full min-w-0 rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 uppercase aria-[invalid=true]:border-[#B3261E] dark:border-brand-3a5359 dark:bg-brand-0f1c1e"
                    {...(couponError ? { "aria-invalid": true, "aria-describedby": "coupon-error" } : {})}
                  />
                  {/* First in the form, so pressing Enter in the box applies the code rather than checking out. */}
                  <button type="submit" name="intent" value="coupon" disabled={busy} className="rounded-lg border border-brand-1f5f68 px-4 py-2 font-medium disabled:opacity-60 dark:border-brand-8cc7d3">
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
                <button type="submit" name="intent" value="checkout" disabled={busy} className={primary}>
                  {total === 0 ? (going ? "Finishing…" : "Complete registration") : going ? "Opening checkout…" : "Continue to payment"}
                </button>
                {total > 0 && (
                  <p className="mt-2 max-w-md text-sm opacity-80">
                    You'll pay on Stripe's secure page, then come back here. Limicon takes payments through{" "}
                    {PAYMENT_ACCOUNT_NAME}'s Stripe account, so you'll see that name on Stripe's page and your receipt.
                  </p>
                )}
              </div>
            </Form>
          )}
        </>
      )}
    </section>
  );
}
