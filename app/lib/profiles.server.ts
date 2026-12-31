import type { Fragment } from "postgres";

import { isAiLevel, readsProfile, type AiLevel } from "~/lib/ai-integration";
import { holdsAdminRole } from "~/lib/community.server";
import type { Db } from "~/lib/db.server";
import type { EmailChoice } from "~/lib/email-choices";
import { wholeWordPatterns } from "~/lib/member-search";
import type { PeopleSort } from "~/lib/people-sort";
import { IMAGE_KEY } from "~/lib/media";
import { backgroundColumns, backgroundFromColumns, type ProfileBackground } from "~/lib/profile-background";
import type { Experience } from "~/lib/experience";
import type { ProfileEdit, ProfileLink, ProfileProject } from "~/lib/profile-form";
import { isUuid } from "~/lib/uuid";

export type Profile = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  timeZone: string | null;
  /** Their profile picture in the media bucket. */
  avatarKey: string | null;
  /** How they experience the Members area; null until they choose. */
  experience: Experience | null;
};

/** A member's own profile. Callers pass the signed-in member's id, never one from the request. */
export async function getOwnProfile(sql: Db, userId: string): Promise<Profile | null> {
  const [row] = await sql<Profile[]>`
    select id, first_name as "firstName", last_name as "lastName", time_zone as "timeZone",
           avatar_key as "avatarKey", experience
    from public.profiles
    where id = ${userId}
  `;
  return row ?? null;
}

/** Saves how the signed-in member experiences the Members area. Callers pass their own id. */
export async function setOwnExperience(sql: Db, userId: string, experience: Experience): Promise<void> {
  await sql`update public.profiles set experience = ${experience}, updated_at = now() where id = ${userId}`;
}

/**
 * Sets or clears the member's own profile picture. Callers pass the signed-in member's id. Returns
 * false, saving nothing, when the key isn't one of our stored images.
 */
export async function setOwnAvatar(sql: Db, userId: string, avatarKey: string | null): Promise<boolean> {
  if (avatarKey !== null && !IMAGE_KEY.test(avatarKey)) return false;
  await sql`update public.profiles set avatar_key = ${avatarKey}, updated_at = now(), profile_edited_at = now() where id = ${userId}`;
  return true;
}

/**
 * Whether profile `p` belongs to a current member: an admin or a holder of a ticket for the latest
 * edition, not deactivated. Only they appear to other members (PRD PRO-4).
 */
export const isCurrentMember = (alias: string) => `
  ${alias}.deactivated_at is null and (
    exists (select 1 from public.admin_permissions ap where ap.profile_id = ${alias}.id)
    or exists (
      select 1 from public.tickets t
      where t.profile_id = ${alias}.id and t.status in ('paid', 'comp')
        and t.edition_id = (select id from public.editions where live order by year desc limit 1)
    )
  )`;

/**
 * When profile `p` joined this Limicon: their first ticket for the live edition that still counts.
 * Null for an admin without one.
 */
export const joinedAt = (alias: string) => `(
  select min(t.created_at) from public.tickets t
  where t.profile_id = ${alias}.id and t.status in ('paid', 'comp')
    and t.edition_id = (select id from public.editions where live order by year desc limit 1)
)`;

export type ProfileKeyword = { keyword: string; key: string };

/** Everything the profile page shows, as other members see it. */
export type ProfileView = {
  id: string;
  name: string;
  avatarKey: string | null;
  headline: string | null;
  bio: string | null;
  location: string | null;
  businessName: string | null;
  titles: string[];
  /** Their sign-in email, only when they chose to show it. */
  email: string | null;
  /** Whether they chose to list their RSVPs (listProfileRsvps). */
  showRsvps: boolean;
  /** Whether they list their recent activity (listRecentActivity). */
  showActivity: boolean;
  /** The song that plays when their profile opens. */
  musicKey: string | null;
  background: ProfileBackground;
  allowMessages: boolean;
  links: ProfileLink[];
  skills: ProfileKeyword[];
  interests: ProfileKeyword[];
  projects: ProfileProject[];
};

