import type { Db } from "~/lib/db.server";
import { queueTensionAlert } from "~/lib/email-outbox.server";
import { FEEDBACK_KIND_LIST, type FeedbackKind, type Harvest, type HostDraft, type HostFeedback } from "~/lib/feedback";
import { storedAnswers } from "~/lib/form-builder";
import { stampAdded, type RecordingFile, type SessionContent } from "~/lib/session-content";

/**
 * Which sessions the forms cover: published sessions of the current edition that have ended.
 * `s` is the session row.
 */
function ended(sql: Db, editionId: number) {
  return sql`s.edition_id = ${editionId} and s.published and s.ends_at <= now()`;
}

function hosts(sql: Db, userId: string) {
  return sql`exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId})`;
}

function registered(sql: Db, userId: string) {
  return sql`exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${userId} and r.status = 'registered')`;
}

/**
 * Who owes which form, which the menu's gold "to share" count shows: a host or co-host owes Session Host
 * Feedback and Submit your session content, and a member with an RSVP owes Session Participant Feedback. Hosts never hold RSVPs to their own sessions, so nobody owes both a
 * host's form and a harvest for one session.
 */
function owes(sql: Db, kind: FeedbackKind, userId: string) {
  return kind === "harvest" ? registered(sql, userId) : hosts(sql, userId);
}

/**
 * Who may fill in which form. Only hosts send Host Feedback and session content, but any member
 * may send a harvest for any session they didn't host, since some join without RSVPing.
 */
function mayAnswer(sql: Db, kind: FeedbackKind, userId: string) {
  return kind === "harvest" ? sql`not ${hosts(sql, userId)}` : hosts(sql, userId);
}

function answersTable(sql: Db, kind: FeedbackKind) {
  return kind === "host" ? sql`public.host_feedback` : kind === "harvest" ? sql`public.session_harvests` : sql`public.session_content`;
}

/** Whether a member has a draft. One never outlives its form's submission, which deletes it. */
function drafted(sql: Db, kind: FeedbackKind, userId: string) {
  return sql`exists (select 1 from public.feedback_drafts d where d.kind = ${kind} and d.session_id = s.id and d.profile_id = ${userId})`;
}

/**
 * For each form, the sessions the member may fill it in for, and how many forms are still to
 * complete: unsubmitted ones they owe or have a draft of. Saving a draft leaves a form counted.
 */
export type FeedbackCounts = Record<FeedbackKind, { sessions: number; pending: number }>;

/** What the Members home page's feedback boxes show. */
export async function countFeedback(sql: Db, userId: string, editionId: number): Promise<FeedbackCounts> {
  const count = async (kind: FeedbackKind) => {
    const [row] = await sql<{ sessions: number; pending: number }[]>`
      select count(*)::int as sessions,
        count(*) filter (where a.session_id is null and (${owes(sql, kind, userId)} or ${drafted(sql, kind, userId)}))::int as pending
      from public.sessions s
      left join ${answersTable(sql, kind)} a on a.session_id = s.id and a.profile_id = ${userId}
      where ${ended(sql, editionId)} and ${mayAnswer(sql, kind, userId)}
    `;
    return row ?? { sessions: 0, pending: 0 };
  };
  const [host, harvest, content] = await Promise.all(FEEDBACK_KIND_LIST.map(count));
  return { host: host!, harvest: harvest!, content: content! };
}

export type FeedbackSession = {
  sessionId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  submittedAt: Date | null;
  /** Whether an unsubmitted form has a saved draft. */
  draft: boolean;
};

/**
 * A member's forms of one kind: the ones they owe, have a draft of or have submitted, with
 * unsubmitted ones first, then the latest sessions first.
 */
export async function listFeedback(sql: Db, kind: FeedbackKind, userId: string, editionId: number) {
  return await sql<FeedbackSession[]>`
    select s.id as "sessionId", s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", a.submitted_at as "submittedAt",
      a.session_id is null and ${drafted(sql, kind, userId)} as draft
    from public.sessions s
    left join ${answersTable(sql, kind)} a on a.session_id = s.id and a.profile_id = ${userId}
    where ${ended(sql, editionId)} and ${mayAnswer(sql, kind, userId)}
      and (${owes(sql, kind, userId)} or ${drafted(sql, kind, userId)} or a.session_id is not null)
    order by a.submitted_at is not null, s.starts_at desc
  `;
}

