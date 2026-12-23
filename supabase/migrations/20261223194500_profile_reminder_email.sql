-- Someone reaching the profile step after paying, or a comp ticket's questions, is reminded a day
-- later if they're still on it (docs/feature-admin-console.md → Sending automations). A trigger
-- queues it, since Stripe's webhook can start the step without the person coming back.
create function public.queue_profile_reminder() returns trigger
language plpgsql as $$
begin
  if new.welcome_step = 'profile' and (tg_op = 'INSERT' or old.welcome_step is distinct from 'profile') then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe, send_after)
    select 'profile_unfinished', new.profile_id, t.id, 'profile_unfinished:' || new.edition_id || ':' || new.profile_id, now() + interval '24 hours'
    from public.tickets t
    where t.profile_id = new.profile_id and t.edition_id = new.edition_id and t.status in ('paid', 'comp')
    limit 1
    on conflict (dedupe) do nothing;
  end if;
  return null;
end;
$$;

create trigger registrations_queue_profile_reminder
  after insert or update of welcome_step on public.registrations
  for each row execute function public.queue_profile_reminder();
