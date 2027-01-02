# Profiles and All members

Each member has a profile that other members see (PRD PRO-1 to PRO-4). Profiles are never public: they live in the Members area, which only current ticket holders and admins can open, and only current members' profiles open.

## Pages

| Address | What it is |
| --- | --- |
| `/members/people` | The Members page's **Members** tab: who has joined since the member last looked ([New members](#new-members)), then all members, A to Z by first name, or by `?sort=joined` (most recently joined) or `?sort=updated` (profiles most recently changed), opening in the order the member last used ([Remembered sorting](#remembered-sorting)); also opened by Community Discussions' **View all members**, under the Filter bar |
| `/members/people?q=…` | The members who best fit a search, matched by AI, or by exact words for members who chose no AI ([Finding members](#finding-members)) |
| `/members/people/matches` | The **My matches** tab: the signed-in member's most and least alike members ([My matches](#my-matches)), saved for the day. When nothing is saved yet, it runs matching through `/members/people/matches/data`. `/members/people/matches/changes` tells the dashboard whether the top or bottom matches differ from the ones last shown |
| `/members/people/map` | The **Network map** tab ([`feature-network-map.md`](feature-network-map.md)) |
| `/members/people?keyword=…` | Everyone with that skill, interest or project keyword |
| `/members/people/:profileId` | A member's profile |
| `/members/profile` | The signed-in member's profile editor |
| `/members/music/…` | The songs on members' profiles, and where the editor uploads them |
| `/members/settings` | Their time zone (docs/feature-sessions.md), whether their profile shows their email, RSVPs and recent activity, whether others can message them, whether they're listed under All members, and how much AI they want ([AI integration](#ai-integration)). **Deactivate my account** is at the foot (docs/feature-admin-console.md → Access) |

The picture menu at the top right of every Members page (docs/feature-community.md) opens View Profile, Edit Profile, Settings, Accessibility (docs/feature-admin-console.md), Take the tour, Change my experience ([Experience](#experience)), Get the phone app, the Incident Report and, last, Sign out. Nothing is listed in both it and the side menu, so neither gets crowded: a new item goes in one of them. Only Immersive's home, which has no side menu, adds Members, Stitchfest, Contact and Share Limicon to it. The knot beside the bell goes to the public website. Names on Community and Announcements posts and comments link to their profiles.

## The profile page

From the top:

- **Picture, name, headline, titles and business, location.** Titles (up to five) show joined with "·", followed by "at" and the business name when there is one. The business name is optional and hidden when blank. Members without a picture show their initials. Members add a picture in the editor: the photo cropper opens with a dotted circle to zoom and place it in, or Fit the whole photo, and an 800 × 800 JPEG uploads ([`feature-sessions.md`](feature-sessions.md), Photos). Sessions without a photo of their own show their creating host's picture on the schedule.
- **Music.** A speaker button at the top right, only when the member added a song. See [Music](#music).
- **Buttons.** Message, when the member allows messages, which opens a private chat with them ([`feature-community.md`](feature-community.md#chats)); Email, only when the member ticked "Show my email address on my profile" (off by default); Visit website, for their first link set to Website. On their own profile, members see Edit your profile instead of Message.
- **Link icons.** Up to ten links, each with its platform's icon, named when pointed at. Members pick the platform from a list and type an address, @handle or username; "Website (full URL)" takes any address and shows a globe. The first website gets the Visit website button instead of an icon, so it isn't shown twice. `app/lib/profile-links.ts` holds the platforms and turns what was typed into an https address, refusing addresses on another site for a named platform and anything that isn't http(s). The icons are Font Awesome Free paths copied into `app/lib/icons.ts`.
- **Bio.** The member's own words about themselves, up to 1,000 words of plain text, shown in paragraphs where they left a blank line. The editor counts words as they type. The headline is the short bio of PRD PRO-1 and this is its extended bio. Hidden when blank.
- **Skills and interests.** Typed freely; Enter or a comma makes each one a chip. They're stored with a lower-cased `key`, so "Permaculture" and "permaculture" are one keyword. Each chip opens All members filtered to that keyword. They show in the member's own order: in the editor, chips drag into place, or move with the arrow keys from their handle (`app/components/use-reorder.tsx`).
- **Projects.** Up to five, each with a few comma-separated keywords (shown as chips that also filter All members), a description and an optional link, shown as **Explore this project** with the site's name. They drag into order in the editor as keywords do.
- **RSVPs.** Only when the member ticked "Show my RSVPs on my profile" (off by default): the current edition's published sessions they have a place at, under Upcoming (soonest first) and Past (most recent first), each linking to its page, with times in the viewer's zone. `listProfileRsvps` checks the member's choice itself.
- **Recent activity.** The member's ten latest posts and comments in Community and in Announcements, linking to the post. "Show my recent activity on my profile" is on by default; turning it off removes the section for everyone, the member included. The posts and comments stay where they were made. `listRecentActivity` checks the choice itself.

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

### New members

At the top of the Members page, above the Filter, a box of its own shows who has **joined since you last looked**, newest first: six, with a button for the rest. It's there every time, to encourage members to look through people, and says so when nobody is new. They're in All members below as well. Members who don't list themselves, and the member's own profile, are left out. A search or a keyword hides the box and doesn't count as looking.

`members_page_looks` keeps when each member last looked and when the visit before ended (`app/lib/members-look.server.ts`). As on the dashboard, opening the page more than an hour after the last time starts a new visit, so opening a profile and coming back doesn't empty the box. A first look shows the past week, or everyone since the last visit to the dashboard if that was longer ago, so nobody the dashboard counted is missing.

### Remembered sorting

A list people can sort opens in the order each person last used, on any device: Members, Community Discussions, the console's Users (with its direction) and Liminal Calendar's View members. Someone who has never sorted it gets its default. An address that names an order (`?sort=`) wins and becomes the remembered one, so links from elsewhere, such as the dashboard's **See who's new**, leave it out. Searches, filters and page numbers aren't remembered.

`list_sorts` holds one row per person and list. A new sortable list adds its name to `SortedList` (`app/lib/list-sort.ts`) and its loader calls `openSort` (`app/lib/list-sort.server.ts`). Its links must name every order, the default included, since the plain address means "as I left it".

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

Each member chooses how the Members area looks: Simple, Dreamy or Immersive. Every experience has the same pages; only the look changes. Simple is a dusk-blue sky warming to a gold dawn, with drifting lights behind an ink-blue glass menu and a parchment glass sheet under each page (`app/components/members-sky.css`). On phones (under 768 pixels wide) the side menu becomes a top bar: ☰ on the left drops down every page, and the knot, bell, chats and profile sit on the right. Dreamy is the same layout over a photo that follows the member's own day: the knot in its sunlit cave from sunrise to sunset, and by night from sunset to sunrise. Screens held upright have their own pair of photos. In each pair the knot and the waterline are in exactly the same place, so only the light changes; a new photo needs lining up with its partner the same way. The sun is estimated from the browser's clock and time zone, with no location asked (`isDaylight` in `app/lib/experience.ts`). Immersive drops the side menu for a top bar. Members home is a cliff of six glowing doorways (Updates, Content, Host a session, Community Discussions, Schedule and Session forms), with the dashboard in a glass panel beside them, or under them on narrow and portrait screens. A doorway with something new since the last visit glows and shows how much; Host a session and Schedule stay dark while they're closed. Going through one zooms toward it. Session forms opens the page of a form the member still owes (or the first form in the menu when they owe none), listing their open forms and then the ones they've submitted, rather than one session's form. Every other page sits in a place of its own, a full-screen photo with the page on the right, on glass clear enough to show it, and **← Members home** goes back. The Members tabs sit by the tree, and each person's profile in the grotto. **Doorways** in the top bar lists every page, as Simple's side menu does; Members home, which is the doorways, doesn't have it. What has no doorway (Members, Stitchfest, Contact and Share Limicon) is in the picture menu there, and only there. Admins have an **Admin** button in the top bar on every page. Which photo goes with which page, and where the doorways sit on the photo at any window size, are in `app/lib/immersive.ts`; the doorways are `app/components/doorways.tsx`. Wherever a photo sits behind the page, a small **view page image** link shows it: at the foot of the menu in Dreamy, whose photo is the same on every page, and at the bottom left of Immersive's places, on the bare photo beside the page: it fades the page away to show the whole photo, and a click anywhere or Escape brings the page back (`app/components/page-image-peek.tsx`).

Members choose on a slider, "How would you like to experience the site?" (`app/components/experience-picker.tsx`). It comes up after "Welcome to Limicon" at the end of registration, before the tour, and on Members home for anyone who left before choosing. The area shows Simple until then. Moving the slider previews each look behind it; **Use this view** saves the choice to `profiles.experience` through `/members/experience`, so it follows the member to every device. Phones (700 pixels wide or less) can't use Immersive, which is too fiddly there: their slider runs from Simple to Dreamy, and a member who chose Immersive sees Dreamy on a phone while the choice stays, so a computer still opens Immersive (`shownExperience`). Change my experience, in the picture menu, brings the slider back, with Cancel to keep the current look. The admin console keeps its own look regardless.

## Dashboard

Members home is a stack of boxes, straight on the sky rather than on a page sheet (`app/routes/members/home.tsx`, `app/components/dashboard-boxes.tsx`). A box with several items sets them side by side with a line down between them, or stacks them with a line across where it's narrow. With at least 720 pixels for the boxes, What's happening at Limicon right now? sits beside Limicon Announcements in two equal columns, wherever it comes in the member's order; narrower, as on phones and in Immersive's panel, every box is full width. In order:

1. **Limicon Announcements:** announcements the member hasn't read, newest first: three, with how many there are in all, or "No new announcements." They stay, visit after visit, until the member opens Announcements, from the box or the menu, which counts them all as read. A member's own posts aren't listed. Always first.
2. **What's happening at Limicon right now?** For someone with an hour free, such as a lunch break: sessions under way or starting within 60 minutes, or a line saying there are none. A card opens the session's page. Its button is **RSVP & Join**, **Join** for members already going, or **RSVP** until 15 minutes before the start, when joining opens, and for in-person sessions.
3. **What has happened since I last checked?** New sessions, new members and, for members at full AI integration, My matches, each headed by a link to its page. New members leads to the Members page, which has them at the top.
4. **Help Shape Limicon:** the Choose Your Own Adventure form while admins show it, Host a session, and Co-Creation Meetings, which lists the next three. Those are ordinary sessions, known by "Co-Creation" in the title. **Submit suggestions** opens **Co-Creation Meeting Input**; what members send is in the console under Forms → Co-Creation Requests and Urgent tasks, with their name. The form also has a page of its own, `/members/co-creation`, for the link admins share.
5. **Session Harvest:** Session Host Feedback, Session Participant Feedback and Submit Session Content, each with the sessions the member hasn't finished it for. A form admins hide leaves the box.
6. **Stitchfest:** a link to the Stitchfest page ([`feature-stitchfest.md`](feature-stitchfest.md)).
7. **Network map:** Coming Soon. Always last.

Above everything, until the member has a bio, a box says "Share about yourself, connect with others, and take part in member matching." with a **Create your profile** button. It shows on every visit and can't be hidden; only the bio clears it, and nothing else on the profile is asked for.

**Edit dashboard** turns each box into a dashed title to drag (or move with the arrow keys) with a Hide link; hidden boxes are listed A to Z on the right, and choosing one adds it at the bottom. Every change saves at once to `profiles.dashboard_widgets` through `/members/dashboard` (null means the default; a box left out is hidden; a list with no box that exists now also means the default). `app/lib/dashboard.ts` holds the boxes and order rules; `app/lib/dashboard.server.ts` reads what they show.

"Since I last checked" comes from `profiles.home_seen_at` and `previous_visit_at`: opening Members home more than an hour after the last time starts a new visit, so moving around the Members area doesn't empty the box. A first visit counts the past week. New sessions count from when they were created, since sessions keep no publish time.

**Changed matches** are measured from the last time the member opened My matches, whatever day that was, and count only when different people are among the top or bottom ones. The check runs after the page opens, embeds only profiles that changed, writes no sentences and saves nothing. Once My matches has been opened, it shows the same people all day, so nothing counts as changed until the next.

Members home has no boxes for each area: the menu holds them, with Members (All members) after Discussions (Community Discussions, shortened to fit on one line), and under a line each form the member can fill in (the feedback forms once one is open to them, under short names that fit on one line such as Host Feedback and Submit Content (`FEEDBACK_KINDS[kind].menu`), with their counts, and the forms admins added), with Stitchfest right under Choose Your Own Adventure. **Contact**, which opens the letter to the Organizing Team, and **Share Limicon** come after them. The Incident Report is in the picture menu instead.

## Notifications

Settings lists what a member can hear about, with a checkbox for **Email** and one for **Phone** ([`feature-phone-app.md`](feature-phone-app.md)): a new post in Announcements (not comments on posts), someone mentions me, someone replies to my comment, someone comments on my post, and an admin tags @everyone. By email only the first starts ticked. `profiles.email_notifications` and `email_notify` hold the email choices; `app/lib/email-choices.ts` lists them. Unticking every email turns `email_notifications` off and keeps the last choices saved, for **Resubscribe me** to bring back. A poster can email an Announcements post to all members regardless of these choices, for notices everyone needs ([`feature-updates.md`](feature-updates.md#emailing-a-post)). When Postmark has stopped sending to the member (they unsubscribed, their address bounced or they marked an email as spam), Settings starts with **You aren't getting some of our emails**, listing what stopped, and **Resubscribe me** lifts every stop Postmark allows and turns the matching choices back on; a spam complaint can't be lifted, so it asks them to email team@limicon.org about another address. Each notification email waits ten minutes after the notification and isn't sent if the member has read it in the app by then ([`feature-admin-console.md`](feature-admin-console.md#emails-campaigns-and-automations)).

## Data

`profiles.profile_edited_at` is when the member last saved their profile or picture, for sorting by most recently updated; `updated_at` won't do, since it also moves with their settings. New `profiles` columns: `headline`, `bio`, `location`, `business_name`, `titles`, `show_email`, `show_rsvps`, `show_activity`, and `music_key`. The `background_photo_*` and `background_colors` columns hold banners members chose for a feature the app doesn't have; nothing reads or writes them. `profile_links`, `profile_keywords` and `profile_projects` hold the lists, each in the member's order. Saving the editor updates the member's profile in one transaction, leaving alone the choices that are only in Settings. It replaces the links, the keywords or the projects only when that list changed, so the archive logs real changes. `app/lib/profiles.server.ts` reads and writes them, and `app/lib/profile-form.ts` checks the editor's form.
