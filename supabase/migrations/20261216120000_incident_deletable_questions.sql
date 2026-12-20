-- Admins may delete any Incident Report question but "What happened?" (app/lib/form-wording.ts →
-- `deletable`), so reports sent after have no answer to it. Reports sent before keep theirs. The
-- lists stay not null and are empty instead.
alter table public.incident_reports
  alter column contact_by drop not null,
  alter column occurred_on drop not null,
  alter column place drop not null,
  alter column affected drop not null,
  alter column resolution_attempted drop not null,
  alter column resolved drop not null;
