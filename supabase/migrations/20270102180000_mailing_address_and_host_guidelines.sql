-- The registration form's address question says why to answer it, in its label alone. An address
-- question admins added themselves has a key made from its label.
update public.registration_fields
set label = 'Your mailing address (optional, but we have been known to mail out surprises)', help = null, required = false
where key = 'address' or (kind in ('short', 'long') and label ilike 'your mailing address%');

-- Registrants no longer confirm adding team@limicon.org to their contacts. Answers already given stay.
delete from public.registration_fields where key = 'confirm_contacts';

-- The host guidelines, edited with the policies (docs/feature-admin-console.md). With no body yet,
-- members see the text that ships with the app.
insert into public.site_documents (slug, title) values ('host-guidelines', 'Host Guidelines')
on conflict (slug) do nothing;
