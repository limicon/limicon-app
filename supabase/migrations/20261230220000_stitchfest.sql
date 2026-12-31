-- Stitchfest (docs/feature-stitchfest.md): each edition's event details, which admins edit, and
-- members' applications to present at it. An application shows on the members' Stitchfest page
-- once an admin approves it. Like every table, RLS is enabled with no policies.
create table public.stitchfest_events (
  id bigint generated always as identity primary key,
  edition_id bigint not null unique references public.editions (id) on delete cascade,
  starts_at timestamptz,
  -- Optional: an event may have no set end.
  ends_at timestamptz,
  -- The zone the times were entered in. Members see them in their own.
  time_zone text,
  -- Rich text, checked by the app before saving.
  description jsonb,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check ((starts_at is null) = (time_zone is null)),
  check (ends_at is null or starts_at is not null)
);

alter table public.stitchfest_events enable row level security;

create table public.stitchfest_applications (
  id uuid primary key default gen_random_uuid(),
  edition_id bigint not null references public.editions (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  -- In the media bucket. Without one, the page shows the member's profile picture.
  image_key text,
  description text not null check (char_length(description) between 1 and 2000),
  looking_for text[] not null check (looking_for <@ array['collaborators', 'funding', 'advisors', 'other'] and cardinality(looking_for) > 0),
  -- What they typed beside Other.
  looking_for_other text check (char_length(looking_for_other) between 1 and 200),
  project_link text check (project_link ~ '^https://' and char_length(project_link) <= 2000),
  added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (('other' = any(looking_for)) = (looking_for_other is not null))
);

alter table public.stitchfest_applications enable row level security;

create index stitchfest_applications_by_edition on public.stitchfest_applications (edition_id, status);
create index stitchfest_applications_by_profile on public.stitchfest_applications (profile_id);

create trigger log_change_write after insert or update on public.stitchfest_events
  for each row execute function public.log_change('updated_at', 'updated_by');
create trigger log_change_delete before delete on public.stitchfest_events
  for each row execute function public.log_change();
-- Approvals and declines are in the archive, as is an application that goes with its account.
create trigger log_change_write after update on public.stitchfest_applications
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.stitchfest_applications
  for each row execute function public.log_change();

-- Admins reword and add to the application form in Admin → Forms.
alter table public.member_forms drop constraint member_forms_id_check;
alter table public.member_forms add constraint member_forms_id_check
  check (id in ('host-session', 'host-feedback', 'harvest', 'incident', 'session-content', 'registration', 'stitchfest'));
