-- Which part of a profile's background photo shows in the banner (docs/feature-profiles.md), as
-- CSS background-position percentages; null centers it. Members set it by dragging the photo.
alter table public.profiles
  add column background_photo_x smallint check (background_photo_x between 0 and 100),
  add column background_photo_y smallint check (background_photo_y between 0 and 100);
