-- How much AI each member wants (docs/feature-profiles.md → AI integration), from the slider in
-- Settings: 'none', 'private' (AI may help, but never reads their profile) or 'full'. It replaces
-- the on/off AI matching choice; members who had turned that off start at 'none'. Only 'full'
-- lets AI read a profile, so anyone below it has no stored matching vector.
alter table public.profiles
  add column ai_integration text not null default 'full' check (ai_integration in ('none', 'private', 'full'));

update public.profiles set ai_integration = 'none' where not ai_matching;

delete from public.profile_matching m
using public.profiles p
where p.id = m.profile_id and p.ai_integration <> 'full';

alter table public.profiles drop column ai_matching;
