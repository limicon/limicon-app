-- The wording of the registration steps, from the email to the welcome tour, is edited in the
-- registration preview (app/lib/registration-wording.ts) and kept beside the members' forms' wording,
-- with the same archive. The form's own questions stay in registration_fields.
alter table public.member_forms drop constraint member_forms_id_check;
alter table public.member_forms add constraint member_forms_id_check
  check (id in ('host-session', 'host-feedback', 'harvest', 'incident', 'session-content', 'registration'));
