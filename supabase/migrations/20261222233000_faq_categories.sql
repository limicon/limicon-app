-- The headline each FAQ question sits under (app/lib/faq.ts has their names and order). Null counts
-- as About Limicon: a question deleted before this column existed comes back from the Archive without one.
alter table public.faq_entries
  add column category text check (category in ('about', 'tickets', 'data', 'sessions', 'involved', 'accessibility'));

-- The questions already on the list. Any not named here stay under About Limicon.
update public.faq_entries f set category = v.category
from (values
  ('Can I bring a friend?', 'tickets'),
  ('Where does the money from ticket sales go?', 'tickets'),
  ('I don_t see my purchase on my credit card statement.', 'tickets'),
  ('How is my personal data used?', 'data'),
  ('Will the sessions be recorded?', 'data'),
  ('How can I propose a session?', 'sessions'),
  ('How many sessions can I host?', 'sessions'),
  ('Can I make changes to a session I am hosting?', 'sessions'),
  ('Why can_t I access a session I RSVP_ed to?', 'sessions'),
  ('Why can_t I access the Limicon 2026 Calendar?', 'sessions'),
  ('I heard clothing is optional. Is that true?', 'sessions'),
  ('How can I get involved?', 'involved'),
  ('Can accessibility accommodations be made during sessions?', 'accessibility')
) as v (question, category)
-- `_` matches a straight or a curly apostrophe.
where f.question like v.question;