type BackgroundColumns = { backgroundPhotoKey: string | null; backgroundColors: string[] | null; backgroundPhotoX: number | null; backgroundPhotoY: number | null };

const fullName = (alias: string) => `nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

/** A current member's profile, or null for anyone else. Any member may see it. */
export async function getProfileView(sql: Db, profileId: string): Promise<ProfileView | null> {
  if (!isUuid(profileId)) return null;
  const [row] = await sql<(Omit<ProfileView, "skills" | "interests" | "background"> & BackgroundColumns & { keywords: (ProfileKeyword & { kind: string })[] })[]>`
    select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey", ${sql.unsafe(holdsAdminRole("p"))} as "isAdmin",
           p.headline, p.bio, p.location, p.business_name as "businessName", p.titles,
           case when p.show_email then u.email end as email, p.show_rsvps as "showRsvps",
           p.show_activity as "showActivity", p.music_key as "musicKey", p.allow_messages as "allowMessages",
           p.background_photo_key as "backgroundPhotoKey", p.background_colors as "backgroundColors",
           p.background_photo_x as "backgroundPhotoX", p.background_photo_y as "backgroundPhotoY",
           coalesce((select json_agg(json_build_object('platform', l.platform, 'value', l.value) order by l.position)
                     from public.profile_links l where l.profile_id = p.id), '[]') as links,
           coalesce((select json_agg(json_build_object('kind', k.kind, 'keyword', k.keyword, 'key', k.key) order by k.position)
                     from public.profile_keywords k where k.profile_id = p.id), '[]') as keywords,
           coalesce((select json_agg(json_build_object('keywords', pr.keywords, 'description', pr.description, 'link', pr.link) order by pr.position)
                     from public.profile_projects pr where pr.profile_id = p.id), '[]') as projects
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = ${profileId} and ${sql.unsafe(isCurrentMember("p"))}
  `;
  if (!row) return null;
  const { keywords, backgroundPhotoKey, backgroundColors, backgroundPhotoX, backgroundPhotoY, ...rest } = row;
  const background = backgroundFromColumns(backgroundPhotoKey, backgroundColors, backgroundPhotoX, backgroundPhotoY);
  const pick = (kind: string) => keywords.filter((k) => k.kind === kind).map(({ keyword, key }) => ({ keyword, key }));
  return { ...rest, background, skills: pick("skill"), interests: pick("interest") };
}

/** Whether a member has introduced themselves: until they do, their Members home asks them to. */
export async function hasBio(sql: Db, userId: string): Promise<boolean> {
  const [row] = await sql<{ found: boolean }[]>`select coalesce(trim(bio), '') <> '' as found from public.profiles where id = ${userId}`;
  return row?.found ?? false;
}

/** The member's own profile as the editor fills it in. */
export async function getProfileForEdit(sql: Db, userId: string): Promise<ProfileEdit | null> {
  const [row] = await sql<(Omit<ProfileEdit, "skills" | "interests" | "background"> & BackgroundColumns & { keywords: { kind: string; keyword: string }[] })[]>`
    select coalesce(p.first_name, '') as "firstName", coalesce(p.last_name, '') as "lastName",
           p.avatar_key as "avatarKey", p.headline, p.bio, p.location, p.business_name as "businessName", p.titles,
           p.show_email as "showEmail", p.show_rsvps as "showRsvps",
           p.show_activity as "showActivity", p.music_key as "musicKey",
           p.background_photo_key as "backgroundPhotoKey", p.background_colors as "backgroundColors",
           p.background_photo_x as "backgroundPhotoX", p.background_photo_y as "backgroundPhotoY",
           coalesce((select json_agg(json_build_object('platform', l.platform, 'value', l.value) order by l.position)
                     from public.profile_links l where l.profile_id = p.id), '[]') as links,
           coalesce((select json_agg(json_build_object('kind', k.kind, 'keyword', k.keyword) order by k.position)
                     from public.profile_keywords k where k.profile_id = p.id), '[]') as keywords,
           coalesce((select json_agg(json_build_object('keywords', pr.keywords, 'description', pr.description, 'link', pr.link) order by pr.position)
                     from public.profile_projects pr where pr.profile_id = p.id), '[]') as projects
    from public.profiles p
    where p.id = ${userId}
  `;
  if (!row) return null;
  const { keywords, backgroundPhotoKey, backgroundColors, backgroundPhotoX, backgroundPhotoY, ...rest } = row;
  const background = backgroundFromColumns(backgroundPhotoKey, backgroundColors, backgroundPhotoX, backgroundPhotoY);
  const pick = (kind: string) => keywords.filter((k) => k.kind === kind).map((k) => k.keyword);
  return { ...rest, background, skills: pick("skill"), interests: pick("interest") };
}

/** Saves the member's whole profile. Callers pass the signed-in member's id and a checked edit. */
export async function saveProfile(sql: Db, userId: string, edit: ProfileEdit): Promise<void> {
  await sql.begin(async (tx) => {
    // Only lists that changed are replaced, so the archive logs real changes.
    const before = await getProfileForEdit(tx as unknown as Db, userId);
    const changed = (pick: (p: ProfileEdit) => unknown) => !before || JSON.stringify(pick(before)) !== JSON.stringify(pick(edit));
    const newLinks = changed((p) => p.links.map((l) => [l.platform, l.value]));
    const newKeywords = changed((p) => [p.skills, p.interests]);
    const newProjects = changed((p) => p.projects.map((r) => [r.keywords, r.description, r.link]));
    const background = backgroundColumns(edit.background);
    await tx`
      update public.profiles set
        first_name = ${edit.firstName}, last_name = ${edit.lastName || null}, avatar_key = ${edit.avatarKey},
        headline = ${edit.headline}, bio = ${edit.bio}, location = ${edit.location}, business_name = ${edit.businessName},
        titles = ${edit.titles}, show_email = ${edit.showEmail}, show_rsvps = ${edit.showRsvps},
        show_activity = ${edit.showActivity}, music_key = ${edit.musicKey},
        background_photo_key = ${background.photoKey}, background_photo_x = ${background.photoX}, background_photo_y = ${background.photoY},
        background_colors = ${background.colors}, updated_at = now(), profile_edited_at = now()
      where id = ${userId}
    `;
    if (newLinks) await tx`delete from public.profile_links where profile_id = ${userId}`;
    if (newKeywords) await tx`delete from public.profile_keywords where profile_id = ${userId}`;
    if (newProjects) await tx`delete from public.profile_projects where profile_id = ${userId}`;
    if (newLinks && edit.links.length) {
      await tx`insert into public.profile_links ${tx(edit.links.map((l, position) => ({ profile_id: userId, platform: l.platform, value: l.value, position })))}`;
    }
    const keywords = [
      ...edit.skills.map((keyword, position) => ({ kind: "skill", keyword, position })),
      ...edit.interests.map((keyword, position) => ({ kind: "interest", keyword, position })),
    ].map((k) => ({ profile_id: userId, ...k, key: k.keyword.toLowerCase() }));
    if (newKeywords && keywords.length) await tx`insert into public.profile_keywords ${tx(keywords)}`;
    if (newProjects && edit.projects.length) {
      await tx`insert into public.profile_projects ${tx(edit.projects.map((p, position) => ({ profile_id: userId, keywords: p.keywords, description: p.description, link: p.link, position })))}`;
    }
  });
}

/** Privacy choices on the Settings page. Those for showing email, RSVPs and activity are also in the profile editor. */
export type MemberSettings = {
  showEmail: boolean;
  showRsvps: boolean;
  showActivity: boolean;
  allowMessages: boolean;
  showInDirectory: boolean;
  /** Whether Limicon's statistics may say an event was theirs (docs/feature-analytics.md → Privacy). */
  countVisits: boolean;
  /** How much AI they want (app/lib/ai-integration.ts, docs/feature-profiles.md → AI integration). */
  aiIntegration: AiLevel;
  /** Whether they want notifications by email at all. */
  emailNotifications: boolean;
  /** Which ones (app/lib/email-choices.ts). */
  emailNotify: EmailChoice[];
  /** Which ones go to the devices they turned notifications on for. */
  phoneNotify: EmailChoice[];
};

/** The member's own settings. Callers pass the signed-in member's id. */
export async function getOwnSettings(sql: Db, userId: string): Promise<MemberSettings | null> {
  const [row] = await sql<MemberSettings[]>`
    select show_email as "showEmail", show_rsvps as "showRsvps", show_activity as "showActivity", allow_messages as "allowMessages", show_in_directory as "showInDirectory", count_visits as "countVisits",
           ai_integration as "aiIntegration", email_notifications as "emailNotifications", email_notify as "emailNotify", phone_notify as "phoneNotify"
    from public.profiles where id = ${userId}
  `;
  return row ?? null;
}

export async function saveOwnSettings(sql: Db, userId: string, settings: MemberSettings): Promise<void> {
  await sql`
    update public.profiles
    set show_email = ${settings.showEmail}, show_rsvps = ${settings.showRsvps}, show_activity = ${settings.showActivity}, allow_messages = ${settings.allowMessages}, show_in_directory = ${settings.showInDirectory}, count_visits = ${settings.countVisits},
        ai_integration = ${settings.aiIntegration}, email_notifications = ${settings.emailNotifications}, email_notify = ${settings.emailNotify}, phone_notify = ${settings.phoneNotify}, updated_at = now()
    where id = ${userId}
  `;
  // Below full integration, AI may not read their profile, so its stored vector and saved matches go at once.
  if (!readsProfile(settings.aiIntegration)) {
    await sql`delete from public.profile_matching where profile_id = ${userId}`;
    await sql`delete from public.member_match_results where profile_id = ${userId}`;
  }
}

/** Whether this song is on a current member's profile, so other members may play it. */
export async function isProfileMusic(sql: Db, key: string): Promise<boolean> {
  const rows = await sql`
    select 1 from public.profiles p where p.music_key = ${key} and ${sql.unsafe(isCurrentMember("p"))} limit 1
  `;
  return rows.length > 0;
}

export type ProfileRsvp = { sessionId: string; title: string; startsAt: Date; endsAt: Date; past: boolean };

/**
 * The current edition's published sessions the member has a place at, or none unless they chose to
 * show them. Upcoming sessions come first, soonest first, then finished ones, most recent first.
 */
export async function listProfileRsvps(sql: Db, profileId: string): Promise<ProfileRsvp[]> {
  return sql<ProfileRsvp[]>`
    select s.id as "sessionId", s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.ends_at <= now() as past
    from public.session_rsvps r
    join public.profiles p on p.id = r.profile_id
    join public.sessions s on s.id = r.session_id
    where r.profile_id = ${profileId} and p.show_rsvps and ${sql.unsafe(isCurrentMember("p"))}
      and r.status = 'registered' and s.published
      and s.edition_id = (select id from public.editions where live order by year desc limit 1)
    order by past, case when s.ends_at > now() then s.starts_at end, s.starts_at desc, s.title
  `;
}

export type Activity = {
  /** Community, the members' group, or Announcements, the Organizing Team's news. */
  place: "community" | "updates";
  kind: "post" | "comment";
  postId: string;
  /** An Announcements post's title, or the start of a Community post. */
  postTitle: string;
  /** A comment's text; for a post, null. */
  excerpt: string | null;
  at: Date;
};

/** The member's latest posts and comments in Community and in Announcements, newest first, or none when they hide them. */
export async function listRecentActivity(sql: Db, profileId: string, limit = 10): Promise<Activity[]> {
  return sql<Activity[]>`
    select * from (
      (select 'community' as place, 'post' as kind, p.id as "postId", left(p.body, 120) as "postTitle", null as excerpt, p.created_at as at
       from public.community_posts p where p.author_id = ${profileId}
       order by p.created_at desc limit ${limit})
      union all
      (select 'community', 'comment', c.post_id, left(p.body, 120), left(c.body, 200), c.created_at
       from public.community_comments c join public.community_posts p on p.id = c.post_id
       where c.author_id = ${profileId}
       order by c.created_at desc limit ${limit})
      union all
      (select 'updates', 'post', p.id, p.title, null, p.created_at
       from public.update_posts p where p.author_id = ${profileId}
       order by p.created_at desc limit ${limit})
      union all
      (select 'updates', 'comment', c.post_id, p.title, left(c.body, 200), c.created_at
       from public.update_comments c join public.update_posts p on p.id = c.post_id
       where c.author_id = ${profileId}
       order by c.created_at desc limit ${limit})
    ) activity
    where exists (select 1 from public.profiles p where p.id = ${profileId} and p.show_activity)
    order by at desc
    limit ${limit}
  `;
}

export type DirectoryEntry = {
  id: string;
  name: string;
  avatarKey: string | null;
  /** Holds the Admin role, so "admin" shows beside the name. */
  isAdmin: boolean;
  headline: string | null;
  location: string | null;
  /** Their keywords that match the filter, or all of them without one. */
  keywords: string[];
  /** When they joined this Limicon; null for an admin without a ticket. */
  joinedAt: Date | null;
  /** When they last changed what their profile says. */
  editedAt: Date | null;
};

/**
 * Current members who show in the directory, in the order of `sort` (app/lib/people-sort.ts), by
 * name unless it says otherwise. `keyword` keeps those with that skill,
 * interest or project keyword. `words` keeps those whose profile has every word of the search as
 * a whole word, anywhere in their name, headline, titles, business, location, keywords, projects
 * or bio (app/lib/member-search.ts), with no AI. `readByAi` keeps only members who do, or don't,
 * let AI read their profile (full integration). `newTo` keeps those who joined after a time, other
 * than the member looking.
 */
export async function listDirectory(
  sql: Db,
  filter: { keyword?: string | null; words?: string | null; readByAi?: boolean; sort?: PeopleSort; newTo?: { id: string; since: Date } } = {},
): Promise<DirectoryEntry[]> {
  const key = filter.keyword?.trim().toLowerCase() || null;
  const patterns = filter.words ? wholeWordPatterns(filter.words) : [];
  const newestFirst =
    filter.sort === "joined" ? sql`${sql.unsafe(joinedAt("p"))} desc nulls last,`
    : filter.sort === "updated" ? sql`p.profile_edited_at desc nulls last,`
    : sql``;
  return sql<DirectoryEntry[]>`
    select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey", ${sql.unsafe(holdsAdminRole("p"))} as "isAdmin",
           p.headline, p.location,
           coalesce((select array_agg(k.keyword order by k.kind desc, k.position) from public.profile_keywords k where k.profile_id = p.id), '{}') as keywords,
           ${sql.unsafe(joinedAt("p"))} as "joinedAt", p.profile_edited_at as "editedAt"
    from public.profiles p
    where p.show_in_directory and ${sql.unsafe(isCurrentMember("p"))}
      and (${filter.readByAi ?? null}::boolean is null or (p.ai_integration = 'full') = ${filter.readByAi ?? null}::boolean)
      and ${filter.newTo ? sql`p.id <> ${filter.newTo.id} and ${sql.unsafe(joinedAt("p"))} > ${filter.newTo.since}` : sql`true`}
      and (${key}::text is null
           or exists (select 1 from public.profile_keywords k where k.profile_id = p.id and k.key = ${key})
           or exists (select 1 from public.profile_projects pr, unnest(string_to_array(pr.keywords, ',')) w
                      where pr.profile_id = p.id and lower(trim(w)) = ${key}))
      and concat_ws(' ', p.first_name, p.last_name, p.headline, p.business_name, p.location,
                    array_to_string(p.titles, ' '), p.bio,
                    (select string_agg(k.keyword, ' ') from public.profile_keywords k where k.profile_id = p.id),
                    (select string_agg(concat_ws(' ', pr.keywords, pr.description), ' ') from public.profile_projects pr where pr.profile_id = p.id))
          ~* all(${patterns}::text[])
    -- A to Z by first name, with members who haven't given a name last, after any newest-first order.
    order by ${newestFirst} ${sql.unsafe(fullName("p"))} is null, lower(coalesce(p.first_name, '')), lower(coalesce(p.last_name, ''))
  `;
}

/** What the member matcher reads about one member: everything their profile shows but email and links. */
export type MatchCandidate = {
  id: string;
  name: string;
  avatarKey: string | null;
  /** Holds the Admin role, so "admin" shows beside the name. */
  isAdmin: boolean;
  headline: string | null;
  bio: string | null;
  location: string | null;
  businessName: string | null;
  titles: string[];
  skills: string[];
  interests: string[];
  projects: Pick<ProfileProject, "keywords" | "description">[];
  /** Whether members can message them, so a match shows its chat link. Never sent to AI. */
  allowMessages: boolean;
};

/**
 * Current members who show in the directory and let AI read their profile, other than the one
 * searching, for the member matcher (app/lib/member-match.server.ts). Ordered by id so the prompt
 * prefix stays the same between searches.
 */
export async function listMatchCandidates(sql: Db, viewerId: string): Promise<MatchCandidate[]> {
  return selectMatchCandidates(sql, sql`p.show_in_directory and p.ai_integration = 'full' and p.id <> ${viewerId}`);
}

/**
 * The profiles My matches embeds (app/lib/member-matching.server.ts): every listed current member
 * who lets AI read their profile, and the viewer themself when they do, listed or not.
 */
export async function listMatchingProfiles(sql: Db, viewerId: string): Promise<MatchCandidate[]> {
  return selectMatchCandidates(sql, sql`p.ai_integration = 'full' and (p.show_in_directory or p.id = ${viewerId})`);
}

/** How much AI the member wants (app/lib/ai-integration.ts). */
export async function aiLevelOf(sql: Db, userId: string): Promise<AiLevel> {
  const [row] = await sql<{ level: string }[]>`select ai_integration as level from public.profiles where id = ${userId}`;
  return isAiLevel(row?.level) ? row.level : "none";
}

async function selectMatchCandidates(sql: Db, where: Fragment): Promise<MatchCandidate[]> {
  return sql<MatchCandidate[]>`
    select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey", ${sql.unsafe(holdsAdminRole("p"))} as "isAdmin",
           p.headline, p.bio, p.location, p.business_name as "businessName", p.titles, p.allow_messages as "allowMessages",
           coalesce((select array_agg(k.keyword order by k.position) from public.profile_keywords k where k.profile_id = p.id and k.kind = 'skill'), '{}') as skills,
           coalesce((select array_agg(k.keyword order by k.position) from public.profile_keywords k where k.profile_id = p.id and k.kind = 'interest'), '{}') as interests,
           coalesce((select json_agg(json_build_object('keywords', pr.keywords, 'description', pr.description) order by pr.position)
                     from public.profile_projects pr where pr.profile_id = p.id), '[]') as projects
    from public.profiles p
    where ${where} and ${sql.unsafe(isCurrentMember("p"))}
    order by p.id
  `;
}
