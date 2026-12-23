# Registration, tickets and checkout

How people register, from their email to the welcome tour, and buy a ticket (REG-1 to REG-7). Comp tickets and the console's view of orders are in [`feature-admin-console.md`](feature-admin-console.md).

Status: checkout has been live since 2026-11-28. Live-mode Stripe keys went on the hosted app on 2026-12-15, so anyone who reaches the payment step can pay: while registration is closed, that's admins. The registration flow has been live since 2026-12-01, comp ticket holders included, and hasn't been tried signed in on the hosted app. Email links reach any address through Postmark since 2026-12-08. A test-mode payment went through end to end on a local copy on 2026-12-14; coupons, the webhook and restarting checkout haven't run against Stripe yet. Fix the [known gaps](#known-gaps) before using live keys. Expiry dates, tier restrictions and single-person coupon codes (REG-5), refunds (REG-8) and editing the text above the tiers in the console (REG-4) aren't built.

## Registration flow

A list of steps at the top of each registration page shows where the person is, and lets them go back to change their details, ticket or answers before paying.

1. **Email.** At `/tickets` a visitor enters their email, then opens the link we send, or continues with Google. Either proves the address is theirs before any saved details show, so typing someone else's email never reveals theirs. Postmark sends the link ([`config-postmark.md`](config-postmark.md)).
2. **Details and ticket.** Name, address and location, with the tiers and REG-4 text on the same page. Someone with answers from an earlier edition finds these details filled in, to update or leave as they are. Nothing is saved for this edition until they continue. Only the contact page's text answers carry over. Until past attendees' details are imported (MIG-1), only answers given in this app can be filled in.
3. **Questions.** The rest of the form. Agreements start unticked each edition, and nobody can pay without every required one.
4. **Payment.** Their ticket, a coupon box and **Continue to payment** (Stripe), or **Complete registration** when a free tier or an applied coupon leaves nothing to pay.
5. **Thank you, then the profile.** The thank-you page goes on by itself after five seconds, or with **Continue now**. The Members area opens only the profile editor until the profile is saved. Only the first name is required. People with an earlier ticket or answers, or anything on their profile besides their name, can **Skip** (`isReturning`).
6. **The welcome tour** opens on the Members home until it's finished or skipped; Escape skips it. It includes what's hidden until it's needed, such as red counts, drafts and the feedback boxes. Anyone can choose **Take the tour** in the profile picture menu to see it again. When a part of the Members area it describes changes, update `TOUR_STOPS`.

