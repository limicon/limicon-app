-- Events created on Liminal Calendar (docs/feature-liminal-calendar.md, LIM-15) have no edition,
-- and no Limicon theme or session type. Publishing still needs a time; a theme and a type only
-- for Limicon's sessions.
alter table public.sessions drop constraint sessions_published_complete;
alter table public.sessions add constraint sessions_published_complete check (
  not published
  or (starts_at is not null and (edition_id is null or (theme is not null and session_types <> '{}')))
);
