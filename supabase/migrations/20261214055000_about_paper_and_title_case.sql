-- On the About page, Building Limicon Together continues How Limicon Works' paper scroll
-- (joinAbove: see paperRuns in app/lib/site-pages.ts), and the site's headings are in title case.
-- Only the seeded wording changes: a heading an admin has already reworded stays as they wrote it.
-- Drafts get the same changes, so publishing one doesn't bring the old wording back.

create function pg_temp.title_case(sections jsonb) returns jsonb language sql as $$
  select replace(replace(replace(replace(replace(replace(replace(sections::text,
    '"title": "Whoever comes are the right people"', '"title": "Whoever Comes Are the Right People"'),
    '"title": "Whatever happens is the only thing that could have happened"', '"title": "Whatever Happens Is the Only Thing That Could Have Happened"'),
    '"title": "Whenever it starts is the right time"', '"title": "Whenever It Starts Is the Right Time"'),
    '"title": "When it is over, it is over"', '"title": "When It Is Over, It Is Over"'),
    '"title": "Flow with the Field"', '"title": "Flow With the Field"'),
    '"title": "What is an un-conference?"', '"title": "What Is an Un-Conference?"'),
    '"title": "What is Open Space?"', '"title": "What Is Open Space?"')::jsonb
$$;

create function pg_temp.join_together(sections jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(
    case when s->>'id' = 'together' then s || '{"joinAbove": true}'::jsonb else s end
    order by n
  ), '[]'::jsonb)
  from jsonb_array_elements(sections) with ordinality as e(s, n)
$$;

update public.site_pages
set sections = pg_temp.title_case(sections)
where slug in ('home', 'about');

update public.site_pages
set sections = pg_temp.join_together(sections)
where slug = 'about';

update public.site_page_drafts d
set draft = jsonb_set(d.draft, '{sections}',
  case when p.slug = 'about' then pg_temp.join_together(pg_temp.title_case(d.draft->'sections'))
       else pg_temp.title_case(d.draft->'sections') end)
from public.site_pages p
where p.id = d.page_id and p.slug in ('home', 'about') and jsonb_typeof(d.draft->'sections') = 'array';
