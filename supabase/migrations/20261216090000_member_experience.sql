-- How each member experiences the Members area: Simple, Dreamy or Immersive (docs/feature-profiles.md
-- → Experience). Null until they choose on the slider after "Welcome to Limicon"; the area shows
-- Simple until then. Saved with the profile so it follows them to every device.
alter table public.profiles
  add column experience text check (experience in ('simple', 'dreamy', 'immersive'));
