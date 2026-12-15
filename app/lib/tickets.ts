/**
 * Ticket wording shared by the tickets page and its steps.
 *
 * Limicon sells tickets through the Stripe account of Transdisciplinary Leadership Review, a
 * business that takes payments for it, so buyers see that name on Stripe's checkout page and
 * receipt. Card statements show its statement descriptor, "Transdisciplinary Lead East York".
 */
export const PAYMENT_ACCOUNT_NAME = "Transdisciplinary Leadership Review";

/** "Supporter ticket" for a tier named "Supporter", without doubling a name that already says ticket. */
export function ticketLabel(tierName: string): string {
  const name = tierName.trim();
  return /\bticket$/i.test(name) ? name : `${name} ticket`;
}
