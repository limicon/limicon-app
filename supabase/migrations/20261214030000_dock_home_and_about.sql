-- The public site opens on the dock at night (docs/feature-admin-console.md → The dock at night):
-- the front page becomes the full-screen dock, with the team's welcome on its sign and three
-- messages in bottles, and an About page joins the menu, its topics on paper scrolls over the same
-- night. Admins edit both in the website builder. The front page's earlier sections stay in the
-- Archive (change_log), so they can be brought back.

update public.site_pages
set sections = $json$[
 {
  "id": "dock",
  "type": "dock",
  "background": {
   "kind": "night"
  },
  "effect": "none",
  "sign": "We find ourselves in a liminal space, a time between worlds, entrenched in a metacrisis, and embedded in cultural systems that are inadequate for a regenerative future.\n\nWe are people living the question: How do we become the humans we need to be, both individually and collectively, to be in service to hospicing the old systems and midwifing the new systems that are emerging?\n\nPart we-space, part choose your own adventure, part field-nurturing experiment, Limicon 2027 is an online convention running four weeks, centered around the spring equinox  (March 6th - April 3rd. Experience a unique convergence of people and process designed to help us navigate these uncertain times and discover new ways of being and acting.\n\nLet's see what emerges from the field this year!",
  "bottles": [
   {
    "title": "What is an un-conference?",
    "message": "At an un-conference, the people who come set the agenda. There's no lineup of keynote speakers.\n\nAnyone with a ticket can host a session, and it goes on the calendar without anyone approving it."
   },
   {
    "title": "What is Open Space?",
    "message": "Open Space is a way of meeting with a few simple principles:\n\n- Whoever comes are the right people.\n- Whatever happens is the only thing that could have.\n- Whenever it starts is the right time.\n- When it's over, it's over.\n\nAnd one law: if you're not learning or contributing where you are, use your two feet and go somewhere you can."
   },
   {
    "title": "Your Invitation to Limicon",
    "message": "Come as you are. Bring a question you can't stop thinking about, a skill to share, or just your curiosity.\n\nFor a few weeks each spring, people from around the world gather in the space between what was and what's next. We'd love you to be one of them."
   }
  ]
 }
]$json$::jsonb, updated_at = now()
where slug = 'home';

insert into public.site_pages (slug, title, menu_label, in_menu, published, sort_order, sections)
values (
  'about', 'About Limicon 2027', 'About', true, true,
  (select coalesce(min(sort_order), 1) - 1 from public.site_pages where slug <> 'home'),
  $json$[
 {
  "id": "how-it-works",
  "type": "steps",
  "background": {
   "kind": "night"
  },
  "effect": "none",
  "heading": "How Limicon Works",
  "layout": "columns",
  "steps": [
   {
    "title": "Show Up Together",
    "text": "Register. Introduce yourself in the Hylo social hub. Come meet new connections at the big kickoff, March 6th at 3pm EST."
   },
   {
    "title": "Awaken to Possibility",
    "text": "Four weeks of emergence beckon: Watch as the calendar fills with sessions. Sketch & scheme on the Miro whiteboard. Connect & reflect on Hylo. Add your offering to the session schedule."
   },
   {
    "title": "Flow with the Field",
    "text": "You can't do it all: Follow your resonance through categories: Practice, inquiry, relating, presentation, collaboration, fun. Show up with openness and attune to new sparks."
   },
   {
    "title": "Reflect and Evolve",
    "text": "What can we notice happening? Join the sense-making in weekly weaving sessions as we touch emergent themes and right next steps, all the way through to closing ceremonies."
   }
  ]
 },
 {
  "id": "together",
  "type": "text",
  "background": {
   "kind": "night"
  },
  "effect": "none",
  "doc": {
   "type": "doc",
   "content": [
    {
     "type": "heading",
     "attrs": {
      "level": 2,
      "textAlign": "center"
     },
     "content": [
      {
       "type": "text",
       "text": "Building Limicon Together"
      }
     ]
    },
    {
     "type": "paragraph",
     "content": [
      {
       "type": "text",
       "text": "Limicon is a co-creation event. Attendees are welcome to join any and all sessions, host a session of their own, and casually interact either via video or text communication before, during, and after Limicon 2026."
      }
     ]
    },
    {
     "type": "paragraph",
     "content": [
      {
       "type": "text",
       "text": "We hope this feels playful and fun - like putting on some music and seeing who comes to dance!"
      }
     ]
    }
   ]
  }
 },
 {
  "id": "principles",
  "type": "steps",
  "background": {
   "kind": "night"
  },
  "effect": "none",
  "heading": "Open Space Technology Principles",
  "layout": "list",
  "steps": [
   {
    "title": "Whoever comes are the right people",
    "text": "Since people can choose what sessions to attend there has to be to trust, that the people that come are the right people. Even if a session only has two attendees, these two people might be exactly the right people to meet at that time to do something great together."
   },
   {
    "title": "Whatever happens is the only thing that could have happened",
    "text": "Open Space Technology events have an emerging character. No one can possibly predict, how things might unfold. Therefore, members are invited to concentrate on the moment with an open mind."
   },
   {
    "title": "Whenever it starts is the right time",
    "text": "Creativity moves on its own timeline independent of the meeting or event schedule. Therefore, members should be attentive to when creativity arises. Whether that is as part of the group sessions or in one to one conversations at the lunch buffet."
   },
   {
    "title": "When it is over, it is over",
    "text": "Getting the work done is more important than sticking to the schedule. When a group is in the perfect flow, then they can decide to continue their discussions. Or, if they finish their topic earlier, the can also close the session and do something else instead."
   }
  ]
 },
 {
  "id": "about-buttons",
  "type": "buttons",
  "background": {
   "kind": "night"
  },
  "effect": "none",
  "align": "center",
  "buttons": [
   {
    "label": "Register",
    "href": "/tickets",
    "style": "primary"
   },
   {
    "label": "View FAQ",
    "href": "/faq",
    "style": "secondary"
   }
  ]
 }
]$json$::jsonb
)
on conflict (slug) do nothing;
