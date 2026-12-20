-- The admins' own discussions (docs/feature-admin-console.md → Discussions): posts, comments with
-- replies one level deep, and reactions. Only the Admin role reads them. Like every table, RLS is
-- enabled with no policies. What's said here isn't copied to the archive (change_log), so deleting
-- something deletes it.
create table public.discussion_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) <= 10000),
  body_doc jsonb,
  image_key text check (image_key ~ '^discuss/[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  mentions jsonb not null default '[]',
  -- clock_timestamp, not now(), so things written in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  check (body <> '' or image_key is not null)
);

create table public.discussion_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.discussion_posts (id) on delete cascade,
  -- The comment a reply is under; replies are one level deep.
  parent_id uuid references public.discussion_comments (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) <= 10000),
  body_doc jsonb,
  image_key text check (image_key ~ '^discuss/[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  mentions jsonb not null default '[]',
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  check (body <> '' or image_key is not null)
);

create index discussion_comments_post on public.discussion_comments (post_id, created_at);
create index discussion_comments_parent on public.discussion_comments (parent_id) where parent_id is not null;

create table public.discussion_post_likes (
  post_id uuid not null references public.discussion_posts (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null default '👍' check (char_length(reaction) <= 32),
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);

create table public.discussion_comment_likes (
  comment_id uuid not null references public.discussion_comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null default '👍' check (char_length(reaction) <= 32),
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id)
);

-- What each admin has seen of a post, and whether they're ignoring it. Anything later than seen_at
-- is new to them; no row means they've seen nothing of it since they became an admin.
create table public.discussion_reads (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.discussion_posts (id) on delete cascade,
  seen_at timestamptz,
  ignored boolean not null default false,
  primary key (profile_id, post_id)
);

alter table public.discussion_posts enable row level security;
alter table public.discussion_comments enable row level security;
alter table public.discussion_post_likes enable row level security;
alter table public.discussion_comment_likes enable row level security;
alter table public.discussion_reads enable row level security;

alter table public.email_outbox
  add column discussion_post_id uuid references public.discussion_posts (id) on delete cascade,
  add column discussion_comment_id uuid references public.discussion_comments (id) on delete cascade;
