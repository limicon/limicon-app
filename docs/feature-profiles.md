# Profiles and All members

Each member has a profile that other members see (PRD PRO-1 to PRO-4). Profiles are never public: they live in the Members area, which only current ticket holders and admins can open, and only current members' profiles open.

## Pages

| Address | What it is |
| --- | --- |
| `/members/people` | The Members page's **Members** tab: all members, A to Z by first name, also opened by Community Discussions' **View all members**, under the Filter bar |
| `/members/people?q=…` | The members who best fit a search, matched by AI, or by exact words for members who chose no AI ([Finding members](#finding-members)) |
| `/members/people/matches` | The **My matches** tab: the signed-in member's most and least alike members ([My matches](#my-matches)), saved for the day. When nothing is saved yet, it runs matching through `/members/people/matches/data` |
| `/members/people/map` | The **Network map** tab ([`feature-network-map.md`](feature-network-map.md)) |
| `/members/people?keyword=…` | Everyone with that skill, interest or project keyword |
| `/members/people/:profileId` | A member's profile |
| `/members/profile` | The signed-in member's profile editor |
| `/members/music/…` | The songs on members' profiles, and where the editor uploads them |
| `/members/settings` | Their time zone (docs/feature-sessions.md), whether their profile shows their email, RSVPs and recent activity, whether others can message them, whether they're listed under All members, and how much AI they want ([AI integration](#ai-integration)). **Deactivate my account** is at the foot (docs/feature-admin-console.md → Access) |

The picture menu at the top right of every Members page (docs/feature-community.md) opens View Profile, Edit Profile, Settings, Accessibility (docs/feature-admin-console.md), Take the tour, Change my experience ([Experience](#experience)), the Incident Report and, last, Sign out. The knot beside the bell (in the drawer on phones) goes to the public website. Names on Community and Updates posts and comments link to their profiles.

## The profile page

From the top:

- **Background.** A banner across the top, when the member chose one in the editor: a photo they uploaded, a solid color or a two-color gradient. The editor suggests colors and gradients from Limicon's palette and has a color picker for any other. The picture overlaps the banner's lower edge, and the name and other text sit below it, so no photo or color can make them hard to read. The banner is 3:1 in the editor and on the profile. Photos upload through `/upload/photo` as they are and fill the banner, trimmed to fit; members drag the photo in the editor's preview (or use the arrow keys) to choose which part shows, saved as a position. The editor's first section holds the picture, background and music together. `app/lib/profile-background.ts` checks and draws the background and works out the drag.
- **Picture, name, headline, titles and business, location.** Titles (up to five) show joined with "·", followed by "at" and the business name when there is one. The business name is optional and hidden when blank. Members without a picture show their initials. Members add a picture in the editor: the photo cropper opens with a dotted circle to zoom and place it in, or Fit the whole photo, and an 800 × 800 JPEG uploads ([`feature-sessions.md`](feature-sessions.md), Photos). Sessions without a photo of their own show their creating host's picture on the schedule.
- **Music.** A speaker button at the top right, only when the member added a song. See [Music](#music).
- **Buttons.** Message, when the member allows messages, which opens a private chat with them ([`feature-community.md`](feature-community.md#chats)); Email, only when the member ticked "Show my email address on my profile" (off by default); Visit website, for their first link set to Website. On their own profile, members see Edit your profile instead of Message.
- **Link icons.** Up to ten links, each with its platform's icon, named when pointed at. Members pick the platform from a list and type an address, @handle or username; "Website (full URL)" takes any address and shows a globe. The first website gets the Visit website button instead of an icon, so it isn't shown twice. `app/lib/profile-links.ts` holds the platforms and turns what was typed into an https address, refusing addresses on another site for a named platform and anything that isn't http(s). The icons are Font Awesome Free paths copied into `app/lib/icons.ts`.
- **Bio.** The member's own words about themselves, up to 1,000 words of plain text, shown in paragraphs where they left a blank line. The editor counts words as they type. The headline is the short bio of PRD PRO-1 and this is its extended bio. Hidden when blank.
- **Skills and interests.** Typed freely; Enter or a comma makes each one a chip. They're stored with a lower-cased `key`, so "Permaculture" and "permaculture" are one keyword. Each chip opens All members filtered to that keyword. They show in the member's own order: in the editor, chips drag into place, or move with the arrow keys from their handle (`app/components/use-reorder.tsx`).
- **Projects.** Up to five, each with a few comma-separated keywords (shown as chips that also filter All members), a description and an optional link, shown as **Explore this project** with the site's name. They drag into order in the editor as keywords do.
- **RSVPs.** Only when the member ticked "Show my RSVPs on my profile" (off by default): the current edition's published sessions they have a place at, under Upcoming (soonest first) and Past (most recent first), each linking to its page, with times in the viewer's zone. Waitlisted RSVPs stay private, since they may never become a place. `listProfileRsvps` checks the member's choice itself.
- **Recent activity.** The member's ten latest posts and comments in Community and on Updates, linking to the post. "Show my recent activity on my profile" is on by default; turning it off removes the section for everyone, the member included. The posts and comments stay where they were made. `listRecentActivity` checks the choice itself.

## Music

Members can add one song in the editor. It plays once when someone opens their profile. The button shows a speaker with sound waves while it plays, and an x when it's off; clicking it stops the song or plays it from where it stopped.

Browsers decide whether sound may start by itself, and many block it until the viewer has clicked something on the site. A profile opened from a name within the site usually plays right away. One opened from a pasted link, or reloaded, may start on the x, and the song plays when the viewer clicks it. If the song can't load, the button goes away.

Songs are uploaded MP3, M4A or WAV files up to 10 MB, types every current browser plays, checked by their first bytes. The editor asks members to add only music they have the right to share. A link to Spotify or YouTube wouldn't work here: both require their own visible player.

`app/routes/members/profile-music.ts` stores songs under `music/` in the media bucket and plays them only to members, while they're on a current member's profile; before saving, only the uploader can play one. The editor's save accepts only a song that member uploaded. Old songs aren't kept: saving deletes a replaced or removed song's file, and the archive logs that the song changed, without the recording. The route answers Range requests, which Safari needs to play audio. `app/lib/profile-music.ts` holds the limits and types.

## Finding members

All members opens with one long **Filter:** bar and no list of keywords, which would grow too long to read. Members search by name, company, skills, interests, projects or anything else on a profile, in their own words ("someone in the Midwest who is working on regenerative farming") or as a few keywords. The member's [AI integration](#ai-integration) setting decides whether the Filter uses AI: the hint in the box reads "AI-assisted search for better connections", or "Search by exact words" for members who chose No integration. Under the bar, a line links to Settings to change it.

With AI, the page lists up to 20 members who fit, best match first, each with their picture, name, headline and location, a percentage match, and a sentence or two on why they fit. Members scoring under 20% are left out. `app/lib/member-match.server.ts` sends Claude (Haiku 5.5, the low-cost model, at medium effort with structured output) the profile of every listed member at Full integration ([AI integration](#ai-integration)), except the searcher's: name, headline, titles, business, location, skills, interests, projects and bio. Emails, links and members who chose not to be listed never go. The profiles block is cached for five minutes, so searches in a row cost less. The answer is checked: only members who were sent, each once, scores held to 0–100. Under the matches, **More members with your exact words** lists members below Full integration who have every word of the search, so they can still be found.

Without AI, the page lists, A to Z, members whose profile has every word of the search as a whole word ("farm" doesn't find "farming"), anywhere in their name, headline, titles, business, location, keywords, projects or bio (`app/lib/member-search.ts`, `listDirectory`).

Members can search as often as they like. AI search needs the Worker secret `ANTHROPIC_API_KEY`. Without it, or when the Claude API fails or declines a search, the search uses exact words, and says why.

## My matches

The Members page has three tabs under its heading: Members, Network map and My matches. Each is a page of its own (`app/components/people-tabs.tsx`). The **My matches** tab shows the five members whose profiles are most like the member's own and the five least like it, each with a percentage match, a sentence from Claude on what they share or what the other brings, and roughly how far away they live. Each one's picture and name open their profile, and a chat icon opens a private chat with them when they allow messages. **Order by** switches between Best match and Closest to me (members whose distance is unknown go last). The least alike come with a few words on Limicon as a chance to break out of your comfort zone and get to know people different from you. Members below Full integration see why they aren't in it, with a button to the AI section of their Settings (`/members/settings#ai`), and aren't anyone's match.

Matching runs once a day per member. The first opening each day, in the member's time zone, runs it and saves the result in `member_match_results`; later openings that day show the saved result at once, with members who have since left, stopped being listed or chosen less AI taken out, and everyone's current name and picture. Editing one's own profile runs it again the same day. A run whose sentences from Claude failed is shown but not saved, so the next opening tries again.

When nothing is saved for today, the tab opens at once with a progress bar, **Calculating your best matches…**, and runs matching through `/members/people/matches/data` (`app/lib/member-matching.server.ts`). Matching can't say how far along it is, so the bar eases toward 90% over the usual few seconds, slowing as it goes, then fills and gives way to the results. Screen readers hear only that it's working; under reduced motion it steps once a second instead of gliding.

- Each profile is a vector from Workers AI's Qwen3 embedding model (`@cf/qwen/qwen3-embedding-0.6b`, 1,024 numbers), made from the headline, titles, business, skills, interests, projects and bio, but not the name or location (`matchingText` in `app/lib/member-matching.ts`). `profile_matching` stores the vectors with pgvector, with a hash of the text, so only changed profiles are embedded again.
- The percentage is the cosine similarity of the two vectors, times 100.
- Claude Haiku places each location on a map, once per change, and the distance is the straight line between the two, in miles. Locations it can't place, such as "remote", have no distance.
- Every run also deletes the vectors of members who stopped being listed or matched.

Matching needs the Worker secret `WORKERS_AI_TOKEN`, a Cloudflare API token with **Workers AI: Read** on Limicon's account; without it, or when Workers AI fails, the section says matching isn't working. Without `ANTHROPIC_API_KEY` matches have no sentence and no distance.

## AI integration

Settings asks "How much do you want to integrate AI into your Limicon experience?" on a slider (`app/components/ai-integration-field.tsx`), with three stops: **No integration**, **Privacy protected** and **Full integration**, which is where it starts. Some members are against AI altogether, and some don't want their information sent to an AI service but don't mind AI helping otherwise, so each step shows what it means: every AI feature is listed under the slider, one a line, with a tick for what the chosen level includes and the rest crossed off.

| Feature | No integration | Privacy protected | Full integration |
| --- | --- | --- | --- |
| Search All members by meaning (only what the member types is sent) | | ✓ | ✓ |
| Being found by others' AI searches (AI reads their profile) | | | ✓ |
| The My matches tab | | | ✓ |
| Why each match fits, and matches by distance | | | ✓ |

Only Full integration lets AI read a member's profile. Below it, their stored vector, map place and saved matches are deleted at once, and other members find them only through exact words and keywords. `profiles.ai_integration` holds the choice (`none`, `private`, `full`), and `app/lib/ai-integration.ts` lists the levels and features; every query and feature that feeds AI asks it (`readsProfile`, `searchesWithAi`, `listMatchCandidates`, `listMatchingProfiles`). A new AI feature joins the list there with the lowest level that includes it, so the slider shows it.

## Privacy choices

Settings holds these choices, besides [AI integration](#ai-integration): "Count my visits in Limicon's statistics" (on by default; off, what's recorded never says it was them, [`feature-analytics.md`](feature-analytics.md#privacy)), "Show my email address on my profile" and "Show my RSVPs on my profile" (both off by default), "Show my recent activity on my profile" (on by default), all three also in the editor, where members fill in their profile; "Let members send me private messages" and "List me under All members" (both on by default, PRD PRO-3). Members who aren't listed still have a profile that opens from their name, for example beside a post. All members never shows emails (PRO-2).

## Experience

Each member chooses how the Members area looks: Simple, Dreamy or Immersive. Every experience has the same pages; only the look changes. Simple is a dusk-blue sky warming to a gold dawn, with drifting lights behind an ink-blue glass menu and a parchment glass sheet under each page (`app/components/members-sky.css`). On phones (under 768 pixels wide) the side menu becomes a top bar: ☰ on the left drops down every page, with the Limicon home page last, and the bell, chats and profile sit on the right. Dreamy is the same layout over a photo that follows the member's own day: the knot in its sunlit cave from sunrise to sunset, and by night from sunset to sunrise. Screens held upright have their own pair of photos. In each pair the knot and the waterline are in exactly the same place, so only the light changes; a new photo needs lining up with its partner the same way. The sun is estimated from the browser's clock and time zone, with no location asked (`isDaylight` in `app/lib/experience.ts`). Immersive drops the side menu for a top bar. Members home is a cliff of six glowing doorways (Updates, All members, Host a session, Community Discussions, Schedule and Session forms), with the dashboard in a glass panel beside them, or under them on narrow and portrait screens. A doorway with something new since the last visit glows and shows how much; Host a session and Schedule stay dark while they're closed. Going through one zooms toward it. Session forms opens the page of a form the member still owes (or the first form in the menu when they owe none), listing their open forms and then the ones they've submitted, rather than one session's form. Every other page sits in a place of its own, a full-screen photo with the page on the right, on glass clear enough to show it, and **← Members home** goes back. The Members tabs sit by the tree, and each person's profile in the grotto. **Doorways** in the top bar lists every page, as Simple's side menu does; Members home, which is the doorways, doesn't have it. Which photo goes with which page, and where the doorways sit on the photo at any window size, are in `app/lib/immersive.ts`; the doorways are `app/components/doorways.tsx`. Wherever a photo sits behind the page, a small **view page image** link shows it: at the foot of the menu in Dreamy, whose photo is the same on every page, and at the bottom left of Immersive's places, on the bare photo beside the page: it fades the page away to show the whole photo, and a click anywhere or Escape brings the page back (`app/components/page-image-peek.tsx`).

Members choose on a slider, "How would you like to experience the site?" (`app/components/experience-picker.tsx`). It comes up after "Welcome to Limicon" at the end of registration, before the tour, and on Members home for anyone who left before choosing. The area shows Simple until then. Moving the slider previews each look behind it; **Use this view** saves the choice to `profiles.experience` through `/members/experience`, so it follows the member to every device. Phones (700 pixels wide or less) can't use Immersive, which is too fiddly there: their slider runs from Simple to Dreamy, and a member who chose Immersive sees Dreamy on a phone while the choice stays, so a computer still opens Immersive (`shownExperience`). Change my experience, in the picture menu, brings the slider back, with Cancel to keep the current look. The admin console keeps its own look regardless.

## Dashboard

Members home is the member's own dashboard of widgets, straight on the sky rather than on a page sheet (`app/routes/members/home.tsx`, `app/components/dashboard.tsx`). Under "Welcome to Limicon 2027" a line says what the widgets count from: "New since your last visit, Tuesday evening", or "New this past week" on a first visit.

- **Limicon Updates** is always first, full width, with the newest Updates posts by others side by side. Members can't move or hide it.
- **Help Shape Limicon** comes next, full width and glowing warm gold, an invitation to share thoughts rather than a to-do list, with "N to share" beside its title, only when the member has a Host Feedback, Session Harvest or session content form still to submit. Each line opens that session's form. Admins hiding a form in Admin → Forms takes it off.
- The rest are the member's to arrange, in two columns read across (left, right, left, right): Upcoming sessions (published sessions starting in the next 24 hours, marking the ones they're going to), New sessions added, New content, Replies & mentions, New posts and Who joined (the first six, then "and N more" to All members). The default order is that one.
- **Network map** is always last, marked coming soon.

**Edit dashboard** turns each widget into a dashed title to drag (or move with the arrow keys: left and right one place, up and down two) with a Hide link; hidden widgets are listed A to Z on the right, and choosing one adds it at the bottom. Every change saves at once to `profiles.dashboard_widgets` through `/members/dashboard` (null means the default; a widget left out is hidden). `app/lib/dashboard.ts` holds the widget list and order rules; `app/lib/dashboard.server.ts` reads each widget's items.

"Since your last visit" comes from `profiles.home_seen_at` and `previous_visit_at`: opening Members home more than an hour after the last time starts a new visit, so moving around the Members area doesn't empty the widgets. New sessions count from when they were created, since sessions keep no publish time. Every widget shows only what every member may see; Replies & mentions lists the member's own mention, @everyone, comment and reply notifications.

Members home has no boxes for each area: the menu holds them, with Members (All members) after Community Discussions, and under a line each form the member can fill in (the feedback forms once one is open to them, under short names that fit on one line such as Host Feedback and Submit Content (`FEEDBACK_KINDS[kind].menu`), with their counts, and the forms admins added). The Incident Report is in the picture menu instead.

## Email notifications

Settings asks "Email me notifications" (on by default), and under it which ones: a new post on Updates (on by default; not comments on posts), someone mentions me, someone replies to my comment, someone comments on my post, and an admin tags @everyone (all off by default). `profiles.email_notifications` and `email_notify` hold the choices; `app/lib/email-choices.ts` lists them. Turning email off greys out the list and keeps the saved choices for later. A poster can email an Updates post to all members regardless of these choices, for notices everyone needs ([`feature-updates.md`](feature-updates.md#emailing-a-post)). When Postmark has stopped sending to the member (they unsubscribed, their address bounced or they marked an email as spam), Settings starts with **You aren't getting some of our emails**, listing what stopped, and **Resubscribe me** lifts every stop Postmark allows and turns the matching choices back on; a spam complaint can't be lifted, so it asks them to email team@limicon.org about another address. Each notification email waits ten minutes after the notification and isn't sent if the member has read it in the app by then ([`feature-admin-console.md`](feature-admin-console.md#emails-campaigns-and-automations)).

## Data

New `profiles` columns: `headline`, `bio`, `location`, `business_name`, `titles`, `show_email`, `show_rsvps`, `show_activity`, `music_key`, `background_photo_key` with `background_photo_x` and `background_photo_y` (the photo's position as background-position percentages; empty means centered), and `background_colors` (one color for solid, two for a gradient; never set alongside a photo). `profile_links`, `profile_keywords` and `profile_projects` hold the lists, each in the member's order. Saving the editor updates the member's profile in one transaction, leaving alone the choices that are only in Settings. It replaces the links, the keywords or the projects only when that list changed, so the archive logs real changes. `app/lib/profiles.server.ts` reads and writes them, and `app/lib/profile-form.ts` checks the editor's form.
