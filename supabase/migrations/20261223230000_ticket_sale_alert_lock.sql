-- A ticket sale's alert to admins locks each one's profile as it's read. An account deletion already
-- under way then finishes first and that admin is skipped; unlocked, it could finish before the
-- foreign key check and fail the purchase being recorded. As in `queueAlert` (app/lib/admin-alerts.server.ts).
create or replace function public.queue_ticket_email() returns trigger
language plpgsql as $$
begin
  if new.status in ('paid', 'comp') and (tg_op = 'INSERT' or old.status not in ('paid', 'comp')) and not new.imported then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe)
    values (case new.status when 'comp' then 'comp_ticket' else 'ticket_confirmation' end, new.profile_id, new.id, 'ticket:' || new.id)
    on conflict (dedupe) do nothing;
    if new.status = 'paid' then
      insert into public.email_outbox (automation, alert, profile_id, about_profile_id, ticket_id, dedupe)
      select 'admin_alert', 'ticket_sold', p.id, new.profile_id, new.id, 'ticket_sold:' || new.id || ':' || p.id
      from public.admin_email_settings s
      join public.profiles p on p.id = s.profile_id
      where not s.scheduled and 'ticket_sold' = any (s.alerts) and p.id <> new.profile_id
        and exists (
          select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
          where a.profile_id = p.id and (r.key = 'full' or 'orders' = any (r.privileges))
        )
      for key share of p
      on conflict (dedupe) do nothing;
    end if;
  end if;
  return null;
end;
$$;
