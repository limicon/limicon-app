-- Repeating sessions with no end date (docs/feature-liminal-calendar.md, LIM-2 and LIM-2a).

-- Dates of a year-round session after Limicon's last day belong to Liminal Calendar only, so they
-- have no edition, and Limicon's queries, which all filter by edition, leave them out.
alter table public.sessions alter column edition_id drop not null;
alter table public.sessions add constraint sessions_edition_unless_year_round
  check (edition_id is not null or year_round);

-- One row per series with no end date. The app keeps its next 12 weeks of dates created: a job
-- run by the Worker's Cron Trigger adds each new date by copying the series' latest one. Ending
-- the series deletes the row. Series with an end date have no row; their sessions are all there is.
create table public.session_series (
  id uuid primary key,
  repeat text not null check (repeat in ('weekly', 'biweekly')),
  created_at timestamptz not null default now()
);

alter table public.session_series enable row level security;
