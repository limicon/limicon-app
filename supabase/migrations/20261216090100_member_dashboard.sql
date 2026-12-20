-- Members home's dashboard (docs/feature-profiles.md → Dashboard). `dashboard_widgets` is the
-- member's widgets in their order, null for the default; a widget left out is hidden.
-- `home_seen_at` is when they last opened Members home, and `previous_visit_at` when their visit
-- before this one ended, so the widgets can show what's new since then.
alter table public.profiles
  add column dashboard_widgets text[],
  add column home_seen_at timestamptz,
  add column previous_visit_at timestamptz;
