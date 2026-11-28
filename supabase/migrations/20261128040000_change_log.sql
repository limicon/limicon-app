-- The archive of changes (ADM-1): every insert, update and delete in the tables the Organizing
-- Team manages, with when, who and the row before and after. A delete keeps the whole row here,
-- so an admin can restore it from the console's Archive page; nothing deleted is lost.
--
-- Who made a change comes from `app.actor`, which the app sets for the transaction each form
-- post runs in (app/middleware/services.server.ts). Changes made outside a form post, such as a
-- migration or the calendar sync, have no actor.
create table public.change_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles (id) on delete set null,
  table_name text not null,
  -- The row's `id` column as text, for tables that have one.
  row_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_row jsonb,
  new_row jsonb,
  -- The transaction the change was part of. A delete's cascade (a session's hosts and RSVPs)
  -- shares it, so restoring a row restores what was deleted with it.
  txid bigint not null default txid_current(),
  restored_at timestamptz,
  restored_by uuid references public.profiles (id) on delete set null
);

alter table public.change_log enable row level security;

create index change_log_at on public.change_log (at desc);
create index change_log_txid on public.change_log (txid);
create index change_log_deleted on public.change_log (at desc) where action = 'delete';

-- Logs one row's change. Trigger arguments name columns whose changes alone aren't worth
-- logging, such as a member's last schedule layout.
create function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  actor uuid := nullif(current_setting('app.actor', true), '')::uuid;
  ignored text[] := coalesce(tg_argv::text[], '{}');
begin
  if tg_op = 'UPDATE' and (old_row - ignored) = (new_row - ignored) then
    return new;
  end if;
  insert into public.change_log (actor_id, table_name, row_id, action, old_row, new_row)
  values (
    -- An actor whose account is gone is left out rather than failing the change.
    (select id from public.profiles where id = actor),
    tg_table_name,
    coalesce(new_row, old_row) ->> 'id',
    lower(tg_op),
    old_row,
    new_row
  );
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke execute on function public.log_change() from public, anon, authenticated;

-- Deletes log BEFORE the row goes, so a parent is logged before the rows its delete cascades
-- to, and restoring replays them in that order. Inserts and updates log AFTER, with final values.
do $$
declare
  t text;
  noisy constant text[] := array['updated_at', 'schedule_layout', 'time_zone'];
  -- Admin-managed tables: every change is logged.
  managed constant text[] := array[
    'editions', 'ticket_tiers', 'orders', 'tickets', 'comp_invitations', 'registration_fields',
    'site_documents', 'site_pages', 'faq_entries', 'edition_links', 'admin_roles',
    'admin_permissions', 'admin_invitations', 'admin_user_notes', 'sessions', 'session_hosts',
    'update_posts', 'profiles'
  ];
  -- Rows that go with a managed row's delete: only their deletes are logged, so a restore
  -- brings them back too.
  dependent constant text[] := array[
    'session_rsvps', 'host_feedback', 'session_harvests', 'registration_answers',
    'update_comments', 'update_post_likes'
  ];
begin
  foreach t in array managed loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format(
      'create trigger log_change_write after insert or update on public.%I
         for each row execute function public.log_change(%s)',
      t, (select string_agg(quote_literal(c), ', ') from unnest(noisy) c));
    execute format(
      'create trigger log_change_delete before delete on public.%I
         for each row execute function public.log_change()', t);
  end loop;
  foreach t in array dependent loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format(
      'create trigger log_change_delete before delete on public.%I
         for each row execute function public.log_change()', t);
  end loop;
end;
$$;

-- Puts back a deleted row and everything deleted in the same transaction that isn't back yet,
-- returning how many rows came back. Rows go back in the order they were deleted; one whose
-- parent isn't back yet is retried after the others. Identity values are kept, and rows that
-- exist again (by primary key or another unique key) are skipped.
create function public.restore_deleted(change_id bigint, restorer uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx bigint;
  pending bigint[];
  still bigint[];
  entry record;
  cols text;
  inserted integer;
  restored integer := 0;
begin
  select txid into tx from public.change_log where id = change_id and action = 'delete' and restored_at is null;
  if tx is null then return 0; end if;
  pending := array(
    select id from public.change_log
    where txid = tx and action = 'delete' and restored_at is null
    order by id
  );
  loop
    still := '{}';
    foreach change_id in array pending loop
      select table_name, old_row into entry from public.change_log where id = change_id;
      select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
      from information_schema.columns
      where table_schema = 'public' and table_name = entry.table_name and is_generated = 'NEVER';
      begin
        execute format(
          'insert into public.%1$I (%2$s) overriding system value
             select %2$s from jsonb_populate_record(null::public.%1$I, $1)
           on conflict do nothing',
          entry.table_name, cols)
        using entry.old_row;
        get diagnostics inserted = row_count;
        restored := restored + inserted;
        update public.change_log set restored_at = now(), restored_by = restorer where id = change_id;
      exception when foreign_key_violation then
        still := still || change_id;
      end;
    end loop;
    exit when cardinality(still) = 0 or cardinality(still) = cardinality(pending);
    pending := still;
  end loop;
  return restored;
end;
$$;

revoke execute on function public.restore_deleted(bigint, uuid) from public, anon, authenticated;
