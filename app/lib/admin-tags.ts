/**
 * Suggestions for a Tag admins question (app/lib/form-builder.ts): the admins whose first or last
 * name, or any word of it, starts with what the member typed. Shared by the page and its tests.
 */
import type { Taggable } from "~/lib/form-builder";

/** Text without accents or capitals, for matching what someone types. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The most suggestions shown at once; typing more narrows them. */
export const MAX_SUGGESTIONS = 8;

/** The admins matching `typed`, leaving out those already chosen. Nothing typed matches everyone. */
export function matchAdmins(admins: readonly Taggable[], typed: string, chosen: readonly string[] = []): Taggable[] {
  const query = fold(typed.trim().replace(/^@/, ""));
  const left = admins.filter((admin) => !chosen.includes(admin.id));
  if (!query) return left;
  return left.filter((admin) => {
    const name = fold(admin.name);
    return name.startsWith(query) || name.split(/[\s-]+/).some((word) => word.startsWith(query));
  });
}
