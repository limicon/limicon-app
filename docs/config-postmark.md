# Postmark

Postmark sends all of limicon-app's email: sign-in links through Supabase, the app's notifications, and newsletters. [`selection-email.md`](selection-email.md) compares it with the alternatives, and [`config-supabase.md`](config-supabase.md) covers the rest of sign-in.

Status: limicon.org is verified, the account is approved, so it sends to any address, and all five streams exist. Supabase sends sign-in email through the Sign-in stream (tested on 2026-12-08). The bulk API isn't enabled: Postmark support declined the 2026-12-08 request because the account had no sending history yet, and asked for a new request after 60 days, so on or after 2027-02-08. Until then the app sends to many people through the batch API. The app sends the footer's contact form ([`feature-admin-console.md`](feature-admin-console.md#the-footer)), the team inbox's mail, campaigns, and the automated emails built so far: ticket confirmations, notifications, emailed Announcements posts and the host support alert ([Emails](feature-admin-console.md#emails-campaigns-and-automations)), all through `app/lib/postmark.server.ts`, with the server API token in the `POSTMARK_SERVER_TOKEN` Worker secret (set 2026-12-14). Facts checked against Postmark's docs on 2026-11-25.

## Where things live

| Piece | Where | Notes |
|---|---|---|
| Account | Postmark, owned by team@limicon.org | Only the Account Owner can request approval. Plan: Basic, $15 a month for 10,000 emails, then $1.80 per 1,000. Between seasons it can drop to the free plan (100 a month) and keep its tokens and webhooks. |
| Server | One Postmark server for the app | Holds the streams, templates (up to 100) and webhooks. Open and click tracking are server settings. |
| Streams | Five on the server, [below](#streams) | Three transactional, two broadcast. The server's default broadcast stream, renamed "Unused", sends nothing; Postmark won't archive or delete a default stream. |
| Domain | limicon.org, verified in Postmark | A DKIM TXT record and a Return-Path CNAME (`pm-bounces` → `pm.mtasv.net`) in GoDaddy's DNS, beside a DMARC record (`p=none`). Postmark needs no SPF entry; limicon.org's one SPF record covers Google Workspace. Once verified, any `@limicon.org` address can send, team@ included. |
| Secrets | Supabase's SMTP settings, and Worker secrets | Supabase holds the Sign-in stream's SMTP token; the Worker holds the server API token and the webhook's password. |

## Streams

Each stream keeps its own suppression list: addresses Postmark won't send to after a hard bounce, a spam complaint or an unsubscribe. A spam-complaint suppression can't be removed. Streams are split by what a suppression would cost, so no email a member can complain about shares a stream with sign-in.

| Stream (ID) | Type | Sends | Members can turn off |
|---|---|---|---|
| Sign-in (`outbound`) | Transactional, the server's default | Supabase's email only: sign-in links and email changes | No |
| Account and sessions (`account-and-sessions`) | Transactional | Ticket confirmations, session changes and cancellations, host confirmations and follow-ups (REG-7, NOT-1 to NOT-4), Announcements posts emailed to all members, and contact form messages to team@ | No (NOT-6) |
| Notifications (`notifications`) | Transactional | Mentions, replies and comments on a member's post | Yes, each in Settings |
| Updates (`updates`) | Broadcast | A new post in Announcements that its poster chose to email, to members who chose it | Yes: the Settings choice, or Postmark's unsubscribe link |
| Newsletters (`newsletters`) | Broadcast | Newsletters, Limicon's updates as the event goes on, to ticket holders only, and announcements (CON-1, NOT-5) | Yes: Postmark's unsubscribe link |

The app names a stream by its ID in `MessageStream`. Transactional streams share Postmark's transactional IP addresses, and broadcast streams its broadcast addresses, so the split separates suppressions and statistics, not sending reputation. Postmark's complaint and bounce limits count the whole account ([Limits to watch](#limits-to-watch)).

A poster chooses whether each Announcements post is emailed ([`feature-updates.md`](feature-updates.md#emailing-a-post)). Sent by members' settings, it goes to every member who chose it at once, which fits Postmark's description of broadcast email ("multiple recipients at once"). With a stream of its own, Postmark's unsubscribe from it matches the one Settings choice. Sent to all members, it goes through Account and sessions instead: Postmark never delivers a broadcast to an address suppressed on that stream, and a transactional stream adds no unsubscribe link. That choice is for notices members need, never promotion, which Postmark's terms keep off transactional streams. It still skips addresses that hard-bounced or complained on Account and sessions.

**Suppressions reach the app.** Postmark's Subscription Change webhook reports every suppression on every stream. The app records each in `email_unsubscribes`, per stream, which flags the person on the Users page; campaigns leave out addresses stopped on Newsletters. It also turns off the matching Settings choice (`app/lib/email-tracking.ts`): a suppression on Notifications turns off email notifications, and one in Announcements turns off new-post emails. Postmark lifting a suppression turns nothing back on by itself. Resubscribing, by an admin with the person's permission from their red flag on Users or by the member from Settings, calls Postmark's suppression delete for each stopped stream (`deleteSuppression`), removes the rows and turns those choices back on; Postmark refuses to lift a spam complaint. A suppression on Sign-in has no webhook, so the app doesn't know of it. An automated email Postmark refuses shows its error on that automation's Tracking page.

## Setting it up

1. Create the account as team@limicon.org and pick Basic.
2. Add limicon.org under **Sender Signatures**, then add the DKIM and Return-Path records Postmark shows to limicon.org's DNS. Verification takes up to 48 hours; the **Verify** button checks sooner. Add a DMARC record if limicon.org has none: `p=none` is enough to start.
3. Request account approval. Until it's granted, Postmark sends only to addresses at limicon.org. Approval usually takes under 24 hours on weekdays.
4. Turn on SMTP in the server's Settings, and set up Supabase's sign-in email ([below](#supabase-sign-in-email)).
5. Rename the default transactional stream (`outbound`) to Sign-in and create the other four [streams](#streams). The server also comes with a default broadcast stream: leave it unused, since sign-in mail sent through a broadcast stream gets an unsubscribe link. Broadcast streams need no approval of their own, but the bulk API does: ask Postmark support ([postmarkapp.com/contact](https://postmarkapp.com/contact)) to enable it. It refuses every call until then, and the dashboard has no button for it.
6. Add the server API token as a Worker secret: in Postmark, the server's **API Tokens** tab, then `npm run secret:put POSTMARK_SERVER_TOKEN`. Add the unsubscribe webhook and its password ([below](#newsletters)) once newsletters are built.

## Supabase sign-in email

Supabase sends sign-in links through Postmark's SMTP server. In the Supabase dashboard, under **Authentication → Emails → SMTP Settings**:

| Setting | Value |
|---|---|
| Host | `smtp.postmarkapp.com` |
| Port | `587`, with STARTTLS |
| Username, password | The Sign-in stream's SMTP token: its Access Key and Secret Key, from the stream's Settings |
| Sender | team@limicon.org, named Limicon |

Supabase can't add Postmark's stream header, and mail without it goes to the server's default stream, Sign-in. A stream's SMTP token sends only through that stream, so Supabase never holds the server API token. Postmark shows the Secret Key once.

Supabase limits sign-in emails per hour on its own, under **Authentication → Rate Limits**. Raise it before registration opens.

## Newsletters

Newsletters are Limicon's updates as the event goes on, so they go only to the current edition's ticket holders, from team@limicon.org. The mailing list's addresses (`contacts`) don't get them. Postmark sends broadcast email; it holds no lists, has no visual editor and keeps no campaign reports. The app works out who gets each one and the admin console composes.

- **Sending.** The bulk API (`/email/bulk`) takes one body, or a template, with per-recipient fields, and Postmark paces delivery. Name the stream in `MessageStream` on every call, transactional ones included: Postmark's docs disagree on the default. One malformed address rejects the whole request, so check addresses first. The batch API (`/email/batch`) needs no approval: it takes up to 500 complete messages per call, each naming its own stream, and the app does the pacing. The API's header is `X-Postmark-Server-Token`.
- **Templates.** Mustachio: `{{ name }}` fields, `{{#each}}` loops, sections that show only when a value exists, and layouts that wrap a template's content.
- **Unsubscribes.** Postmark adds an unsubscribe link and RFC 8058 one-click headers to every broadcast message, and adds whoever unsubscribes to that stream's suppression list, which the app hears about ([Streams](#streams)). One unsubscribe covers everything the stream sends. Handling unsubscribes in the app instead needs Postmark's approval.
- **Webhooks.** Postmark doesn't sign them. Put a username and password in the webhook's address (`https://user:password@…`) and check them in the Worker. Postmark retries 5xx, 408 and 429 answers over about an hour, so the same event can arrive twice. An event type that keeps failing for 48 hours is turned off until it's verified again.
- **Lists.** Postmark's terms allow only permission-based lists and ban purchased ones. Its broadcast guide advises against mailing anyone not contacted in the last 3 months, and against role addresses such as info@. Send to recent attendees first, then older contacts in small batches.

## Inbound

The admin console's team inbox ([`feature-admin-console.md`](feature-admin-console.md#the-team-inbox)) gets replies through Postmark's inbound processing. Each Postmark server has an inbound address, such as `abc123@inbound.postmarkapp.com`, on its Inbound stream. Anything after a `+` in it comes through as the `MailboxHash`, so the app's emails reply to `abc123+<thread token>@inbound.postmarkapp.com` and the answer finds its thread. Postmark posts each email as JSON to the stream's webhook, `https://limicon.org/postmark/inbound`, with a password in the address (`https://postmark:<password>@limicon.org/postmark/inbound`), which the Worker checks against `POSTMARK_INBOUND_SECRET`. Postmark retries a post that doesn't get a 200, up to 10 times over about 10 hours, and stops on a 403; the app files each `MessageID` once.

Anyone can write team@limicon.org as an email's sender, so the app takes one as the team's own reply from Gmail only when Postmark's `X-Spam-Tests` header lists `DKIM_VALID_AU`, a valid signature from the sender's own domain (`signedByAuthor` in `app/lib/inbox.ts`). Google Workspace has to sign limicon.org's mail for that. Without it, the email is filed as incoming, with a line saying it couldn't be confirmed.

To turn it on: check the Postmark plan includes inbound processing; in the server's Inbound stream settings, copy the inbound address and set the webhook URL with a long random password; then `npm run secret:put POSTMARK_INBOUND_ADDRESS` and `npm run secret:put POSTMARK_INBOUND_SECRET`. Until both are set, the inbox's emails reply to team@ only, and `/postmark/inbound` answers 503. An inbound domain such as `reply.limicon.org` (an MX record pointing at Postmark) can replace the postmarkapp.com address later, so senders see a limicon.org address.

## Tracking

Postmark tracks opens and link clicks on every email the app sends. The app sets `TrackOpens` and `TrackLinks` (`HtmlAndText`) on each message, and the server's own tracking stays off, so Supabase's sign-in links go straight to the app rather than through Postmark's redirect: they're one-time keys, and an extra hop gives link scanners and spam filters more to trip on. Apple Mail opens every message to preload it, so open rates run high. The Privacy Policy has to tell members about tracking.

The admin console's campaigns and automations ([`feature-admin-console.md`](feature-admin-console.md#emails-campaigns-and-automations)) count what Postmark reports through a webhook. To turn it on: make a long random password and `npm run secret:put POSTMARK_WEBHOOK_SECRET`; then in the Postmark server, under each of the Newsletters, Account and sessions, Notifications and Updates streams' **Webhooks**, add `https://postmark:<password>@<the app's address>/postmark/events` with Delivery, Bounce, Spam complaint, Open, Click and Subscription change ticked. Campaigns go through Newsletters, whose Subscription change events keep the app's list of addresses campaigns leave out. Each campaign puts Postmark's `{{{ pm:unsubscribe }}}` link in its own footer, in both the HTML and text, so Postmark adds no footer of its own; check that with the first real campaign's test.

## Limits to watch

Postmark's terms let it suspend or cancel the account, transactional sending included, when:

- spam complaints reach 0.1% of emails sent, or
- bounces reach 10%.

The terms don't say over what period or which emails the rates count. Gmail's own limit is 0.3% complaints.

## Open choices

- **Broadcast sending domain.** Postmark recommends a subdomain for broadcast email, such as `news.limicon.org`, with its own DKIM and Return-Path, so newsletters build a reputation apart from sign-in. Not needed yet; it can be added later.
- **Announcements to ticket holders.** NOT-5's event emails share the Newsletters stream and its one opt-out, or get a broadcast stream of their own so members can leave the newsletter and keep event news. Postmark's docs put the limit at 10 streams per server, the default ones included; six exist.

## Sources

[Pricing](https://postmarkapp.com/pricing), [monthly pricing](https://postmarkapp.com/support/article/1107-how-does-monthly-pricing-work), [pausing billing](https://postmarkapp.com/support/article/1295-how-to-pause-your-monthly-billing), [account approval](https://postmarkapp.com/support/article/1084-how-does-the-account-approval-process-work), [verifying a domain](https://postmarkapp.com/support/article/1046-how-do-i-verify-a-domain), [SMTP](https://postmarkapp.com/developer/user-guide/send-email-with-smtp), [message streams](https://postmarkapp.com/message-streams), [creating streams](https://postmarkapp.com/support/article/1207-how-to-create-and-send-through-message-streams), [bulk API](https://postmarkapp.com/developer/api/bulk-email), [suppressions API](https://postmarkapp.com/developer/api/suppressions-api), [Subscription Change webhook](https://postmarkapp.com/developer/webhooks/subscription-change-webhook), [webhooks](https://postmarkapp.com/developer/webhooks/webhooks-overview), [List-Unsubscribe headers](https://postmarkapp.com/support/article/1299-how-to-include-a-list-unsubscribe-header), [template syntax](https://postmarkapp.com/support/article/1077-template-syntax), [inbound workflow](https://postmarkapp.com/developer/user-guide/inbound/sample-inbound-workflow), [parsing inbound email](https://postmarkapp.com/developer/user-guide/inbound/parse-an-email), [broadcast best practices](https://postmarkapp.com/guides/best-practices-for-broadcast-sending), [terms](https://postmarkapp.com/terms-of-service)
