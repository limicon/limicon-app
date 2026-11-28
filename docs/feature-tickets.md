# Tickets and checkout

How members buy a ticket (REG-3, REG-4, REG-6, REG-7). Comp tickets and the console's view of orders are in [`feature-admin-console.md`](feature-admin-console.md).

Status: built 2026-11-28, waiting for Stripe keys. Discount codes (REG-5) and refunds (REG-8) aren't built.

## How it works

- Members do everything on our site, and Stripe only takes the money. At `/tickets` a signed-in member saves their registration answers, then **Choose your ticket** lists the edition's tiers (set in the console's Settings) with their prices, under the REG-4 text. **Continue to payment** records a pending order at that tier's price and sends them to Stripe Checkout for that total, described as "Limicon <year> ticket: <tier>".
- Stripe never sees our tiers. The amount comes from `ticket_tiers.price_cents` on the server, never from the browser, and goes to Stripe as one line with its own `price_data`, so nothing needs setting up in Stripe's product catalog.
- A member who leaves checkout and comes back reuses their latest unfinished order, so the console's Users page lists one incomplete checkout per person.
- Paying completes the order in two ways, whichever comes first: the member's return to `/tickets?session=<id>`, where the app asks Stripe for the session, and Stripe's webhook at `/stripe/webhook`. Either marks the order paid with the amount Stripe charged and gives the ticket; the second does nothing (`completeOrder` in `app/lib/checkout.server.ts`). Someone who already holds a ticket keeps it, and the new order stays pending for an admin to refund.
- A free tier (price $0) completes without Stripe.
- Stripe emails the receipt. Our own confirmation email (REG-7) waits on Postmark.
- Until `STRIPE_SECRET_KEY` is set, the page says ticket sales aren't open yet. Until `STRIPE_WEBHOOK_SECRET` is set, the webhook answers 503 and payments complete only when members return to the site.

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
