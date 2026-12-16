-- A report is also hidden from the admins tagged in a Tag admins question, whether or not it's
-- private (docs/feature-incident-reports.md), so `hidden_from` may list people on any report.
alter table public.incident_reports drop constraint incident_reports_hidden_only_when_private;
