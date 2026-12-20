/** The rules for the inbox's groups (docs/feature-admin-console.md → Groups), apart from the database. */

/** The shortest and longest name, as the database checks them. */
export const GROUP_NAME = { min: 3, max: 80 } as const;

/**
 * The most people a group can hold. An email to a group goes out on the transactional stream,
 * which Postmark keeps for one-to-one mail; bigger lists are campaigns.
 */
export const GROUP_MAX = 100;

/** A group's name from its form, or what's wrong with it. */
export function checkGroupName(value: unknown): { ok: true; name: string } | { ok: false; name: string; error: string } {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  const length = [...name].length;
  if (!name) return { ok: false, name, error: "Give the group a name." };
  if (name.includes("@")) return { ok: false, name, error: "Leave @ out of the name, so it isn't taken for an email address." };
  if (length < GROUP_NAME.min) return { ok: false, name, error: `Use at least ${GROUP_NAME.min} characters.` };
  if (length > GROUP_NAME.max) return { ok: false, name, error: `Keep the name to ${GROUP_NAME.max} characters.` };
  return { ok: true, name };
}

export const peopleCount = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
