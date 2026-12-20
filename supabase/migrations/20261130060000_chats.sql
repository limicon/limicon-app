-- Private chats between two members, and notifications that tell "seen" from "read"
-- (docs/feature-community.md → Chats, Notifications). Like every table, RLS is enabled with no
-- policies.

-- One chat per pair of members, the lower id first. Each side's `read_id` is the last message
-- they've read.
create table public.chats (
  id uuid primary key default gen_random_uuid(),
  member_a uuid references public.profiles (id) on delete set null,
  member_b uuid references public.profiles (id) on delete set null,
  a_read_id bigint not null default 0,
  b_read_id bigint not null default 0,
  created_at timestamptz not null default now(),
  check (member_a < member_b),
  unique (member_a, member_b)
);

alter table public.chats enable row level security;

create index chats_by_member_b on public.chats (member_b);

-- Messages can't be edited or deleted, so nothing a member writes is lost. They aren't in
-- change_log: only the two people in a chat may read it (PRD MSG-5). Deleting an account keeps
-- its messages, without their sender.
create table public.chat_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.chats (id),
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null,
  -- The same text with its formatting, when it has any, as in Community.
  body_doc jsonb,
  created_at timestamptz not null default now()
);

alter table public.chat_messages enable row level security;

create index chat_messages_by_chat on public.chat_messages (chat_id, id desc);

-- Opening the bell's pop-up marks notifications seen, which clears its number. Each keeps its red
-- dot until it's opened or marked read.
alter table public.notifications add column seen_at timestamptz;
update public.notifications set seen_at = read_at where read_at is not null;
create index notifications_unseen on public.notifications (recipient_id) where seen_at is null;
