import { SESSION_TYPES } from "~/lib/session-form";

/**
 * Each session type's color on the schedule (CAL-11). Colors mark a session with a stripe and a
 * dot, never as text color, and the type's name always appears beside them, so the coding doesn't
 * rely on color alone. Mid-tones, so they stand out on both light and dark backgrounds.
 */
export const TYPE_COLORS: Record<(typeof SESSION_TYPES)[number]["value"], string> = {
  presentation: "#2F7FA8",
  dialog: "#8E5BB5",
  collaborating: "#5E8B3A",
  meta: "#7A6E64",
  practice: "#D2742C",
  connecting: "#C2477A",
  fun: "#D4A21E",
  in_person: "#2A9D8F",
};

const NO_TYPE = "#9AA5A8";

export function typeColor(type: string | null | undefined): string {
  return (type && TYPE_COLORS[type as keyof typeof TYPE_COLORS]) || NO_TYPE;
}

/** The Organizing Team's events on My Schedule, the blue of the console. */
export const MEETING_COLOR = "#3B82A6";

/** A session's color: its first type's, since a session can have several. An Organizing Team event has its own. */
export function sessionColor(session: { sessionTypes: readonly string[]; meeting?: object }): string {
  if (session.meeting) return MEETING_COLOR;
  return typeColor(session.sessionTypes[0]);
}

export const typeLabel = (value: string) => SESSION_TYPES.find((type) => type.value === value)?.label ?? value;
