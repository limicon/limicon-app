/**
 * Starting emails again to an address Postmark stopped sending to: from the Users page, by an
 * admin who has the person's permission, or by the member themselves in Settings.
 */
import type { Db } from "./db.server";
import { canResubscribe, type StoppedEmail } from "./email-suppressions";
import { deleteSuppression } from "./postmark.server";

/** The streams Postmark stopped sending to an address, if any. */
export async function stoppedEmails(db: Db, email: string): Promise<StoppedEmail[]> {
  return db<StoppedEmail[]>`
    select stream, reason from public.email_unsubscribes where email = ${email.trim().toLowerCase()} order by stream
  `;
}

/**
 * Lifts every stop on an address that can be lifted, at Postmark and here, and turns back on the
 * Settings choices that Postmark stopping Announcements or notifications turned off. Says which streams
 * stay stopped: those marked as spam, and any Postmark wouldn't lift.
 */
export async function resubscribe(db: Db, token: string, email: string): Promise<{ lifted: StoppedEmail[]; left: StoppedEmail[] }> {
  const address = email.trim().toLowerCase();
  const lifted: StoppedEmail[] = [];
  const left: StoppedEmail[] = [];
  for (const stop of await stoppedEmails(db, address)) {
    if (!canResubscribe(stop) || !(await deleteSuppression(token, stop.stream, address))) {
      left.push(stop);
      continue;
    }
    await db`delete from public.email_unsubscribes where email = ${address} and stream = ${stop.stream}`;
    lifted.push(stop);
  }
  const turnOn = (stream: string) => lifted.some((s) => s.stream === stream);
  if (turnOn("updates") || turnOn("notifications")) {
    await db`
      update public.profiles p
      set email_notify = case when ${turnOn("updates")} and not ('update_post' = any(p.email_notify))
                              then array_append(p.email_notify, 'update_post') else p.email_notify end,
          email_notifications = p.email_notifications or ${turnOn("notifications")}
      from auth.users u
      where u.id = p.id and lower(u.email) = ${address}
    `;
  }
  return { lifted, left };
}
