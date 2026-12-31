-- Admins reword the contact form and Co-Creation Meeting Input, and add questions to them, in
-- Admin → Forms, like the members' forms.
alter table public.member_forms drop constraint member_forms_id_check;
alter table public.member_forms add constraint member_forms_id_check
  check (id in ('host-session', 'host-feedback', 'harvest', 'incident', 'session-content', 'registration', 'stitchfest', 'contact', 'co-creation'));

-- Answers to the questions admins added, each with the question as it was worded. The contact
-- form's go in the letter itself.
alter table public.co_creation_submissions add column added_answers jsonb not null default '[]';
