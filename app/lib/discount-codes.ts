/**
 * Coupon codes (REG-5): checking the console's form, and what a code takes off a price. Pure
 * functions, shared by the server, which decides what's charged, and the pages.
 */
import { dollarsToCents, formatDollars } from "~/lib/admin-forms";

export const CODE_MAX = 40;
export const MAX_USES_MAX = 100_000;

/** Stripe's smallest charge in US dollars. */
export const MIN_CHARGE_CENTS = 50;

/** `value` is a whole percentage, or US cents. */
export type Discount = { kind: "percent" | "amount"; value: number };
export type DiscountCodeValues = Discount & { code: string; maxUses: number | null };
export type DiscountCodeInput = { code: string; amount: string; kind: Discount["kind"]; limited: boolean; maxUses: string };
export type DiscountCodeErrors = Partial<Record<keyof DiscountCodeInput, string>>;

export const blankDiscountCode: DiscountCodeInput = { code: "", amount: "", kind: "amount", limited: false, maxUses: "" };

/** A code as it's stored: capitals, without spaces around it. */
export function normalizeCode(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

/** A price after a discount. Stripe can't charge less than 50 cents, so less than that is free. */
export function discountedPrice(priceCents: number, discount: Discount | null): number {
  if (!discount) return priceCents;
  const off = discount.kind === "percent" ? Math.round((priceCents * discount.value) / 100) : discount.value;
  const total = Math.max(0, priceCents - off);
  return total < MIN_CHARGE_CENTS ? 0 : total;
}

export function describeDiscount(discount: Discount): string {
  return discount.kind === "percent" ? `${discount.value}% off` : `${formatDollars(discount.value)} off`;
}

/** Checks the console's coupon form. The number of uses counts only while its box is ticked. */
export function checkDiscountCodeForm(form: { get(name: string): unknown }):
  | { ok: true; values: DiscountCodeValues }
  | { ok: false; input: DiscountCodeInput; errors: DiscountCodeErrors } {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const input: DiscountCodeInput = {
    code: text("code"),
    amount: text("amount"),
    kind: form.get("kind") === "percent" ? "percent" : "amount",
    limited: form.get("limited") === "on",
    maxUses: text("maxUses"),
  };
  const errors: DiscountCodeErrors = {};

  const code = normalizeCode(input.code);
  if (!code) errors.code = "Enter a coupon code.";
  else if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(code)) errors.code = "Use only letters, numbers, hyphens and underscores, with no spaces, starting with a letter or number.";
  else if (code.length < 2 || code.length > CODE_MAX) errors.code = `Use 2 to ${CODE_MAX} characters.`;

  let value: number | null;
  if (input.kind === "percent") {
    value = /^\d{1,3}\s*%?$/.test(input.amount) ? parseInt(input.amount, 10) : null;
    if (value === null || value < 1 || value > 100) errors.amount = "Enter a whole number from 1 to 100.";
  } else {
    value = dollarsToCents(input.amount);
    if (!value) errors.amount = "Enter an amount in dollars, such as 10 or 12.50.";
  }

  let maxUses: number | null = null;
  if (input.limited) {
    maxUses = /^\d{1,6}$/.test(input.maxUses) ? Number(input.maxUses) : 0;
    if (maxUses < 1 || maxUses > MAX_USES_MAX) errors.maxUses = `Enter a whole number from 1 to ${MAX_USES_MAX.toLocaleString("en-US")}.`;
  }

  if (Object.keys(errors).length) return { ok: false, input, errors };
  return { ok: true, values: { code, kind: input.kind, value: value!, maxUses } };
}
