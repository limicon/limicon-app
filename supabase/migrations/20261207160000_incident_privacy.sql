-- Tags and extra privacy on incident reports (docs/feature-incident-reports.md). Each names answer
-- keeps the members its "@Name" tags point to, as [{ "id", "name" }]. A reporter can ask that the
-- report be hidden from everyone they tagged: `hidden_from` lists them, and the app leaves those
-- admins out of the console's list, its count, the bell and the Archive.
alter table public.incident_reports
  add column affected_mentions jsonb not null default '[]',
  add column others_mentions jsonb not null default '[]',
  add column witness_mentions jsonb not null default '[]',
  add column private boolean not null default false,
  add column hidden_from uuid[] not null default '{}',
  add constraint incident_reports_hidden_only_when_private check (private or cardinality(hidden_from) = 0);
