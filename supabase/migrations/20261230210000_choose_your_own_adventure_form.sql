-- Choose Your Own Adventure: members' wishes for Limicon. It is an ordinary form made from scratch
-- (docs/feature-admin-console.md → Forms made from scratch), so admins reword, reorder and add to it,
-- and read its responses, under Forms in the console. Its questions are ready, so it starts shown,
-- unlike a form from Add New Form. A form already at this address is left as it is.
insert into public.custom_forms (slug, title, intro, shown, additions)
values (
  'choose-your-own-adventure',
  'Choose Your Own Adventure',
  'Make your wishes for Limicon. Answer as many questions as you like, and come back whenever you have a new wish.',
  true,
  '{
    "hidden": [],
    "slots": {
      "main": {
        "questions": [],
        "sections": [
          {
            "id": "wishes000001",
            "heading": "Your wishes help co-create Limicon in real time",
            "intro": "",
            "showIf": null,
            "questions": [
              {"id": "wishsession1", "kind": "long", "label": "What session would you like to participate in?", "help": "", "required": false, "options": []},
              {"id": "wishtopic001", "kind": "long", "label": "What topic would you like to learn more about?", "help": "", "required": false, "options": []},
              {"id": "wishpractice", "kind": "long", "label": "What practice would you like to get better at?", "help": "", "required": false, "options": []},
              {"id": "wishconverse", "kind": "long", "label": "What conversation would you like to be a part of?", "help": "", "required": false, "options": []},
              {"id": "wishmeet0001", "kind": "long", "label": "Who would you like to meet?", "help": "", "required": false, "options": []},
              {"id": "wishfeel0001", "kind": "long", "label": "How would you like to feel?", "help": "", "required": false, "options": []},
              {"id": "wishhappen01", "kind": "long", "label": "What do you wish will happen?", "help": "", "required": false, "options": []}
            ]
          }
        ]
      }
    }
  }'
)
on conflict (slug) do nothing;
