-- Whether members see a form (docs/feature-admin-console.md → The members' forms). A
-- shown form appears on members' Home when it applies to them, as it always has; a hidden one
-- appears nowhere, and its address sends members back to Home. Host a Session is never hidden:
-- its own switch in Settings opens and closes it.
alter table public.member_forms add column shown boolean not null default true;

-- Forms made with Add New Form start hidden (the app inserts them that way), so a form isn't on
-- every member's Home while admins are still writing it. Forms made before this keep working.
alter table public.custom_forms add column shown boolean not null default true;
