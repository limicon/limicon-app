import { useEffect, useState } from "react";
import { Form, Link, useNavigation } from "react-router";

import { formatDollars } from "~/lib/admin-forms";
import { describeDiscount, discountedPrice, normalizeCode, type Discount } from "~/lib/discount-codes";
import { Words } from "~/components/words";
import type { RegistrationWording } from "~/lib/registration-wording";
import { ticketLabel } from "~/lib/tickets";

export type Tier = { id: number; name: string; priceCents: number };

const STEPS = [
  { id: "contact", label: "Contact info" },
  { id: "questions", label: "Questions" },
  { id: "tickets", label: "Tickets" },
  { id: "payment", label: "Payment" },
  { id: "connect", label: "Connect your email" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

const price = (cents: number) => (cents === 0 ? "Free" : formatDollars(cents));
const primary = "rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white disabled:opacity-60";
const problem = "rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]";
const note = "rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-3 dark:bg-[#3A3214]";

/**
 * Where the registrant is. `reached` is the first step left to do: the ticket steps up to it
 * link back, so they can change what they entered, until they've paid (`paid`). `comp` leaves out
 * choosing a ticket and paying. Only someone without an account (`guest`) has an email to connect.
 * In the tunnel the steps are lit bubbles along the bottom, and each pops as it's done.
 */
export function RegistrationProgressBar({ current, reached, comp = false, guest = false, paid = false, onStep }: {
  current: StepId;
  reached: StepId;
  comp?: boolean;
  guest?: boolean;
  paid?: boolean;
  /** In the console's preview, every step is a button that opens it. */
  onStep?: (step: StepId) => void;
}) {
  const steps = STEPS.filter((step) => (step.id === "connect" ? guest : step.id === "payment" ? !comp : true))
    .map((step) => (comp && step.id === "tickets" ? { ...step, label: "Agreements" } : step));
  const index = (id: StepId) => steps.findIndex((step) => step.id === id);
  const popping = usePopping(index(reached), !onStep);
  return (
    <nav aria-label="Registration steps" className="lc-pearls">
      <ol>
        {steps.map((step, i) => {
          const here = step.id === current;
          const done = i < index(reached);
          const opens = !here && !paid && step.id !== "connect" && i <= index(reached);
          const text = (
            <>
              <i aria-hidden="true">{done && <b>✓</b>}</i>
              <span>{step.label}</span>
              {done && <span className="sr-only"> (done)</span>}
            </>
          );
          return (
            <li key={step.id} aria-current={here ? "step" : undefined} className={here ? "lc-now" : done ? `lc-done${i >= popping ? " lc-pop" : ""}` : undefined}>
              {onStep ? <button type="button" onClick={() => onStep(step.id)}>{text}</button> : opens ? <Link to={`/tickets?step=${step.id}`} preventScrollReset>{text}</Link> : text}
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
 * tab remembers how many it has popped, since paying happens on another site (Stripe), and so that
 * a reload or going back to change something doesn't pop them again.
 */
function usePopping(done: number, live: boolean): number {
  const [from, setFrom] = useState(Infinity);
  useEffect(() => {
    if (!live) return;
    let popped = 0;
    try {
      popped = Number(sessionStorage.getItem(POPPED)) || 0;
      sessionStorage.setItem(POPPED, String(done));
    } catch {
      // Private browsing can refuse storage: every finished step pops.
    }
    if (done > popped) setFrom(popped);
  }, [done, live]);
  return from;
}

/**
 * The tiers, all giving the same access (REG-3), under the REG-4 text. It's in one form with the
 * agreements, so one button saves both.
 */
export function TicketChoices({ wording, tiers, chosen, missing }: { wording: RegistrationWording; tiers: Tier[]; chosen: number | null; missing: boolean }) {
  const points = wording["tickets.points"]!.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <section id="ticket" aria-labelledby="ticket-heading" className="scroll-mt-4">
      <h2 id="ticket-heading" className="text-2xl font-semibold">{wording["tickets.heading"]}</h2>
      {points.length > 0 && (
        <ul className="mt-3 grid max-w-[68ch] list-disc gap-1 pl-5">
          {points.map((point, i) => <li key={i}><Words text={point} /></li>)}
        </ul>
      )}
      {tiers.length === 0 ? (
        <p className="mt-4"><Words text={wording["tickets.none"]!} /></p>
      ) : (
        <fieldset className="mt-5 grid gap-3 sm:grid-cols-2" aria-describedby={missing ? "tierId-error" : undefined}>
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
      {missing && <p id="tierId-error" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{wording["tickets.missing"]}</p>}
    </section>
  );
}

/**
 * What the registrant is about to pay for, with a coupon code box, and the button that takes them
 * to Stripe. Applying a coupon shows its price first; the server checks the code again at
 * checkout.
 */
export function Payment({
  wording,
  tier,
  selling,
  error,
  coupon,
  couponError,
  cancelled,
  processing,
  guest,
}: {
  wording: RegistrationWording;
  tier: Tier | null;
  selling: boolean;
  error: string | null;
  coupon: (Discount & { code: string }) | null;
  couponError: string | null;
  cancelled: boolean;
  /** They came back from Stripe, and the payment hasn't cleared yet. */
  processing: boolean;
  /** They have no account yet, so Stripe asks for an email of its own. */
  guest: boolean;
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
      <h2 id="payment-heading" className="text-2xl font-semibold">{wording["payment.heading"]}</h2>
      {processing && !error && (
        <p role="status" className={`mt-4 ${note}`}>
          <Words text={wording["payment.processing"]!} />
        </p>
      )}
      {cancelled && !error && (
        <p role="status" className={`mt-4 ${note}`}>
          <Words text={wording["payment.cancelled"]!} />
        </p>
      )}
      {error && <p role="alert" className={`mt-4 ${problem}`}>{error}</p>}
      {!tier ? (
        <p className="mt-4"><Words text={wording["payment.unpriced"]!} /></p>
      ) : (
        <>
          <div className="mt-4 flex max-w-md items-center justify-between gap-3 rounded-lg border border-brand-c9dadc p-4 dark:border-brand-24363b">
            <span>
              <span className="block font-medium">{ticketLabel(tier.name)}</span>
              <Link to="/tickets?step=tickets" className="text-sm underline">{wording["payment.change"]}</Link>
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
              <Words text={wording["payment.notSelling"]!} />
            </p>
          ) : !processing && (
            <Form method="post" preventScrollReset className="mt-5 grid gap-4">
              <div className="max-w-md">
                <label htmlFor="coupon" className="block font-medium">{wording["payment.coupon"]} <span className="font-normal">(optional)</span></label>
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
                    {wording["payment.apply"]}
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
                  {total === 0 ? (going ? "Finishing…" : wording["payment.free"]) : going ? "Opening checkout…" : wording["payment.button"]}
                </button>
                {total > 0 && wording["payment.stripe"] && (
                  <p className="mt-2 max-w-md text-sm opacity-80">
                    <Words text={wording["payment.stripe"]} />
                  </p>
                )}
                {guest && wording["payment.email"] && (
                  <p className="mt-2 max-w-md text-sm opacity-80">
                    <Words text={wording["payment.email"]} />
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
