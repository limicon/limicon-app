/**
 * Stitchfest (docs/feature-stitchfest.md): members apply to present their work, a "stitch", and
 * the ones admins approve are listed on the members' Stitchfest page with the event's details.
 * Checks for the application and the event's details. The form's wording is in form-wording.ts
 * and the queries in stitchfest.server.ts. Shared by server and page code.
 */
import { isRealDate, TIME } from "~/lib/admin-forms";
import { ADVENTURE_SLUG, customFormPath } from "~/lib/custom-forms";
import { IMAGE_KEY } from "~/lib/media";
import { webAddress } from "~/lib/profile-links";
import { isValidTimeZone, zonedToInstant } from "~/lib/zoned-time";

export const STITCHFEST_PATH = "/members/stitchfest";
export const STITCHFEST_APPLY_PATH = `${STITCHFEST_PATH}/apply`;
/** The current event's Stitchfest tab under Limicon Events. */
export const STITCHFEST_EVENT_PATH = "/admin/limicon/stitchfest";
export const STITCHFEST_APPLICATIONS_PATH = "/admin/forms/stitchfest/applications";

/** The Members menu's forms with Stitchfest right under Choose Your Own Adventure, or last while admins hide that form. */
export function withStitchfest<T extends { to: string }>(forms: T[], stitchfest: T): T[] {
  const adventure = forms.findIndex((form) => form.to === customFormPath(ADVENTURE_SLUG));
  const at = adventure < 0 ? forms.length : adventure + 1;
  return [...forms.slice(0, at), stitchfest, ...forms.slice(at)];
}

export const STITCH_TITLE_MAX = 80;
/** About five sentences of 20 words. The form asks for three, so this leaves some room. */
export const STITCH_DESCRIPTION_WORDS = 100;
const STITCH_DESCRIPTION_MAX = 2000;
export const LOOKING_FOR_OTHER_MAX = 200;
export const PROJECT_LINK_MAX = 300;

export const LOOKING_FOR_OPTIONS = [
  { key: "collaborators", label: "Collaborators" },
  { key: "funding", label: "Funding" },
  { key: "advisors", label: "Advisors" },
  { key: "other", label: "Other:" },
] as const;
export type LookingFor = (typeof LOOKING_FOR_OPTIONS)[number]["key"];

export type ApplicationStatus = "pending" | "approved" | "declined";

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return value === "pending" || value === "approved" || value === "declined";
}

export function countWords(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

/** What someone is looking for, in words: "Collaborators, Funding, a venue". `options` has the choices as admins worded them. */
export function lookingForText(lookingFor: readonly string[], other: string | null, options: readonly { key: string; label: string }[] = LOOKING_FOR_OPTIONS) {
  return options.filter((option) => lookingFor.includes(option.key))
    .map((option) => (option.key === "other" ? (other ?? "Other") : option.label))
    .join(", ");
}

type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };

const text = (form: FormLike, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
};

/** The application as typed. */
export type ApplicationInput = { title: string; photo: string; description: string; lookingFor: LookingFor[]; lookingForOther: string; link: string };

export type Application = {
  title: string;
  imageKey: string | null;
  description: string;
  lookingFor: LookingFor[];
  lookingForOther: string | null;
  projectLink: string | null;
};

/** Reads and checks an application. `hidden` holds the keys of the optional questions admins hid. */
export function checkApplication(
  form: FormLike,
  hidden: readonly string[] = [],
): { input: ApplicationInput; errors: Record<string, string>; value: Application } {
  const chosen = new Set(form.getAll("lookingFor"));
  const input: ApplicationInput = {
    title: text(form, "title"),
    photo: hidden.includes("photo") ? "" : text(form, "photo"),
    description: text(form, "description"),
    lookingFor: LOOKING_FOR_OPTIONS.map((option) => option.key).filter((key) => chosen.has(key)),
    lookingForOther: text(form, "lookingForOther"),
    link: hidden.includes("link") ? "" : text(form, "link"),
  };
  const errors: Record<string, string> = {};
  const words = countWords(input.description);
  const link = input.link ? webAddress(input.link) : null;
  if (!input.title) errors.title = "Give your stitch a title.";
  else if ([...input.title].length > STITCH_TITLE_MAX) errors.title = `Keep the title to ${STITCH_TITLE_MAX} characters.`;
  if (input.photo && !IMAGE_KEY.test(input.photo)) errors.photo = "Upload the photo again.";
  if (!input.description) errors.description = "Describe your stitch.";
  else if (words > STITCH_DESCRIPTION_WORDS) errors.description = `Keep the description to ${STITCH_DESCRIPTION_WORDS} words. It has ${words}.`;
  else if ([...input.description].length > STITCH_DESCRIPTION_MAX) errors.description = `Keep the description to ${STITCH_DESCRIPTION_MAX.toLocaleString("en-US")} characters.`;
  const other = input.lookingFor.includes("other");
  if (input.lookingFor.length === 0) errors.lookingFor = "Check at least one.";
  else if (other && !input.lookingForOther) errors.lookingForOther = "Say what else you're looking for.";
  else if (other && [...input.lookingForOther].length > LOOKING_FOR_OTHER_MAX) errors.lookingForOther = `Keep this to ${LOOKING_FOR_OTHER_MAX} characters.`;
  if (input.link && !link) errors.link = "Enter a web address, such as https://example.org.";
  return {
    input,
    errors,
    value: {
      title: input.title,
      imageKey: input.photo || null,
      description: input.description,
      lookingFor: input.lookingFor,
      lookingForOther: other ? input.lookingForOther : null,
      projectLink: link,
    },
  };
}

/** The event's details as typed. */
export type StitchfestInput = { date: string; startTime: string; endTime: string; timeZone: string };
export type StitchfestTimes = { startsAt: Date | null; endsAt: Date | null; timeZone: string | null };

/** Reads and checks when Stitchfest is. A wholly blank date and times means it isn't set yet; the end is optional. */
export function checkStitchfestTimes(
  form: FormLike,
): { ok: true; value: StitchfestTimes } | { ok: false; input: StitchfestInput; errors: Partial<Record<keyof StitchfestInput, string>> } {
  const input: StitchfestInput = { date: text(form, "date"), startTime: text(form, "startTime"), endTime: text(form, "endTime"), timeZone: text(form, "timeZone") };
  if (!input.date && !input.startTime && !input.endTime) return { ok: true, value: { startsAt: null, endsAt: null, timeZone: null } };
  const errors: Partial<Record<keyof StitchfestInput, string>> = {};
  if (!isRealDate(input.date)) errors.date = "Enter a date.";
  if (!TIME.test(input.startTime)) errors.startTime = "Enter a start time.";
  if (input.endTime && !TIME.test(input.endTime)) errors.endTime = "Enter an end time, or leave it blank.";
  if (!input.timeZone || !isValidTimeZone(input.timeZone)) errors.timeZone = "Choose a time zone.";
  if (Object.keys(errors).length) return { ok: false, input, errors };

  const startsAt = zonedToInstant(input.date, input.startTime, input.timeZone);
  const endsAt = input.endTime ? zonedToInstant(input.date, input.endTime, input.timeZone) : null;
  const skipped = "That time doesn't exist in this zone: the clocks skip it. Choose another.";
  if (startsAt === "nonexistent") return { ok: false, input, errors: { startTime: skipped } };
  if (endsAt === "nonexistent") return { ok: false, input, errors: { endTime: skipped } };
  if (endsAt && endsAt <= startsAt) return { ok: false, input, errors: { endTime: "The end must be after the start." } };
  return { ok: true, value: { startsAt, endsAt, timeZone: input.timeZone } };
}
