-- The admin switch that opens the Host a Session form to members (CAL-9). The schedule is always
-- visible; this switch only decides whether members can start a new session. Admins always can.
alter table public.editions rename column calendar_open to host_form_open;
