/**
 * How a member experiences the Members area, chosen on the slider after "Welcome to Limicon" and
 * from "Change my experience" in the profile menu. Every experience holds the same pages; only the
 * look changes. Simple is the dusk-to-dawn sky; Dreamy is the same layout over a photo that
 * follows the member's own day; Immersive walks through doorways.
 */
export const EXPERIENCES = ["simple", "dreamy", "immersive"] as const;
export type Experience = (typeof EXPERIENCES)[number];

export const EXPERIENCE_LABELS: Record<Experience, { name: string; note: string }> = {
  simple: { name: "Simple", note: "A clean background." },
  dreamy: { name: "Dreamy", note: "The same layout as Simple, with a changing Limicon background." },
  immersive: { name: "Immersive", note: "Enter doorways and explore the Limicon cave." },
};

export const isExperience = (value: unknown): value is Experience => EXPERIENCES.includes(value as Experience);

/** What a member sees before choosing. */
export const DEFAULT_EXPERIENCE: Experience = "simple";

/** Phones, where Immersive's doorways are too fiddly: the slider stops at Dreamy. */
export const PHONE_QUERY = "(max-width: 700px)";

/** The furthest slider position a screen offers: Dreamy on phones, Immersive elsewhere. */
export const topExperience = (phone: boolean) => (phone ? 1 : 2);

/**
 * The slider position a screen shows for a member's choice (null until they choose). A phone shows
 * a remembered Immersive as Dreamy, and the choice stays, so a computer still opens Immersive.
 */
export const shownExperience = (chosen: Experience | null, phone: boolean) =>
  Math.min(EXPERIENCES.indexOf(chosen ?? DEFAULT_EXPERIENCE), topExperience(phone));

/**
 * Whether the sun is up where the viewer is, for Dreamy's day and night photos. No location is
 * asked for, so the sun is estimated from the clock alone: the time zone's standard meridian, a
 * latitude of 40° (-35° where daylight saving falls in January) and the date. It lands within
 * about half an hour of the real sunrise and sunset. `offsets` are the zone's UTC offsets in
 * minutes, as Date.getTimezoneOffset gives them, on 1 January, 1 July and now.
 */
export function isDaylight(localHour: number, dayOfYear: number, offsets: { jan: number; jul: number; now: number }): boolean {
  const lat = ((offsets.jan < offsets.jul ? -35 : 40) * Math.PI) / 180;
  const dstHours = (Math.max(offsets.jan, offsets.jul) - offsets.now) / 60;
  const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + dayOfYear)) / 365);
  const cosH = -Math.tan(lat) * Math.tan(decl);
  const half = cosH >= 1 ? 0 : cosH <= -1 ? 12 : (Math.acos(cosH) * 180) / Math.PI / 15;
  const noon = 12 + dstHours;
  return localHour >= noon - half && localHour < noon + half;
}

/** isDaylight for a moment in the browser's own time zone. */
export function isDaylightAt(now: Date): boolean {
  const year = now.getFullYear();
  const dayOfYear = Math.floor((now.getTime() - new Date(year, 0, 0).getTime()) / 864e5);
  return isDaylight(now.getHours() + now.getMinutes() / 60, dayOfYear, {
    jan: new Date(year, 0, 1).getTimezoneOffset(),
    jul: new Date(year, 6, 1).getTimezoneOffset(),
    now: now.getTimezoneOffset(),
  });
}
