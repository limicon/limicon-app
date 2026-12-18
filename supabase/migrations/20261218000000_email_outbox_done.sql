-- A finished email keeps its row for a while, so an event the every-minute cron finds again, such
-- as a session starting tomorrow, meets its `dedupe` and isn't emailed twice.
alter table public.email_outbox add column done_at timestamptz;

drop index public.email_outbox_due;
create index email_outbox_due on public.email_outbox (send_after) where done_at is null;
