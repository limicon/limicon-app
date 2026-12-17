# Network map and the Members tabs

Status: **being built.** Step 1 (the tabs) is done. The rest is a plan.

The Members page (`/members/people`) becomes three tabs:

| Tab | Address | What it shows |
| --- | --- | --- |
| **Directory** | `/members/people` | Today's All members page: the Filter bar (AI or exact-word search), keyword links and the member list. Each member card gets **Message** and **Share connection** buttons. |
| **Matches** | `/members/people/matches` | Today's View my matches, now a full tab instead of a closed section. Each match gets a **Message** button. |
| **Network map** | `/members/people/map` | A force-directed map of members and the connections they've shared, adapted from the CHSF Platform. |

`/members/people/:profileId` stays the profile page, so `matches` and `map` are fixed addresses that win over it, as today.

## Decisions

- **Connections are one-sided.** A member shares how well they know someone without asking them. When both have shared, the map's edge uses the **average** of the two strengths. When only one has, it uses that one.
- **Notifications.** Sharing or updating a connection notifies the other member in their notifications (the bell and the dashboard feed).
- **Clicking an edge** shows the average strength and each person's "How are you connected?" note, with who wrote which. Every member can read them.
- **Being on the map means being in the directory.** Members who turn off "List me under All members" aren't on the map, and edges to them aren't shown. There's no separate switch.
- **The message pop-up is plain text,** with the person's picture and name at the top.
- **Map filters** are location, keyword, name and the AI Filter. A switch chooses **Highlight**, which dims and fades everyone who doesn't fit, or **Filter**, which takes them off the map while the filter is on.
- **The map opens centered on the viewer** and their connections.
- **Matches run once a day per member.** The first opening of the Matches tab each day runs matching and saves the result. Opening it again that day shows the saved result.

### What matching costs

One run of View my matches:

