# Lauren's to-do list

Decisions and follow-ups for Lauren. Tick an item when it's done. This repository is public, so keep private details out.

## Security

- [ ] **Late January 2027: protect `main` on GitHub,** with James.
- [ ] **Require two-factor sign-in for the GitHub organization.** Agree the timing with James.
- [x] **Set up the human check on the contact form and mailing list.** Steps: [`config-cloudflare.md`](config-cloudflare.md#human-check-on-public-forms).
- [x] **Give the app its own Supabase sign-in key,** so nobody can go around the sign-in limits. Details: [`config-supabase.md`](config-supabase.md#sign-in-key).
- [x] **Make sign-in codes 8 digits:** paste [`sign-in.html`](../supabase/templates/sign-in.html) into Supabase again, then set **Email OTP Length** to 8. Details: [`config-supabase.md`](config-supabase.md#sign-in-email).
- [ ] **Check that two-step sign-in is on for the accounts that run Limicon:** team@limicon.org's Google account first, then Cloudflare, Supabase, Stripe and Postmark, for everyone who can sign in to them.
- [ ] **Set a monthly spend limit in the Claude Console** before AI search is turned on. First, get the team's payment card added to the account.

## Statistics

- [ ] **Have the team's Privacy Policy cover usage statistics before registration opens.** Recording is already on. There's draft wording to start from: [`feature-analytics.md`](feature-analytics.md#privacy).
- [ ] **Email the mailing list the day registration opens.** The site's "Registration hasn't opened yet" box promises to notify people who sign up, and nothing sends that email automatically.
- [ ] **Look at each Insights tab on the live site,** and check that "Count my visits in Limicon's statistics" in the member Settings stays off when it's turned off.

## Google sign-in

- [ ] **After limicon.org switches to the new site (planned for the week of 2027-01-04), ask Google to verify the Limicon brand,** so its sign-in screen can say Limicon instead of a long supabase.co address. It's free. If the long address still shows afterward, a Supabase custom domain such as `auth.limicon.org` costs $10 a month. Details: [`config-googlecloud.md`](config-googlecloud.md#where-things-live).

## Google Calendar

- [ ] **At launch, switch from the old Google calendar to Limicon Schedule.** Steps: [`feature-calendaring.md`](feature-calendaring.md#before-and-at-launch).

## Postmark

- [x] **Raise Supabase's sign-in email limit to 200 an hour,** under **Authentication → Rate Limits**. Details: [`config-supabase.md`](config-supabase.md#sign-in-email).
- [ ] **Have the team's Privacy Policy say that emails track opens and link clicks.** Details: [`config-postmark.md`](config-postmark.md#tracking).
- [ ] **Ask Postmark support again for the Bulk API on or after 2027-02-08.** They declined the 2026-12-08 request until the account has 60 days of sending history. Nothing waits on it: the app can send Announcements emails and newsletters through the batch API meanwhile. Details: [`config-postmark.md`](config-postmark.md#setting-it-up).

## Supabase

- [x] **Paste the new sign-in email into Supabase.** James messaged you about this. Under **Authentication → Emails → Templates**, put the subject "Sign in to Limicon" and everything in [`sign-in.html`](../supabase/templates/sign-in.html) into both **Magic link or OTP** and **Confirm sign up**. Then you can test it by asking for a sign-in link on a computer and opening it on a phone. Details: [`config-supabase.md`](config-supabase.md#sign-in-email).

- [x] **Paste the sign-in email into Supabase again,** now that it has a code for the LIMICON app on phones. Same places as above: everything in [`sign-in.html`](../supabase/templates/sign-in.html) into both **Magic link or OTP** and **Confirm sign up**. Until then, members who sign in by email can't sign in inside the app on an iPhone.

## Stripe

- [ ] **Check the ticket tiers and prices** under **Admin → Limicon Events → Tickets** before the first admin registers.
- [ ] **After the first admin pays, check it went through:** Stripe's page had no "Sandbox" badge, the site said "Thank You!", Stripe emailed a receipt, and the webhook's page in Stripe shows the event delivered. Details: [`feature-tickets.md`](feature-tickets.md#setting-up-stripe).

## Liminal Calendar

- [ ] **Ask Erik to connect liminalcalendar.com,** and to agree to adding `https://liminalcalendar.com/auth/callback` and `https://liminalcalendar.com/auth/callback\?next=**` to Supabase's allowed sign-in addresses. Steps: [`feature-liminal-calendar.md`](feature-liminal-calendar.md#setup-outside-the-code).
- [ ] **Add `https://app.liminalcalendar.com/auth/callback` and `https://app.liminalcalendar.com/auth/callback\?next=**` to Supabase's allowed sign-in addresses** (Authentication → URL Configuration → Redirect URLs), when connecting the test address.
- [ ] **When Limicon starts, switch liminalcalendar.com to the app.** Erik's site stays up until then. Steps: [`feature-liminal-calendar.md`](feature-liminal-calendar.md#setup-outside-the-code).
- [ ] **Save Supabase's secret key as a Worker secret** for one-click sign-in, once the domain is connected. Steps: [`feature-liminal-calendar.md`](feature-liminal-calendar.md#setup-outside-the-code).
- [ ] **Have the team update the Privacy Policy** before members join Liminal Calendar: one account works on Limicon and Liminal Calendar, and the Liminal Calendar Manager sees members' names, emails, join dates and roles.

## Members

- [x] **Make a Cloudflare API token for My matches,** with only **Workers AI: Read** on Limicon's account, and save it as the `WORKERS_AI_TOKEN` Worker secret. Until then the Matches tab says matching isn't working. Details: [`feature-profiles.md`](feature-profiles.md#my-matches).
- [ ] **Set up a Claude Console account for Limicon and save its API key.** Sign up at platform.claude.com with a Limicon address such as team@limicon.org (not a personal account), add Limicon's card with a monthly spend limit, create a key, and have an agent run `npm run secret:put ANTHROPIC_API_KEY` for you to paste it into. Until then the Filter's AI search uses exact words, and the Matches tab has no sentence on each person and no distances. Details: [`feature-profiles.md`](feature-profiles.md#finding-members).
- [ ] **Have the team's Privacy Policy say what AI matching sends where:** profiles of members who allow it go to Anthropic (Claude) and Cloudflare (Workers AI), and Settings turns it off. Details: [`feature-profiles.md`](feature-profiles.md#ai-matching).

## Community

- [ ] **Decide with the team who handles a Community report about an admin.** For now every admin sees every report, so that admin can see who reported them and mark the report addressed. Details: [`feature-community.md`](feature-community.md#reports).

## Session forms

- [ ] **Say how people's information is used on the Session Host Feedback and Session Participant Feedback forms.** First the team decides how it will use, share and keep answers and voice notes, including reports of tensions. Then both forms say so, where members see it before they submit. The decisions should cover:
  - who can read the answers and play the voice notes
  - whether anything is shared beyond the Organizing Team, and whether names go with it
  - how long answers and voice notes are kept. The admins' Archive keeps earlier versions of submitted forms, and voice notes submitted with them, with no end date
  - whether the Privacy Policy needs to change to match
- [ ] **Make sure the team hears about reported tensions.** Nobody is told yet when a host asks for support. Details: [`feature-sessions.md`](feature-sessions.md#to-do).

## FAQ

Edit answers in Admin > FAQ.

- [ ] **Update "How is my personal data used?"** once the new Privacy Policy is ready. It compares with "last year" and mentions the network map and Miro.
- [x] **Answer "Why can't I access the Limicon 2026 Calendar?"** It's a draft that says "To be written." Write the answer, update the year if needed, then tick **Show on the public FAQ page** and save. How members get the calendar: [`feature-calendaring.md`](feature-calendaring.md#google-calendar).
- [x] **Check the answers carried over from limicon.org.** The ones most likely to be out of date:
  - "How can I propose a session?" says people get an email about it after registering, and links to the old Co-Create page. In the app, members use **Host a session** in the Members area
  - "Can I bring a friend?" mentions the network map
  - "Will the sessions be recorded?" says "Limicon 2026"
  - "Where does the money from ticket sales go?" names Zoom, Miro and website hosting. Check that the list is right
