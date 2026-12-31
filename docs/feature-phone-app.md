# LIMICON on phones, and phone notifications

Members and admins can put LIMICON on their phone's Home Screen, where it opens like any other app, and choose what it notifies them about. It's the same website: nothing comes from an app store, and every deploy reaches it at once.

## The app

- **Adding it.** **LIMICON on your phone**, in the Members area's Settings and the console's, has a button where the browser offers to install (Chrome and Edge) and the steps where it doesn't (iPhones). **Get the phone app** in the profile picture menu leads there. `components/install-prompt.ts` keeps the browser's offer, which comes once, soon after a page loads.
- **What it is.** `public/limicon.webmanifest` names it LIMICON and gives its icon, the knot on near-black (`app-icon-192.png`, `app-icon-512.png`, and `apple-touch-icon.png`, which iPhones use). The icons are opaque because phones fill see-through ones with a color of their own. Every page but Liminal Calendar's links to it.
- **Where it opens.** `/app` (`app/routes/app.ts`): the console for anyone with a role, the Members area for ticket holders, registration for anyone else, and sign-in first for someone signed out. The console's phone menu has **Go to the Members area**, and the Members area's has **Admin**.
- **Signing in.** On iPhones the app keeps a sign-in of its own, apart from Safari's, and a link in an email always opens in Safari. So the sign-in email also carries a six-digit code, and in the app the sign-in page asks for it (`signInWithCode` in `app/lib/sign-in.server.ts`). Elsewhere the page doesn't mention it. Google works in both. The hosted copy of the email is pasted in by hand ([`config-supabase.md`](config-supabase.md#sign-in-email)).

## Notifications

**Notifications** in each Settings page lists what someone can hear about, with a checkbox for **Email** and one for **Phone** (`components/notification-choices.tsx`). Above the list, **Turn on notifications on this device** is pressed once on each phone or computer, since every browser asks for its own permission. iPhones allow notifications only in the app on the Home Screen, from iOS 16.4.

- **Members' choices:** a new post in Announcements, a mention, a reply to their comment, a comment on their post, and an admin's @everyone. `profiles.phone_notify` holds them. All start ticked, since nothing is sent until a device is turned on. A new Announcements post goes to phones even when its author chooses not to email it.
- **Admins' choices:** the same list as the console's emails, as far as their roles cover it ([`feature-admin-console.md`](feature-admin-console.md#settings)). `admin_email_settings.phone_alerts` holds them. Discussions' three start ticked. Scheduled updates are emails only, so phones hear as things happen either way.
- **Not covered:** private chats, which have no email either.
- **When.** At once, while emails about the same thing wait a few minutes, so reading it on the phone means no email.
- **What shows.** Who did what and the start of the message, on the lock screen too. Tapping it opens that page.
- **Who gets one** is checked again as it's sent: not someone who has read it, unticked it, lost the role, was deactivated or signed out on that device. Signing in again there brings the device back.

## How it works

Web Push: the browser gives an address at its maker's push service (Apple, Google, Mozilla or Microsoft), and `app/lib/web-push.server.ts` sends that address a message only that browser can decrypt. `public/phone-alerts-worker.js` shows it.

- `phone_alert_devices` holds the devices, and `phone_alerts` what's waiting to go to them, once per device and event (`dedupe`).
- Members' notifications queue through the trigger on `notifications` that also queues their email; new Announcements posts through `queueUpdatePostPhones`; the console's through `queueAlert` and `queueTimedAlerts`, with the emails; ticket sales through the trigger on `tickets`.
- `app/lib/phone-alerts-send.server.ts` words and sends them: right after the form post that queued them, and again every minute from the cron, up to five tries within a day. A sent one is deleted, except for a task due today, which the cron would otherwise find again.
- **Turning it on.** The Worker secret `PUSH_KEY` signs the messages; until it's set, Settings shows only the email choices. Set it with `node scripts/make-push-key.mjs | npm run secret:put PUSH_KEY`. Replacing it stops notifications on every device until each person turns them on again.
