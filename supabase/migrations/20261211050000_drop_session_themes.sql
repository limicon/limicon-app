-- Sessions no longer have a theme; session types alone describe them. Limicon's sessions still
-- need a session type to publish, and Liminal Calendar's events (no edition) don't.
alter table public.sessions drop constraint sessions_published_complete;
alter table public.sessions add constraint sessions_published_complete check (
  not published
  or (starts_at is not null and (edition_id is null or session_types <> '{}'))
);
alter table public.sessions drop column theme;
