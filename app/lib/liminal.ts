/**
 * Liminal Calendar, the year-round calendar beside Limicon (docs/feature-liminal-calendar.md).
 * Pure rules, shared by Limicon's pages and Liminal Calendar's.
 */

/** Liminal Calendar's own address, where Limicon's pages send people between Limicons. */
export const LIMINAL_HOME = "https://liminalcalendar.com";

/**
 * Whether Limicon is in session on `today` ("YYYY-MM-DD"): within the current edition's first
 * and last days. Without both dates, it isn't (LIM-19, LIM-20).
 */
export function limiconInSession(edition: { firstDay: string | null; lastDay: string | null } | null, today: string): boolean {
  if (!edition?.firstDay || !edition.lastDay) return false;
  return edition.firstDay <= today && today <= edition.lastDay;
}
