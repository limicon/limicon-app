/**
 * The automated emails' wording as admins edited it, sending one, and what Postmark reported about
 * them. Callers of the editing functions check the viewer has the `admin` or `email` privilege.
 */
import { AUTOMATIONS, findAutomation, type Automation } from "./automations";
import type { Db } from "./db.server";
import { answersDoc, answersFile, type EmailAnswers } from "./email-answers";
import { emailHtml } from "./email-html";
import { fillDoc, fillText } from "./email-fields";
import { TEAM_EMAIL } from "./contact";
import { sendEmail, type PostmarkStream } from "./postmark.server";
import { richTextToPlain, type RichDoc, type RichNode } from "./rich-text";

export type AutomationText = { subject: string; body: RichDoc; edited: boolean; updatedAt: Date | null; updatedBy: string | null };

type Row = { id: string; subject: string; body: RichDoc; updatedAt: Date; updatedBy: string | null };

async function editedRows(db: Db, key?: string): Promise<Row[]> {
  return db<Row[]>`
    select t.id, t.subject, t.body, t.updated_at as "updatedAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "updatedBy"
    from public.email_automation_texts t
    left join public.profiles p on p.id = t.updated_by left join auth.users u on u.id = p.id
    where ${key ? db`t.id = ${key}` : db`true`}
  `;
}

function textOf(automation: Automation, row: Row | undefined): AutomationText {
  return row
    ? { subject: row.subject, body: row.body, edited: true, updatedAt: row.updatedAt, updatedBy: row.updatedBy }
    : { subject: automation.subject, body: automation.body, edited: false, updatedAt: null, updatedBy: null };
}

/** Every automation's current wording, by key. */
export async function listAutomationTexts(db: Db): Promise<Map<string, AutomationText>> {
  const rows = new Map((await editedRows(db)).map((row) => [row.id, row]));
  return new Map(AUTOMATIONS.map((a) => [a.key, textOf(a, rows.get(a.key))]));
}

export async function getAutomationText(db: Db, automation: Automation): Promise<AutomationText> {
  const [row] = await editedRows(db, automation.key);
  return textOf(automation, row);
}

/** Saves an automation's wording. The Archive keeps the version it replaces. */
export async function saveAutomationText(db: Db, key: string, args: { subject: string; body: RichDoc; userId: string }): Promise<void> {
  await db`
    insert into public.email_automation_texts (id, subject, body, updated_by)
    values (${key}, ${args.subject}, ${db.json(args.body as never)}, ${args.userId})
    on conflict (id) do update set subject = excluded.subject, body = excluded.body, updated_by = excluded.updated_by, updated_at = now()
  `;
}

/** Puts an automation back to the wording it was built with. The Archive keeps the edited version. */
export async function resetAutomationText(db: Db, key: string): Promise<void> {
  await db`delete from public.email_automation_texts where id = ${key}`;
}

/**
 * Sends one automated email in its current wording, with `values` filled into its fields, and
 * keeps a record for its tracking. `stream` replaces the automation's own, for an Announcements post sent
 * to every member. Throws Postmark's error after recording it.
 */
export async function sendAutomation(
  db: Db,
  args: {
    token: string;
    origin: string;
    key: string;
    to: string;
    profileId: string | null;
    values: Record<string, string>;
    stream?: PostmarkStream;
    /** A form's answers, written below the wording and attached as a file, for emails to the team. */
    answers?: { form: EmailAnswers; intro: string };
    /** More to say below the wording, such as a scheduled update's lists. */
    below?: RichNode[];
  },
): Promise<void> {
  const automation = findAutomation(args.key);
  if (!automation) throw new Error(`No automation ${args.key}`);
  const { subject, body } = await getAutomationText(db, automation);
  const filled = fillDoc(body, args.values);
  const doc: RichDoc = { ...filled, content: [...filled.content, ...(args.below ?? []), ...(args.answers ? answersDoc(args.answers.form) : [])] };
  let messageId: string | null = null;
  let error: string | null = null;
  let failure: unknown = null;
  try {
    messageId = await sendEmail(
      args.token,
      args.stream ?? automation.stream,
      { From: `Limicon <${TEAM_EMAIL}>`, To: args.to, ReplyTo: TEAM_EMAIL, Subject: fillText(subject, args.values), HtmlBody: emailHtml(doc, args.origin), TextBody: richTextToPlain(doc),
        ...(args.answers ? { Attachments: [answersFile(args.answers.form, args.answers.intro)] } : {}) },
      { track: true, metadata: { automation: automation.key } },
    );
  } catch (cause) {
    failure = cause;
    error = (cause instanceof Error ? cause.message : String(cause)).slice(0, 500);
  }
  await db`
    insert into public.email_sends (message_id, automation, email, profile_id, error)
    values (${messageId}, ${automation.key}, ${args.to.trim().toLowerCase()}, ${args.profileId}, ${error})
  `;
  if (failure) throw failure;
}

/** When each automation last sent, by key. */
export async function lastSent(db: Db): Promise<Map<string, Date>> {
  const rows = await db<{ automation: string; at: Date }[]>`
    select automation, max(sent_at) as at from public.email_sends where automation is not null group by automation
  `;
  return new Map(rows.map((r) => [r.automation, r.at]));
}

/**
 * An automation's latest sends, for its tracking page: whether each arrived, so the team can answer
 * "did my email come?". Opens and clicks are shown only as totals, never per person.
 */
export async function recentSends(db: Db, key: string, limit = 50): Promise<{ email: string; sentAt: Date; error: string | null; delivered: boolean; bounced: boolean }[]> {
  return db`
    select s.email, s.sent_at as "sentAt", s.error,
           exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'delivery') as delivered,
           exists (select 1 from public.email_events e where e.send_id = s.id and e.kind in ('bounce', 'spam')) as bounced
    from public.email_sends s
    where s.automation = ${key}
    order by s.sent_at desc
    limit ${limit}
  `;
}
