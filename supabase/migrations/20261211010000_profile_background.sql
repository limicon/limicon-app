-- The banner across the top of a member's profile (docs/feature-profiles.md): an uploaded photo,
-- or one color (solid) or two (a gradient). At most one of the two is set. The patterns match
-- IMAGE_KEY in app/lib/media.ts and HEX_COLOR in app/lib/profile-background.ts.
alter table public.profiles
  add column background_photo_key text check (background_photo_key ~ '^[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  add column background_colors text[] check (
    cardinality(background_colors) between 1 and 2
    and array_to_string(background_colors, ',') ~ '^#[0-9a-f]{6}(,#[0-9a-f]{6})?$'
  ),
  add constraint profiles_one_background check (background_photo_key is null or background_colors is null);
