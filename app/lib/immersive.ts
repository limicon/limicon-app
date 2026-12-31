/**
 * Immersive, the third experience: Members home is a cliff of glowing doorways, one for each
 * main page, and every page sits in a place of its own, a full-screen photo with the page's
 * glass on its right so the place stays in view on the left.
 */

/** The places, each a photo in public/images/members/place-<name>.jpg. */
export const PLACES = ["updates", "people", "host", "community", "schedule", "forms", "chats", "profile", "settings", "incident"] as const;
export type Place = (typeof PLACES)[number];

/** Where each page's photo is centered across, in percent, where the middle would hide the scene. */
const PLACE_FOCUS: Partial<Record<Place, number>> = { community: 0, host: 35, chats: 35 };

const PLACE_BY_SECTION: Record<string, Place> = {
  updates: "updates",
  people: "people",
  host: "host",
  community: "community",
  schedule: "schedule",
  content: "schedule",
  chats: "chats",
  profile: "profile",
  music: "profile",
  settings: "settings",
  accessibility: "settings",
  feedback: "forms",
  forms: "forms",
  incident: "incident",
  stitchfest: "community",
};

/** The place a Members page sits in, or null for Members home, which is the doorways. */
export function placeFor(pathname: string): { place: Place; src: string; focus: number } | null {
  const [, , section, page] = pathname.replace(/\/+$/, "").split("/");
  if (!section) return null;
  // A person's own page is their profile; the Members tabs beside it are the people.
  const profile = section === "people" && page && page !== "matches" && page !== "map";
  const place = profile ? "profile" : (PLACE_BY_SECTION[section] ?? "settings");
  return { place, src: `/images/members/place-${place}.jpg`, focus: PLACE_FOCUS[place] ?? 30 };
}

export const DOOR_PHOTO = { src: "/images/members/immersive-doors.jpg", width: 1536, height: 1024 };

export type DoorKey = "updates" | "content" | "host" | "community" | "schedule" | "forms";

/** Each doorway is an archway in the photo: its centre and size in photo pixels, and its light. */
export const DOORS: readonly { key: DoorKey; label: string; x: number; y: number; w: number; h: number; tone: "warm" | "cool" }[] = [
  { key: "updates", label: "Announcements", x: 253, y: 202, w: 132, h: 190, tone: "warm" },
  { key: "content", label: "Content", x: 525, y: 228, w: 108, h: 180, tone: "cool" },
  { key: "host", label: "Host a session", x: 743, y: 274, w: 100, h: 172, tone: "warm" },
  { key: "community", label: "Community Discussions", x: 243, y: 455, w: 128, h: 186, tone: "cool" },
  { key: "schedule", label: "Schedule", x: 538, y: 476, w: 108, h: 180, tone: "warm" },
  { key: "forms", label: "Session forms", x: 777, y: 505, w: 96, h: 165, tone: "cool" },
];

/**
 * Narrow or portrait windows stack the activity panel under the doorways (members-sky.css says
 * the same with `(max-width: 819px), (orientation: portrait)`): a tall photo scaled to cover them
 * would leave no room beside the doorways.
 */
export const isStacked = (width: number, height: number) => width < 820 || width <= height;

/** The activity panel's left edge on wide windows: it is `min(760px, 40vw)` wide, 16px from the right (members-sky.css). */
const panelLeft = (width: number) => width - 16 - Math.min(760, width * 0.4);

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// The doorways' outer edges in the photo, so every one of them can be kept in view.
const DOORS_LEFT = Math.min(...DOORS.map((door) => door.x - (door.w * 1.15) / 2));
const DOORS_RIGHT = Math.max(...DOORS.map((door) => door.x + (door.w * 1.15) / 2));

/**
 * Where the doorway photo sits in a `width` by `height` window, and where each doorway's centre
 * and size land on it. On wide windows the photo covers the window and shifts left only as far
 * as it takes to keep every doorway clear of the activity panel on the right. Stacked, the
 * panel sits along the bottom, so the photo fills the width with every doorway in view, at the
 * top. Doorways never shrink below a 44-pixel tap target.
 */
export function doorLayout(width: number, height: number) {
  let scale: number;
  let x: number;
  const stacked = isStacked(width, height);
  if (stacked) {
    const margin = 8;
    scale = (width - 2 * margin) / (DOORS_RIGHT - DOORS_LEFT);
    x = margin - DOORS_LEFT * scale;
  } else {
    scale = Math.max(width / DOOR_PHOTO.width, height / DOOR_PHOTO.height) * 1.03;
    x = clamp(Math.min(0, panelLeft(width) - 24 - DOORS_RIGHT * scale), width - DOOR_PHOTO.width * scale, 0);
  }
  const y = stacked ? 0 : clamp(0, height - DOOR_PHOTO.height * scale, 0);
  return {
    photo: { left: x, top: y, width: DOOR_PHOTO.width * scale, height: DOOR_PHOTO.height * scale },
    doors: Object.fromEntries(
      DOORS.map((door) => [door.key, {
        left: x + door.x * scale,
        top: y + door.y * scale,
        width: Math.max(44, door.w * 1.15 * scale),
        height: Math.max(44, door.h * 1.08 * scale),
      }]),
    ) as Record<DoorKey, { left: number; top: number; width: number; height: number }>,
  };
}
