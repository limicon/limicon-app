# Tickets and checkout

How members buy a ticket (REG-3, REG-4, REG-6, REG-7). Comp tickets and the console's view of orders are in [`feature-admin-console.md`](feature-admin-console.md).

Status: live since 2026-11-28 with sales closed, waiting for Stripe keys. No payment has run against Stripe yet, in test mode or live: the tests stand in for it. Fix the [known gaps](#known-gaps) before using live keys. Discount codes (REG-5), refunds (REG-8) and editing the text above the tiers in the console (REG-4) aren't built.

## How it works

- Members do everything on our site, and Stripe only takes the money. At `/tickets` a signed-in member saves their registration answers, then **Choose your ticket** lists the edition's tiers (set in the console's Settings) with their prices, under the REG-4 text. **Continue to payment** records a pending order at that tier's price and sends them to Stripe Checkout for that total, described as "Limicon <year> ticket: <tier>".
- Stripe never sees our tiers. The amount comes from `ticket_tiers.price_cents` on the server, never from the browser, and goes to Stripe as one line with its own `price_data`, so nothing needs setting up in Stripe's product catalog.
- A member who leaves checkout and comes back reuses their latest unfinished order, so the console's Users page lists one incomplete checkout per person.
- Paying completes the order in two ways, whichever comes first: the member's return to `/tickets?session=<id>`, where the app asks Stripe for the session, and Stripe's webhook at `/stripe/webhook`. Either marks the order paid with the amount Stripe charged and gives the ticket; the second does nothing (`completeOrder` in `app/lib/checkout.server.ts`). Someone who already holds a ticket keeps it, and the new order stays pending for an admin to refund.
- A free tier (price $0) completes without Stripe.
- Stripe emails the receipt. Our own confirmation email (REG-7) waits on Postmark.
- Until `STRIPE_SECRET_KEY` is set, the page says ticket sales aren't open yet. Until `STRIPE_WEBHOOK_SECRET` is set, the webhook answers 503 and payments complete only when members return to the site.

## Known gaps

- **Someone can pay twice.** Coming back and choosing again opens a new Checkout Session without expiring the earlier one, which Stripe keeps payable for up to 24 hours. If both are paid, the first completes the order and the second is ignored (`already`), with no record of the extra charge in the app. Starting a new session should expire the old one, and a second payment should be recorded for a refund.
- **An earlier session can be paid after the tier changes.** The order then shows the new tier with the old tier's price.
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
- `app/lib/checkout.server.ts`: pending orders and completing them.
- `app/routes/public/tickets.tsx`: the registration form, the tier picker and the return from Stripe. `app/routes/stripe-webhook.ts`: the webhook.
- The CSP's `form-action` allows `https://checkout.stripe.com`, since the checkout post redirects there.
