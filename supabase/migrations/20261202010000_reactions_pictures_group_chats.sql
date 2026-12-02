-- Emoji reactions, pictures on comments and chat messages, and group chats
-- (docs/feature-community.md). Like every table, RLS is enabled with no policies.

-- Reactions. Each member has one per post or comment, and a like is the 👍 reaction. The limit
-- fits the longest emoji, which are several characters joined together; the app checks that it's
-- a single emoji (app/lib/reactions.ts).
alter table public.community_post_likes
  add column reaction text not null default '👍' check (char_length(reaction) between 1 and 16);

create table public.community_comment_likes (
  comment_id uuid not null references public.community_comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null default '👍' check (char_length(reaction) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id)
);

alter table public.community_comment_likes enable row level security;

-- Archived as post likes are. Changing a reaction is logged too, since any emoji can be chosen.
create trigger log_change_delete before delete on public.community_comment_likes
  for each row execute function public.log_change();
create trigger log_change_write after update on public.community_comment_likes
  for each row execute function public.log_change();
create trigger log_change_write after update on public.community_post_likes
  for each row execute function public.log_change();

-- A comment can be words, a picture or GIF in the media bucket, or both.
alter table public.community_comments
  add column image_key text check (image_key ~ '^[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  drop constraint community_comments_body_check,
  add constraint community_comments_body_check
    check (char_length(body) <= 2000 and (body <> '' or image_key is not null));

-- The picture each earlier version had.
alter table public.community_comment_versions add column image_key text;

-- So can a chat message. Its picture is kept under `chat/`, which the public /media/ address
-- never serves (app/routes/members/chat-pictures.ts).
alter table public.chat_messages
  add column image_key text check (image_key ~ '^chat/[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  -- True for what someone did to a group, such as "added Grace". The page puts their name first.
  add column event boolean not null default false,
  add constraint chat_messages_body_check check (body <> '' or image_key is not null);

create index chat_messages_by_image on public.chat_messages (image_key) where image_key is not null;

-- A chat with a name is a group. Its people are in chat_group_members, not member_a and member_b.
alter table public.chats
  add column name text check (char_length(name) between 1 and 80),
  add constraint chats_group_check check (name is null or (member_a is null and member_b is null));

create table public.chat_group_members (
  -- The lowest in a group is its longest-standing member, who can remove people.
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.chats (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- They see only messages after this one: what was said before they joined stays with the
  -- people who were there.
  joined_after_id bigint not null,
  -- The last message they've read.
  read_id bigint not null,
  joined_at timestamptz not null default now(),
  unique (chat_id, profile_id)
);

alter table public.chat_group_members enable row level security;

create index chat_group_members_by_profile on public.chat_group_members (profile_id);
