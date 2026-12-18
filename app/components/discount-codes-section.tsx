import { Form } from "react-router";

import { Badge, card, dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { blankDiscountCode, CODE_MAX, describeDiscount, type DiscountCodeErrors, type DiscountCodeInput } from "~/lib/discount-codes";
import type { DiscountCode } from "~/lib/discount-codes.server";

/** The Limicon page's coupon codes (REG-5): each code with its uses, and the form that adds one. */
export function DiscountCodesSection({
  codes,
  problem,
  busy,
}: {
  codes: DiscountCode[];
  problem: { input: DiscountCodeInput; errors: DiscountCodeErrors } | null;
  busy: boolean;
}) {
  return (
    <section id="coupons" aria-labelledby="coupons-heading" className="mt-10 scroll-mt-4">
      <h2 id="coupons-heading" className="text-xl font-semibold">Coupon codes</h2>
      <p className="mt-1">Buyers can enter one code when they choose a ticket. Capital and lowercase letters count the same.</p>
      <ul className="mt-4 grid gap-3">
        {codes.map((c) => (
          <li key={c.id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-all">{c.code}</span>
                <span>{describeDiscount(c)}</span>
                {!c.active && <Badge tone="gray">Off</Badge>}
              </p>
              <p className="text-sm">
                {c.maxUses === null
                  ? `Used ${c.uses} ${c.uses === 1 ? "time" : "times"} · No limit`
                  : `Used ${c.uses} of ${c.maxUses} ${c.maxUses === 1 ? "time" : "times"}`}
              </p>
            </div>
            <Form method="post" preventScrollReset className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="codeId" value={c.id} />
              <button type="submit" name="intent" value={c.active ? "coupon-off" : "coupon-on"} disabled={busy} className={secondaryButton} aria-label={`Turn ${c.active ? "off" : "on"} ${c.code}`}>
                {c.active ? "Turn off" : "Turn on"}
              </button>
              {!c.inOrders && (
                <ConfirmButton
                  message={`Remove the coupon code ${c.code}?`}
                  name="intent"
                  value="delete-coupon"
                  disabled={busy}
                  className={dangerButton}
                  aria-label={`Remove ${c.code}`}
                >
                  Remove
                </ConfirmButton>
              )}
            </Form>
          </li>
        ))}
        <li className={`${card} border-dashed`}>
          <h3 className="mb-3 font-semibold">Add a coupon code</h3>
          {/* The key empties the form once its code is added. */}
          <AddForm key={codes.map((c) => c.id).join()} input={problem?.input ?? blankDiscountCode} errors={problem?.errors ?? {}} busy={busy} />
        </li>
      </ul>
    </section>
  );
}

function AddForm({ input, errors, busy }: { input: DiscountCodeInput; errors: DiscountCodeErrors; busy: boolean }) {
  const err = (name: keyof DiscountCodeInput) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `coupon-${name}-error` } : {});
  return (
    <Form method="post" preventScrollReset className="grid gap-4" noValidate>
      <div className="grid items-start gap-3 sm:grid-cols-[1fr_8rem_6rem]">
        <div>
          <label htmlFor="coupon-code" className="block text-sm font-medium">Coupon code name</label>
          <input id="coupon-code" name="code" maxLength={CODE_MAX} autoComplete="off" autoCapitalize="characters" spellCheck={false} defaultValue={input.code} className={`${inputClass} mt-1 uppercase`} {...err("code")} />
          <FieldError id="coupon-code-error" message={errors.code} />
        </div>
        <div>
          <label htmlFor="coupon-amount" className="block text-sm font-medium">Discount</label>
          <input id="coupon-amount" name="amount" inputMode="decimal" autoComplete="off" defaultValue={input.amount} className={`${inputClass} mt-1`} {...err("amount")} />
          <FieldError id="coupon-amount-error" message={errors.amount} />
        </div>
        <div>
          <label htmlFor="coupon-kind" className="block text-sm font-medium">$ or %</label>
          <select id="coupon-kind" name="kind" defaultValue={input.kind} className={`${inputClass} mt-1`}>
            <option value="amount">$</option>
            <option value="percent">%</option>
          </select>
        </div>
      </div>
      {/* CSS shows the box while the checkbox is ticked, so it works before the page's JavaScript loads. */}
      <div className="group/limit grid gap-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="limited" defaultChecked={input.limited} className="size-4" />
          Limit how many times it can be used
        </label>
        <div className="hidden max-w-48 group-has-[input:checked]/limit:block">
          <label htmlFor="coupon-maxUses" className="block text-sm font-medium">Number of uses</label>
          <input id="coupon-maxUses" name="maxUses" inputMode="numeric" autoComplete="off" defaultValue={input.maxUses} className={`${inputClass} mt-1`} {...err("maxUses")} />
          <FieldError id="coupon-maxUses-error" message={errors.maxUses} />
        </div>
      </div>
      <div>
        <button type="submit" name="intent" value="add-coupon" disabled={busy} className={primaryButton}>Add coupon code</button>
      </div>
    </Form>
  );
}
