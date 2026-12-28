/**
 * The welcome tour's stops. `at` is the part of the page a stop describes, by its `data-tour` name,
 * with fallbacks for looks where it lives elsewhere: the first one on screen gets the spotlight.
 * None leaves the card alone on a dimmed page. Titles and texts are what ships with the app; admins
 * reword them in the registration preview under `tour.<id>` (app/lib/registration-wording.ts), so an
 * id never changes.
 *
 * Keep the stops in step with the Members area and its `data-tour` names. A member who left partway
 * is brought back by a stop's place in this list.
 */
export type TourStop = { id: string; title: string; text: string; at?: string[] };

export const TOUR_STOPS: TourStop[] = [
  {
    id: "welcome",
    title: "Welcome to the Members area",
    text: "Here's a quick look around, including a few things that only show up when you need them.",
  },
  {
    id: "dashboard",
    title: "Your dashboard",
    text: "Everything new since your last visit: updates, upcoming sessions, new posts, who joined and more. Choose anything to go straight to it, and use Edit dashboard to choose and arrange what shows here. After a session, Help Shape Limicon asks for your thoughts on it at the top.",
    at: ["dashboard"],
  },
  {
    id: "updates",
    title: "Updates",
    text: "News and announcements from the Organizing Team. You can like and comment on them.",
    at: ["updates", "menu"],
  },
  {
    id: "schedule",
    title: "Schedule",
    text: "See every session, in your time zone, and RSVP with one click. My Schedule shows the ones you've chosen. You can change your time zone in Settings.",
    at: ["schedule", "menu"],
  },
  {
    id: "host",
    title: "Host a session",
    text: "Anyone with a ticket can host. You can save a session as a draft until you're ready to publish it to the calendar.",
    at: ["host", "menu"],
  },
  {
    id: "community",
    title: "Community Discussions",
    text: "Share posts, comment, and mention other members, and find people who share your interests.",
    at: ["community", "menu"],
  },
  {
    id: "notifications",
    title: "Notifications",
    text: "The bell at the top of every page tells you when someone comments on your post, replies to you or mentions you.",
    at: ["bell"],
  },
  {
    id: "chats",
    title: "Chats",
    text: "Use the chat icon beside the bell to message another member privately or start a group chat. You can turn private messages off in Settings.",
    at: ["chats"],
  },
  {
    id: "profile",
    title: "Your profile and settings",
    text: "Choose your picture to view or edit your profile, open Settings, change your experience, take this tour again or sign out.",
    at: ["profile"],
  },
  {
    id: "experience",
    title: "Change my experience",
    text: "It's in your profile menu too. Switch between Simple, Dreamy and Immersive any time. Everything is in each one; only the look changes.",
    at: ["profile"],
  },
  {
    id: "incident",
    title: "If something goes wrong",
    text: "Use the Incident Report to tell the Organizing Team if someone was hurt or felt unsafe, or if something went against our Code of Conduct. It's in your profile menu, under your picture.",
    at: ["profile"],
  },
  {
    id: "end",
    title: "That's the tour!",
    text: "Next, see who's here: everyone at Limicon.",
  },
];