- Workers AI embeds only the profiles that changed since they were last embedded. Its 0.6B model costs a small fraction of a cent for a whole batch.
- Claude Haiku 5.5 places a location on the map only when it changes.
- Claude Haiku 5.5 writes the 10 sentences: about 4,000 to 20,000 tokens in (the member's profile and 10 others, depending on how long they are) and about 1,000 out, at $0.10 and $0.50 per million. That's **about $0.001 to $0.003 per run**.

So even 500 members opening Matches five times a day would cost around $3 to $8 a day without saving. Saving results for the day brings that under a dollar a day. More importantly, members don't wait several seconds each time they come back.

## Where it comes from

The CHSF Platform (`../CHSF Platform`, Astro on Cloudflare D1) already has this feature. Its own code was ported from the Festival platform ([`reference-festival.md`](reference-festival.md)).

| CHSF file | What we take |
| --- | --- |
| `NETWORK_MAP.md` | How the layout works and its settings. |
| `src/lib/network-map-layout.ts` (~980 lines) | The layout engine: spiral placement, backbone edges, hub handling, Louvain clusters, d3-force simulation, the gentle float after the layout settles. Plain TypeScript, so it ports nearly as is. |
| `src/lib/network-map-config.ts` | The layout's default settings and the legend. |
| `src/lib/connections.ts` | The four connection strengths, their labels and line widths. |
| `src/pages/stewards/network.astro` (~1,370 lines) | The map page: SVG rendering, pan, zoom, drag, the side panel, filters, full screen. It's DOM script inside Astro, so it gets rewritten as a React component. This is the most work. |
| `src/pages/stewards/directory.astro`, `src/pages/api/connections.ts` | The Share connection dialog and how it saves. |
| `src/lib/db.ts`: `getNetworkGraph`, `upsertConnection`, `listConnectionsFor` | The queries, rewritten for Postgres. CHSF keeps the stronger of two answers. We average them. |

New dependencies: `d3-force`, `graphology` and `graphology-communities-louvain`, the same ones CHSF uses.

### Connection strengths (from CHSF)

| Value | Label | Line width |
| --- | --- | --- |
| 1 | We've met once or twice | 1.5 |
| 2 | We connect a few times a year | 2.5 |
| 3 | We connect 1–2 times a month | 4 |
| 4 | We connect weekly or daily | 6 |

An average such as 2.5 draws a line width between the two neighbors, and the layout uses it as the edge's weight. "How are you connected?" is optional free text, up to 1,000 characters.

## Data

New migration:

- `public.member_connections`
  - `from_profile_id`, `to_profile_id`: uuid references to `profiles`, `on delete cascade`, with a check that they differ
  - `strength`: smallint, 1 to 4
  - `reason`: text, default `''`, up to 1,000 characters
  - `created_at`, `updated_at`
  - unique `(from_profile_id, to_profile_id)`, and an index on `to_profile_id`
- A `connection` kind for `public.notifications`, pointing at the member who shared. The dashboard's feed query (`app/lib/dashboard.server.ts`) adds it to the kinds it shows.
- `public.member_match_results`: one row per member with the day's result (JSON) and when it ran. A run on a new day in the member's own time zone replaces it.

Row-level security stays on with no policies, like every table (`strategy-security.md`). Server code checks permissions itself:

- A member can only write their own connections (`from_profile_id` is the viewer), and only to a member who is current and listed in the directory.
- The map shows only members who are current and `show_in_directory`, and only the edges between them.
- Saved matches are read only by their own member. Turning AI matching off deletes the row, like the stored vector.

`app/lib/connections.ts` holds the strengths, the average and the reason's clean-up. `app/lib/connections.server.ts` has `upsertConnection` (which also writes the notification), `deleteConnection`, `listMyConnections`, `getConnectionDetail` (both notes, for a clicked edge) and `getNetworkGraph`.

## Build plan

Each step ends with its tests green and can ship by itself.

1. **Tabs.** Add the tab bar to `people.tsx`. Turn `/members/people/matches` from a data endpoint into the Matches tab page, and add an empty Network map tab. Update the welcome tour and `feature-profiles.md` where they mention View my matches.
2. **Daily matches.** The `member_match_results` table. `findMyMatches` returns today's saved result when there is one, and otherwise runs and saves it. The tab still loads it after the page opens. While a run is under way, the tab shows a progress bar labeled **Calculating your best matches…** in place of today's "Comparing your profile…" sentence. Matching can't report how far along it is, so the bar eases toward about 90% over the usual run time, slowing as it goes, then fills and gives way to the results when they arrive. It's a `role="progressbar"` with no exact value, so screen readers hear that it's working, and it doesn't animate under `prefers-reduced-motion`. A saved result skips the bar. Tests for the same-day hit, the new-day rerun and the AI-off delete.
3. **Message pop-up.** A shared `MessageDialog` (native `<dialog>`, like the existing dialogs) with the person's picture and name above a plain text box. It posts to the existing chat action at `/members/chats/:profileId` with a fetcher, so blocks and "Let members send me private messages" still apply. It shows a sent message with a link to the chat, or the reason it wasn't sent. Add **Message** to Directory cards, AI search results and both match lists. Hide it on the member's own card.
4. **Connections data.** The migration, `connections.server.ts` and its tests: permissions, no self-connections, averaging, the notification, and a member who leaves the directory dropping off the map.
5. **Share connection pop-up.** A `ConnectionDialog` with the strength select, the line that previews its width, and the reason box, posting to a new `/members/people/connections` action. The Directory loader returns the viewer's own connections, so the card reads **Update connection** and the dialog opens filled in. It also has **Remove connection**. The notification shows in the bell and the dashboard feed, and links to the sharer's profile.
6. **Map layout.** Port `network-map-layout.ts` and `network-map-config.ts` into `app/lib/`, renaming Festival or CHSF fields to ours and using averaged weights. Unit tests on a small fixed graph: positions are finite, isolated members sit on the outer ring, hubs land among their neighbors.
7. **Map page.** The `/members/people/map` loader returns nodes (name, picture, headline, location, keywords) and edges with their average. A client-only React component draws the SVG: curved edges by strength, round pictures, pan, zoom, drag, the float (off for `prefers-reduced-motion`), full screen and a legend. It opens zoomed to the viewer and their connections, with their own node marked. Clicking a person opens a side panel with their profile link, Message and Share connection. Clicking an edge opens the connection's average and both notes, with who wrote each, loaded from `getConnectionDetail`.
8. **Map filters.** Location, keyword and name filters adapted from CHSF's, and the AI Filter, which runs the Directory's search and uses the matched ids. A **Highlight / Filter** switch: Highlight dims and fades everyone else, Filter takes them off the map and lets the layout settle again. Clearing the filter brings everyone back.
9. **Accessibility and phones.** A list view of the same connections for screen readers and small screens, keyboard focus on people and edges, and colors in both themes.
10. **Docs.** Turn this file into the feature doc as built, update `feature-profiles.md` (Directory and Matches) and `feature-community.md` (messaging from the directory, the new notification), add a `reference-chsf.md`, and add a `devjournal.md` entry.

Steps 2, 3 and 4 don't depend on each other. Step 5 needs step 4. Steps 6 to 8 need step 4.
