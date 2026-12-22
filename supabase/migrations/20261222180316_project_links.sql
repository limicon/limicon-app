-- Where members can read more about a project on someone's profile (docs/feature-profiles.md): a full
-- web address, checked by the app.
alter table public.profile_projects
  add column link text check (char_length(link) between 1 and 300);