How it looks: registration happens underwater. The knot glowing in the home page's underwater cave, the dock's **Register** button, a bottle's **Dive in**, and every **Register** link on the public site dive toward the cave and plunge through its opening; from another page they first go back to the home page's dock ([`feature-admin-console.md`](feature-admin-console.md#the-website-builder)). Every step, from the email to payment, sits on dark glass in that cave (`public/images/dock/cave.jpg`, `components/tunnel-scene.tsx`, `lib/tunnel.ts`), which glides closer to the light at its end with each step, with the steps as lit bubbles along the bottom; each pops as its step is done, leaving a check. Bubbles rush up the screen on plunging in and with each step, three layers of one picture of real bubbles (`bubbles.webp`, `components/rising-bubbles.ts`); people who ask their device for less motion don't get them. There is no footer; an X on the glass leaves for the home page, keeping what was typed on that page in the browser (`localStorage`) until they come back to it. Upright screens show the middle of the same photo, around the light. Coming back from payment, the Thank You page fades to the cave's exit (`cave-exit.jpg`), rising to look up through the water at the light; the profile step stays there: the Members layout shows it while `welcome_step` is `profile`. Saving or skipping it goes to `/members?arrived`, where the camera rises through that light to white, which fades into "Welcome to Limicon" over the knot, then the slider for choosing Simple, Dreamy or Immersive ([`feature-profiles.md`](feature-profiles.md)), then the Members home and the tour.

How it keeps people's place:

- **`registrations`** holds each person's progress for an edition: tier, whether the questions are saved, what's left after paying (`welcome_step`) and the tour's stop. Answers not yet saved with **Save and continue** aren't kept.
- **The next step is worked out from what's saved** (`nextStep` in `app/lib/registration-form.ts`). Before paying, people go back to a step if one of its questions becomes required or their tier is removed. The server won't start checkout until they've done every step.
- **Which page a question is on.** Page 2 has everything before the first headline, and each section with the original address, city, region or country question (by key, so rewording doesn't move it). The other sections are on page 3, which is skipped when nothing on it takes an answer.
- **Choosing a tier doesn't make an order.** An order starts at checkout, so pending orders still mean started checkouts.
- **Completing an order starts the profile step**, once per edition (`completeOrder`). Anyone who already had a paid ticket doesn't go through the profile step or automatic tour.
- **Comp tickets go through every step but choosing a ticket and paying**, even while registration is closed. Until their holder finishes the questions and agreements, the Members area stays closed to them: pages, form posts and background requests all go to `/tickets` (`mustRegister` in `membership.server.ts`, checked by `requireMembership`). Their profile step comes next (`finishCompQuestions`). This covers every comp ticket however it was issued, including those issued before this was built, and admins who hold one. It doesn't close the admin console. `/upload/photo` is outside the Members area and doesn't check it. Once they've finished, a question made required later doesn't close the Members area again. The server refuses to start checkout for a comp ticket's holder.

## How checkout works

- Members do everything on our site, and Stripe only takes the money. They choose from the edition's tiers (set under Limicon Events → Tickets in the console) beside their contact details. On the payment step, **Continue to payment** records a pending order at that tier's price and sends them to Stripe Checkout for that total, described as "Limicon <year> ticket: <tier>".
- Stripe never sees our tiers. The amount comes from `ticket_tiers.price_cents` on the server, never from the browser, and goes to Stripe as one line with its own `price_data`, so nothing needs setting up in Stripe's product catalog.
- A member who leaves checkout and comes back reuses their latest unfinished order, so the console's Users page lists one incomplete checkout per person.
- Paying completes the order in two ways, whichever comes first: the member's return to `/tickets?session=<id>`, where the app asks Stripe for the session (if the payment hasn't cleared yet, the payment step says so and doesn't offer to pay again), and Stripe's webhook at `/stripe/webhook`. Only the session the app opened for the order counts, since the Stripe account takes another business's payments too. Either marks the order paid with the amount Stripe charged and gives the ticket; the second does nothing (`completeOrder` in `app/lib/checkout.server.ts`). Someone who already holds a ticket keeps it, and the new order stays pending for an admin to refund.
- **Coupon codes (REG-5).** Admins add them under Limicon Events → Discounts for an edition: a code, dollars or a whole percentage off, and optionally a number of uses. On the payment step, **Apply** shows the ticket's discounted price, and the server checks the code again at checkout. The order keeps the code and what it took off. Less than Stripe's $0.50 minimum left to pay counts as free.
- **Limited codes.** A use is a paid order; a refund frees it. An unfinished checkout holds a use for 35 minutes, and its Stripe page closes after 31 (`discount-codes.server.ts`). A payment method that takes days to clear, or a payment the app hears about after the hold ends, can still take a code past its limit.
- Starting checkout again first closes the earlier Stripe page, so it can't be paid at an old price or with a dropped code (`closeEarlierCheckout`). If that page was already paid, its order completes instead. If it can't be closed, no new checkout starts.
- With nothing to pay, from a free tier or a coupon, the order completes as paid without Stripe.
- Someone who already holds a ticket never sees the payment step: the tickets page says they already have one, with nothing more to buy, and links to the Members area.
- **Whose Stripe account.** Limicon takes payments through Transdisciplinary Leadership Review's Stripe account, by the team's choice, so that name shows on Stripe's page and receipt. The payment step and the thank-you page say so (`PAYMENT_ACCOUNT_NAME` in `app/lib/tickets.ts`); the ticket picker and the FAQ name the card statement's "Transdisciplinary Lead East York".
- Stripe emails the receipt. Our own confirmation email (REG-7) goes out once the ticket is paid or comped, in the wording admins set under Limicon Events → Tickets or Emails → Automations ([Emails](feature-admin-console.md#emails-campaigns-and-automations)). Someone who starts registering and hasn't paid 24 hours later is emailed once to ask if they're still interested.
- Until `STRIPE_SECRET_KEY` is set, the page says ticket sales aren't open yet. Until `STRIPE_WEBHOOK_SECRET` is set, the webhook answers 503 and payments complete only when members return to the site.

## Known gaps

- **A second payment isn't recorded.** Closing the earlier page prevents the usual way to pay twice. If a second payment still arrives for an order, it's ignored (`already`), with no record of the extra charge to refund.
- **A payment by someone who already holds a ticket is easy for admins to miss.** It can happen only when they get a ticket another way, such as a comp, while paying at Stripe. Their order stays pending, so the Overview lists it as an incomplete purchase although Stripe took the money, and the Users page shows only the ticket they hold. The webhook and the return page log a warning, and the return page asks the buyer to email the team for a refund.
- **Closing registration doesn't stop a session already open** at Stripe from being paid.

## Setting up Stripe

Use test mode first: test keys start `sk_test_`, and test cards such as 4242 4242 4242 4242 pay without charging anyone.

1. In Transdisciplinary Leadership Review's Stripe dashboard, turn on **Test mode** (or open its **Sandbox**) and copy the **Secret key** from **API keys**. Newer dashboards hide **Developers**: type "API keys" in the dashboard's search bar, or open `dashboard.stripe.com/test/apikeys`.
2. For local development, put it in `.dev.vars` as `STRIPE_SECRET_KEY`. To get webhooks locally, run `stripe listen --forward-to localhost:5173/stripe/webhook` and put the `whsec_` secret it prints in `.dev.vars` as `STRIPE_WEBHOOK_SECRET`.
3. For the hosted app: `npm run secret:put STRIPE_SECRET_KEY`. Then in **Developers → Webhooks**, add an endpoint at `https://<app address>/stripe/webhook` for the events `checkout.session.completed` and `checkout.session.async_payment_succeeded`, reveal its signing secret, and `npm run secret:put STRIPE_WEBHOOK_SECRET`.
4. Going live repeats step 3 with a live-mode key and a live-mode endpoint (Snapshot payloads, the account's default API version). The hosted app uses a restricted key (`rk_live_`) named "Limicon tickets" with only **Checkout Sessions: Write**, since the account belongs to another business and the app only creates, reads and expires Checkout Sessions.

## Code

- `app/lib/stripe.server.ts`: Stripe's API over `fetch` (creating and reading a Checkout Session) and webhook signature checks.
- `app/lib/discount-codes.ts` and `discount-codes.server.ts`: coupon rules, prices, uses and limits.
- `app/lib/checkout.server.ts`: pending orders and completing them.
- `app/lib/registration-form.ts` and `registration.server.ts`: the form's two pages, the next step, saved answers and progress, and earlier contact details.
- `app/lib/welcome.server.ts`, `app/components/welcome-tour.tsx` and `app/routes/members/tour.ts`: the steps after paying. The Members layout sends people to the profile step, and Home opens the tour.
- `app/lib/sign-in.server.ts` and `app/components/sign-in-form.tsx`: the email and Google sign-in that `/sign-in` and step 1 share.
- `e2e/registration.spec.ts`: new and returning people through the whole flow, with database rows standing in for the payment. It opens registration in the local database and then restores the earlier setting. Copies running at once, as with `--repeat-each`, can leave it open.
- `app/routes/public/tickets.tsx` and `app/components/registration-steps.tsx`: steps 1 to 4, the thank-you page and the return from Stripe. The route sends deactivated accounts to `/members-only`, so they can't register or start a checkout. `app/routes/stripe-webhook.ts`: the webhook.
- The CSP's `form-action` allows `https://checkout.stripe.com`, since the checkout post redirects there.
