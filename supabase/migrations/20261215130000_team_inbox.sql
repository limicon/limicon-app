-- The team inbox (docs/feature-admin-console.md → The team inbox): team@limicon.org's mail in
-- the console, for admins whose role has the `inbox` privilege. Contact form messages land here
-- as well as in Gmail; admins reply, forward and assign from here, and replies to the app's
-- emails come back through Postmark's inbound webhook. Like every table, RLS is enabled with no
-- policies. The inbox keeps its own Deleted folder, emptied after 30 days, so the archive
-- (change_log) doesn't keep these rows.

-- One conversation with one outside correspondent.
create table public.inbox_threads (
  id uuid primary key default gen_random_uuid(),
  -- What it's about, for each admin's default filter: a contact form subject's key
  -- (app/lib/contact.ts) or 'other' for anything else.
  topic text not null default 'other' check (topic ~ '^[a-z_]{1,40}$'),
  subject text not null check (char_length(subject) between 1 and 300),
  correspondent_name text check (char_length(correspondent_name) between 1 and 200),
  correspondent_email text not null check (char_length(correspondent_email) between 3 and 254),
  assigned_to uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz,
  -- Unread until its assignee opens it; a new incoming message or a reassignment makes it unread
  -- again.
  read_at timestamptz,
  read_by uuid references public.profiles (id) on delete set null,
  -- Set when an admin replies from the app or ticks Replied; a new incoming message clears it.
  replied_at timestamptz,
  replied_by uuid references public.profiles (id) on delete set null,
  -- clock_timestamp, not now(), so messages written in one transaction keep their order.
  last_message_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  -- The mailbox hash in the Reply-To of the app's emails, so a reply finds its thread.
  reply_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create index inbox_threads_recent on public.inbox_threads (last_message_at desc);
create index inbox_threads_deleted on public.inbox_threads (deleted_at) where deleted_at is not null;

alter table public.inbox_threads enable row level security;

create table public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.inbox_threads (id) on delete cascade,
  -- 'in' from the correspondent; 'out' from the team, sent from the app or, for a Gmail reply
  -- that reached the inbound address, from Gmail (sent_by null).
  direction text not null check (direction in ('in', 'out')),
  from_name text check (char_length(from_name) <= 200),
  from_email text not null check (char_length(from_email) between 3 and 254),
  to_email text not null check (char_length(to_email) between 3 and 254),
  body text not null check (char_length(body) <= 100000),
  sent_by uuid references public.profiles (id) on delete set null,
  -- Postmark's MessageID for inbound mail, so a retried webhook adds nothing.
  postmark_id text unique,
  created_at timestamptz not null default clock_timestamp()
);

create index inbox_messages_thread on public.inbox_messages (thread_id, created_at);

alter table public.inbox_messages enable row level security;

-- Each admin's own stars.
create table public.inbox_stars (
  thread_id uuid not null references public.inbox_threads (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, profile_id)
);

alter table public.inbox_stars enable row level security;

-- Which admins see which topics in their inbox by default (the inbox's Settings).
create table public.inbox_topic_watchers (
  topic text not null check (topic ~ '^[a-z_]{1,40}$'),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (topic, profile_id)
);

alter table public.inbox_topic_watchers enable row level security;

create table public.inbox_signatures (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) <= 2000),
  updated_at timestamptz not null default now()
);

alter table public.inbox_signatures enable row level security;

-- Each admin's unsent emails: a new one (thread_id null) or a reply in a thread.
create table public.inbox_drafts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  thread_id uuid references public.inbox_threads (id) on delete cascade,
  to_email text not null default '' check (char_length(to_email) <= 254),
  subject text not null default '' check (char_length(subject) <= 300),
  topic text not null default 'other' check (topic ~ '^[a-z_]{1,40}$'),
  body text not null default '' check (char_length(body) <= 100000),
  updated_at timestamptz not null default now()
);

-- One reply draft per admin per thread.
create unique index inbox_drafts_reply on public.inbox_drafts (profile_id, thread_id) where thread_id is not null;

alter table public.inbox_drafts enable row level security;

-- The forwarding log under each thread: to another admin (shown in their inbox, and taken back
-- while they haven't opened it) or emailed to an address (final).
create table public.inbox_forwards (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.inbox_threads (id) on delete cascade,
  forwarded_by uuid references public.profiles (id) on delete set null,
  to_profile uuid references public.profiles (id) on delete cascade,
  to_email text check (char_length(to_email) between 3 and 254),
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default clock_timestamp(),
  seen_at timestamptz,
  taken_back_at timestamptz,
  check ((to_profile is null) <> (to_email is null))
);

create index inbox_forwards_thread on public.inbox_forwards (thread_id, created_at);
create index inbox_forwards_to on public.inbox_forwards (to_profile) where to_profile is not null;

alter table public.inbox_forwards enable row level security;