/** One session a member may fill in this form for, or null when they may not. */
export async function getOwedSession(sql: Db, kind: FeedbackKind, userId: string, editionId: number, sessionId: string) {
  if (!UUID.test(sessionId)) return null;
  const [session] = await sql<{ sessionId: string; title: string; startsAt: Date; endsAt: Date; privacy: string }[]>`
    select s.id as "sessionId", s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.privacy
    from public.sessions s
    where s.id = ${sessionId} and ${ended(sql, editionId)} and ${mayAnswer(sql, kind, userId)}
  `;
  return session ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A host's saved answers for a session, or null before they submit. */
export async function getHostFeedback(sql: Db, userId: string, sessionId: string) {
  const [row] = await sql<(HostFeedback & { submittedAt: Date })[]>`
    select participant_count as "participantCount", experience, experience_other as "experienceOther",
      how_it_went as "howItWent", organizer_feedback as "organizerFeedback", had_tensions as "hadTensions",
      tensions, tensions_other as "tensionsOther", tensions_description as "tensionsDescription",
      wants_support as "wantsSupport", voice_note_key as "voiceNoteKey", added_answers as added, submitted_at as "submittedAt"
    from public.host_feedback where session_id = ${sessionId} and profile_id = ${userId}
  `;
  return row ? { ...row, added: storedAnswers(row.added) } : null;
}

/** A participant's saved harvest for a session, or null before they submit. */
export async function getHarvest(sql: Db, userId: string, sessionId: string) {
  const [row] = await sql<(Harvest & { submittedAt: Date })[]>`
    select takeaway, feed_back as "feedBack", attracted_repelled as "attractedRepelled", one_word as "oneWord",
      voice_note_key as "voiceNoteKey", added_answers as added, submitted_at as "submittedAt"
    from public.session_harvests where session_id = ${sessionId} and profile_id = ${userId}
  `;
  return row ? { ...row, added: storedAnswers(row.added) } : null;
}

/**
 * Submits a host's answers, replacing earlier ones and any draft. Returns false, saving nothing, unless they host
 * the session and it has ended.
 */
export async function saveHostFeedback(sql: Db, userId: string, editionId: number, sessionId: string, answers: HostFeedback) {
  if (!(await getOwedSession(sql, "host", userId, editionId, sessionId))) return false;
  const a = answers;
  await sql`
    insert into public.host_feedback (session_id, profile_id, participant_count, experience, experience_other,
      how_it_went, organizer_feedback, had_tensions, tensions, tensions_other, tensions_description, wants_support,
      voice_note_key, added_answers)
    values (${sessionId}, ${userId}, ${a.participantCount}, ${a.experience}, ${a.experienceOther},
      ${a.howItWent}, ${a.organizerFeedback}, ${a.hadTensions}, ${a.tensions}, ${a.tensionsOther},
      ${a.tensionsDescription}, ${a.wantsSupport}, ${a.voiceNoteKey}, ${sql.json((a.added ?? []) as never)})
    on conflict (session_id, profile_id) do update set
      participant_count = excluded.participant_count, experience = excluded.experience,
      experience_other = excluded.experience_other, how_it_went = excluded.how_it_went,
      organizer_feedback = excluded.organizer_feedback, had_tensions = excluded.had_tensions,
      tensions = excluded.tensions, tensions_other = excluded.tensions_other,
      tensions_description = excluded.tensions_description, wants_support = excluded.wants_support,
      voice_note_key = excluded.voice_note_key, added_answers = excluded.added_answers, updated_at = now()
  `;
  await deleteDraft(sql, "host", userId, sessionId);
  if (a.hadTensions || a.wantsSupport) await queueTensionAlert(sql, { sessionId, hostId: userId });
  return true;
}

/**
 * Submits a member's harvest, replacing an earlier one and any draft. Returns false, saving
 * nothing, unless the session has ended and they didn't host it.
 */
export async function saveHarvest(sql: Db, userId: string, editionId: number, sessionId: string, answers: Harvest) {
  if (!(await getOwedSession(sql, "harvest", userId, editionId, sessionId))) return false;
  const a = answers;
  await sql`
    insert into public.session_harvests (session_id, profile_id, takeaway, feed_back, attracted_repelled, one_word, voice_note_key, added_answers)
    values (${sessionId}, ${userId}, ${a.takeaway}, ${a.feedBack}, ${a.attractedRepelled}, ${a.oneWord}, ${a.voiceNoteKey},
      ${sql.json((a.added ?? []) as never)})
    on conflict (session_id, profile_id) do update set
      takeaway = excluded.takeaway, feed_back = excluded.feed_back,
      attracted_repelled = excluded.attracted_repelled, one_word = excluded.one_word,
      voice_note_key = excluded.voice_note_key, added_answers = excluded.added_answers, updated_at = now()
  `;
  await deleteDraft(sql, "harvest", userId, sessionId);
  return true;
}

/** A host's submitted content for a session, or null before they submit. */
export async function getSessionContent(sql: Db, userId: string, sessionId: string) {
  const [row] = await sql<(SessionContent & { submittedAt: Date })[]>`
    select files, recording_link as "recordingLink", recording_files as "recordingFiles", added_answers as added,
      submitted_at as "submittedAt"
    from public.session_content where session_id = ${sessionId} and profile_id = ${userId}
  `;
  return row ? { ...row, added: storedAnswers(row.added) } : null;
}

/**
 * Submits a host's session content, replacing earlier content and any draft. Returns false, saving
 * nothing, unless they host the session and it has ended. Callers check the files are theirs.
 */
export async function saveSessionContent(sql: Db, userId: string, editionId: number, sessionId: string, content: SessionContent) {
  if (!(await getOwedSession(sql, "content", userId, editionId, sessionId))) return false;
  const c = content;
  const [earlier] = await sql<{ recordingFiles: RecordingFile[]; recordingLink: string | null; recordingLinkAddedAt: Date | null }[]>`
    select recording_files as "recordingFiles", recording_link as "recordingLink", recording_link_added_at as "recordingLinkAddedAt"
    from public.session_content where session_id = ${sessionId} and profile_id = ${userId}
  `;
  const stamped = stampAdded(
    earlier ? { ...earlier, recordingLinkAddedAt: earlier.recordingLinkAddedAt?.toISOString() ?? null } : null,
    c,
    new Date().toISOString(),
  );
  await sql`
    insert into public.session_content (session_id, profile_id, files, recording_link, recording_link_added_at, recording_files, added_answers)
    values (${sessionId}, ${userId}, ${sql.json(c.files as never)}, ${c.recordingLink}, ${stamped.recordingLinkAddedAt},
      ${sql.json(stamped.recordingFiles as never)}, ${sql.json((c.added ?? []) as never)})
    on conflict (session_id, profile_id) do update set
      files = excluded.files, recording_link = excluded.recording_link, recording_link_added_at = excluded.recording_link_added_at,
      recording_files = excluded.recording_files, added_answers = excluded.added_answers, updated_at = now()
  `;
  await deleteDraft(sql, "content", userId, sessionId);
  return true;
}

/** The answers a draft of each form holds. */
export type DraftAnswers = { host: HostDraft; harvest: Harvest; content: SessionContent };

/** A member's own draft of a form, or null when there isn't one. */
export async function getDraft<K extends FeedbackKind>(sql: Db, kind: K, userId: string, sessionId: string): Promise<DraftAnswers[K] | null> {
  const [row] = await sql<{ answers: DraftAnswers[K] }[]>`
    select answers from public.feedback_drafts
    where kind = ${kind} and session_id = ${sessionId} and profile_id = ${userId}
  `;
  return row?.answers ?? null;
}

async function deleteDraft(sql: Db, kind: FeedbackKind, userId: string, sessionId: string) {
  await sql`delete from public.feedback_drafts where kind = ${kind} and session_id = ${sessionId} and profile_id = ${userId}`;
}

/**
 * Saves a draft, replacing an earlier one. Saves nothing when the member may not fill in the form
 * ("not-found"), or has already submitted it ("submitted"), such as from another tab.
 */
export async function saveDraft<K extends FeedbackKind>(
  sql: Db,
  kind: K,
  userId: string,
  editionId: number,
  sessionId: string,
  answers: DraftAnswers[K],
): Promise<"saved" | "submitted" | "not-found"> {
  if (!(await getOwedSession(sql, kind, userId, editionId, sessionId))) return "not-found";
  const saved = await sql`
    insert into public.feedback_drafts (kind, session_id, profile_id, answers)
    select ${kind}, ${sessionId}, ${userId}, ${sql.json(answers as never)}
    where not exists (
      select 1 from ${answersTable(sql, kind)} a where a.session_id = ${sessionId} and a.profile_id = ${userId}
    )
    on conflict (profile_id, kind, session_id) do update set answers = excluded.answers, updated_at = now()
    returning 1
  `;
  return saved.length > 0 ? "saved" : "submitted";
}

/** A sent form for Admin → Forms → Submissions: its session, who sent it and their answers. */
export type FeedbackSubmission = {
  sessionId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** The session's privacy: "participants" keeps its recordings from admins who didn't come. */
  privacy: string;
  name: string | null;
  email: string | null;
  submittedAt: Date;
  host: HostFeedback | null;
  harvest: Harvest | null;
  content: SessionContent | null;
};

/** Who sent a form, by the answers row `a`, for the Submissions pages. */
function sender(sql: Db) {
  return sql`nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, u.email`;
}

function submissionsFrom(sql: Db, kind: FeedbackKind, editionId: number) {
  return sql`
    from ${answersTable(sql, kind)} a
    join public.sessions s on s.id = a.session_id
    left join public.profiles p on p.id = a.profile_id
    left join auth.users u on u.id = p.id
    where s.edition_id = ${editionId}
  `;
}

/** Every form of one kind sent for the edition's sessions, newest first, as admins read them (FRM-5). */
export async function listSubmissions(sql: Db, kind: FeedbackKind, editionId: number): Promise<FeedbackSubmission[]> {
  const base = sql`s.id as "sessionId", s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.privacy,
    ${sender(sql)}, a.submitted_at as "submittedAt", a.added_answers as added`;
  const order = sql`order by a.submitted_at desc, s.title, u.email`;
  if (kind === "host") {
    const rows = await sql<(Omit<FeedbackSubmission, "host" | "harvest" | "content"> & HostFeedback & { added: unknown })[]>`
      select ${base}, a.participant_count as "participantCount", a.experience, a.experience_other as "experienceOther",
        a.how_it_went as "howItWent", a.organizer_feedback as "organizerFeedback", a.had_tensions as "hadTensions",
        a.tensions, a.tensions_other as "tensionsOther", a.tensions_description as "tensionsDescription",
        a.wants_support as "wantsSupport", a.voice_note_key as "voiceNoteKey"
      ${submissionsFrom(sql, kind, editionId)} ${order}
    `;
    return rows.map(({ sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt, ...answers }) => ({
      sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt,
      host: { ...answers, added: storedAnswers(answers.added) }, harvest: null, content: null,
    }));
  }
  if (kind === "harvest") {
    const rows = await sql<(Omit<FeedbackSubmission, "host" | "harvest" | "content"> & Harvest & { added: unknown })[]>`
      select ${base}, a.takeaway, a.feed_back as "feedBack", a.attracted_repelled as "attractedRepelled", a.one_word as "oneWord",
        a.voice_note_key as "voiceNoteKey"
      ${submissionsFrom(sql, kind, editionId)} ${order}
    `;
    return rows.map(({ sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt, ...answers }) => ({
      sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt,
      host: null, harvest: { ...answers, added: storedAnswers(answers.added) }, content: null,
    }));
  }
  const rows = await sql<(Omit<FeedbackSubmission, "host" | "harvest" | "content"> & SessionContent & { added: unknown })[]>`
    select ${base}, a.files, a.recording_link as "recordingLink", a.recording_files as "recordingFiles"
    ${submissionsFrom(sql, kind, editionId)} ${order}
  `;
  return rows.map(({ sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt, ...answers }) => ({
    sessionId, title, startsAt, endsAt, privacy, name, email, submittedAt,
    host: null, harvest: null, content: { ...answers, added: storedAnswers(answers.added) },
  }));
}

/**
 * How many of each form have been sent for the edition's sessions. With `since`, only those sent
 * after each kind's time, and none of a kind without one.
 */
export async function countSubmissions(sql: Db, editionId: number, since?: Partial<Record<FeedbackKind, Date>>): Promise<Record<FeedbackKind, number>> {
  const count = async (kind: FeedbackKind) => {
    const after = since?.[kind] ?? null;
    if (since && !after) return 0;
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from ${answersTable(sql, kind)} a join public.sessions s on s.id = a.session_id
      where s.edition_id = ${editionId} and (${after}::timestamptz is null or a.submitted_at > ${after})
    `;
    return row?.n ?? 0;
  };
  const [host, harvest, content] = await Promise.all(FEEDBACK_KIND_LIST.map(count));
  return { host: host!, harvest: harvest!, content: content! };
}
