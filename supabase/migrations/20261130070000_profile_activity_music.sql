-- Two more choices on a member's profile (docs/feature-profiles.md): whether it lists their recent
-- activity, on unless they turn it off, and a song that plays when someone opens it. `music_key` is
-- the song's file in the media bucket; its pattern matches MUSIC_KEY in app/lib/profile-music.ts.
alter table public.profiles
  add column show_activity boolean not null default true,
  add column music_key text check (music_key ~ '^music/[0-9a-f-]{36}\.(mp3|m4a|wav)$');
