-- The contact form's subjects (app/lib/contact.ts) are General Questions, Tech & Accessibility and
-- Concern or Tension. Emails, their drafts, tasks and who sees which emails under any other subject move to the one
-- that covers it: accessibility to tech, the rest to general.
create function pg_temp.contact_subject(topic text) returns text language sql immutable as $$
  select case
    when topic = 'accessibility' then 'tech'
    when topic in ('tickets', 'hosting', 'involved', 'feedback', 'press') then 'general'
    else topic
  end
$$;

update public.inbox_threads set topic = pg_temp.contact_subject(topic) where topic <> pg_temp.contact_subject(topic);
update public.inbox_drafts set topic = pg_temp.contact_subject(topic) where topic <> pg_temp.contact_subject(topic);
update public.admin_tasks set topic = pg_temp.contact_subject(topic) where topic <> pg_temp.contact_subject(topic);

insert into public.inbox_topic_watchers (topic, profile_id)
select pg_temp.contact_subject(topic), profile_id from public.inbox_topic_watchers where topic <> pg_temp.contact_subject(topic)
on conflict do nothing;
delete from public.inbox_topic_watchers where topic <> pg_temp.contact_subject(topic);
