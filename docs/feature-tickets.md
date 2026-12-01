# Tickets and checkout

How members buy a ticket (REG-3, REG-4, REG-6, REG-7). Comp tickets and the console's view of orders are in [`feature-admin-console.md`](feature-admin-console.md).

Status: live since 2026-11-28 with sales closed, waiting for Stripe keys. No payment has run against Stripe yet, in test mode or live: the tests stand in for it. Fix the [known gaps](#known-gaps) before using live keys. Expiry dates, tier restrictions and single-person coupon codes (REG-5), refunds (REG-8) and editing the text above the tiers in the console (REG-4) aren't built.

## How it works

- Members do everything on our site, and Stripe only takes the money. At `/tickets` a signed-in member saves their registration answers, then **Choose your ticket** lists the edition's tiers (set in the console's Settings) with their prices, under the REG-4 text. **Continue to payment** records a pending order at that tier's price and sends them to Stripe Checkout for that total, described as "Limicon <year> ticket: <tier>".
- Stripe never sees our tiers. The amount comes from `ticket_tiers.price_cents` on the server, never from the browser, and goes to Stripe as one line with its own `price_data`, so nothing needs setting up in Stripe's product catalog.
- A member who leaves checkout and comes back reuses their latest unfinished order, so the console's Users page lists one incomplete checkout per person.
- Paying completes the order in two ways, whichever comes first: the member's return to `/tickets?session=<id>`, where the app asks Stripe for the session, and Stripe's webhook at `/stripe/webhook`. Either marks the order paid with the amount Stripe charged and gives the ticket; the second does nothing (`completeOrder` in `app/lib/checkout.server.ts`). Someone who already holds a ticket keeps it, and the new order stays pending for an admin to refund.
- **Coupon codes (REG-5).** Admins add them in Settings for an edition: a code, dollars or a whole percentage off, and optionally a number of uses. **Apply** shows each tier's discounted price, and the server checks the code again at checkout. The order keeps the code and what it took off. Less than Stripe's $0.50 minimum left to pay counts as free.
- **Limited codes.** A use is a paid order; a refund frees it. An unfinished checkout holds a use for 35 minutes, and its Stripe page closes after 31 (`discount-codes.server.ts`). A payment method that takes days to clear, or a payment the app hears about after the hold ends, can still take a code past its limit.
- Starting checkout again first closes the earlier Stripe page, so it can't be paid at an old price or with a dropped code (`closeEarlierCheckout`). If that page was already paid, its order completes instead. If it can't be closed, no new checkout starts.
- With nothing to pay, from a free tier or a coupon, the order completes as paid without Stripe.
- Stripe emails the receipt. Our own confirmation email (REG-7) waits on Postmark.
- Until `STRIPE_SECRET_KEY` is set, the page says ticket sales aren't open yet. Until `STRIPE_WEBHOOK_SECRET` is set, the webhook answers 503 and payments complete only when members return to the site.

## Known gaps

- **A second payment isn't recorded.** Closing the earlier page prevents the usual way to pay twice. If a second payment still arrives for an order, it's ignored (`already`), with no record of the extra charge to refund.
- **A payment by someone who already holds a ticket is easy to miss.** Their order stays pending, so the Overview lists it as an incomplete purchase although Stripe took the money, and the Users page shows only the ticket they hold. A webhook also logs a warning; the return page doesn't.
- **Closing registration doesn't stop a session already open** at Stripe from being paid.

## Planned registration flow

Not built, and no session has been assigned to it. Checkout becomes step 5, and the tier picker (`TicketPicker` in `tickets.tsx`) moves to step 3.

1. Enter an email.
2. Confirm it by link, or sign in with Google.
3. Contact details (name, address, location; prefilled for returning attendees), with the tier picker and financial-assistance text on the same page.
4. The other registration questions and agreements.
5. Pay with Stripe.
6. "Thank you!", then profile setup, which needs steps 3 and 4 done.
7. The Members dashboard, with a welcome tour.

Anyone who stops partway returns to their step when they next sign in.

## Setting up Stripe

Use test mode first: test keys start `sk_test_`, and test cards such as 4242 4242 4242 4242 pay without charging anyone.

1. In Limicon's Stripe dashboard, turn on **Test mode**, open **Developers → API keys**, and copy the **Secret key**.
2. For local development, put it in `.dev.vars` as `STRIPE_SECRET_KEY`. To get webhooks locally, run `stripe listen --forward-to localhost:5173/stripe/webhook` and put the `whsec_` secret it prints in `.dev.vars` as `STRIPE_WEBHOOK_SECRET`.
3. For the hosted app: `npx wrangler secret put STRIPE_SECRET_KEY`. Then in **Developers → Webhooks**, add an endpoint at `https://<app address>/stripe/webhook` for the events `checkout.session.completed` and `checkout.session.async_payment_succeeded`, reveal its signing secret, and `npx wrangler secret put STRIPE_WEBHOOK_SECRET`.
4. Going live repeats step 3 with live-mode keys and a live-mode endpoint.

## Code

- `app/lib/stripe.server.ts`: Stripe's API over `fetch` (creating and reading a Checkout Session) and webhook signature checks.
- `app/lib/discount-codes.ts` and `discount-codes.server.ts`: coupon rules, prices, uses and limits.
- `app/lib/checkout.server.ts`: pending orders and completing them.
- `app/routes/public/tickets.tsx`: the registration form, the tier picker and the return from Stripe. It sends deactivated accounts to `/members-only`, so they can't register or start a checkout. `app/routes/stripe-webhook.ts`: the webhook.
- The CSP's `form-action` allows `https://checkout.stripe.com`, since the checkout post redirects there.
