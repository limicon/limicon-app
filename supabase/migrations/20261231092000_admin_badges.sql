-- Badges, the red numbers beside the console's menu items, as each person with a role wants them
-- (docs/feature-admin-console.md → Settings). Like every table, RLS is enabled with no policies.

-- What someone turned on or off. A badge with no row follows its default in app/lib/admin-badges.ts.
create table public.admin_badge_choices (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  badge text not null,
  shown boolean not null,
  primary key (profile_id, badge)
);

alter table public.admin_badge_choices enable row level security;

-- For the badges that count what's new: when someone last opened the page it's on, or turned the
-- badge on. `page` is a BadgePage in app/lib/admin-badges.ts.
create table public.admin_badge_seen (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  page text not null,
  seen_at timestamptz not null default now(),
  primary key (profile_id, page)
);

alter table public.admin_badge_seen enable row level security;
