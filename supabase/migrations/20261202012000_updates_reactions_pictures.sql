-- Emoji reactions to Updates posts and comments, and pictures on Updates comments, as in Community
-- (docs/feature-updates.md → Reactions and comments). Like every table, RLS is enabled with no policies.

-- Each member has one reaction to each post or comment, and a like is the 👍 reaction.
alter table public.update_post_likes
  add column reaction text not null default '👍' check (char_length(reaction) between 1 and 16);

create table public.update_comment_likes (
  comment_id uuid not null references public.update_comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null default '👍' check (char_length(reaction) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id)
);

alter table public.update_comment_likes enable row level security;

create trigger log_change_delete before delete on public.update_comment_likes
  for each row execute function public.log_change();
create trigger log_change_write after update on public.update_comment_likes
  for each row execute function public.log_change();
create trigger log_change_write after update on public.update_post_likes
  for each row execute function public.log_change();

-- A comment can be words, a picture or GIF in the media bucket, or both.
alter table public.update_comments
  add column image_key text check (image_key ~ '^[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$'),
  drop constraint update_comments_body_check,
  add constraint update_comments_body_check
    check (char_length(body) <= 2000 and (body <> '' or image_key is not null));

-- The picture before and after each edit.
alter table public.update_comment_edits
  add column previous_image_key text,
  add column new_image_key text;

-- Restoring sets only the columns a logged row has. A column added since it was logged, such as
-- `reaction`, gets its default: null there would fail the whole restore.
create or replace function public.restore_deleted(change_id bigint, restorer uuid)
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
      where table_schema = 'public' and table_name = entry.table_name and is_generated = 'NEVER'
        and jsonb_exists(entry.old_row, column_name::text);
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
