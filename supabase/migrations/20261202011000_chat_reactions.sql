-- Emoji reactions to chat messages (docs/feature-community.md → Chats). Like every table, RLS is
-- enabled with no policies. Like the messages, they aren't in change_log: only the people who can
-- see a message may see its reactions (PRD MSG-5).
create table public.chat_message_reactions (
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null check (char_length(reaction) between 1 and 16),
  created_at timestamptz not null default now(),
  -- Each member has one per message.
  primary key (message_id, profile_id)
);

alter table public.chat_message_reactions enable row level security;

-- Goes up each time a reaction in the chat is given, changed or taken back, so an open chat knows
-- to reload. A count of reactions would miss a changed one.
alter table public.chats add column reaction_changes bigint not null default 0;
