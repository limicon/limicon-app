-- Sessions no longer carry an Organizing Team co-creation flag: the team's meetings are ordinary
-- sessions, and repeating sessions cover the ones that recur.
alter table public.sessions drop column is_cocreation_meeting;
