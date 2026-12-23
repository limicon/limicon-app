import { ADMIN_TOPIC } from "./inbox";

/**
 * Each inbox subject's row color on the Tasks list: a pastel, or a faint tint of the same hue on
 * dark backgrounds, so the text stays easy to read. The subject's name shows in the row too, so
 * the coding doesn't rely on color alone. Whole class names, because Tailwind finds them by text.
 */
export const SUBJECT_COLORS: Record<string, string> = {
  general: "bg-sky-100 dark:bg-sky-400/20",
  tech: "bg-violet-100 dark:bg-violet-400/20",
  tickets: "bg-amber-100 dark:bg-amber-400/20",
  hosting: "bg-emerald-100 dark:bg-emerald-400/20",
  accessibility: "bg-cyan-200/45 dark:bg-cyan-300/30",
  involved: "bg-orange-200/45 dark:bg-orange-400/25",
  feedback: "bg-pink-100 dark:bg-pink-400/20",
  press: "bg-lime-200/45 dark:bg-lime-400/20",
  concern: "bg-red-200/45 dark:bg-red-400/25",
  other: "bg-stone-200/70 dark:bg-stone-300/20",
  [ADMIN_TOPIC]: "bg-indigo-200/70 dark:bg-indigo-400/30",
};

const NO_SUBJECT = "bg-white dark:bg-white/5";

/** A task's row color: its subject's, or plain for a task without one. */
export function subjectColor(topic: string | null): string {
  if (topic === null) return NO_SUBJECT;
  return SUBJECT_COLORS[topic] ?? SUBJECT_COLORS.other!;
}
