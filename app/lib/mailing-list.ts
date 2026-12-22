import { normalizeEmail } from "./validation";

export const CONTACT_NAME_MAX = 100;

export type ContactSource = "signup" | "admin" | "import";

export const SOURCE_LABELS: Record<ContactSource, string> = {
  signup: "Signed up",
  admin: "Added by an admin",
  import: "Imported",
};

/**
 * Whether a name could hold a web or email address. Anyone can join the list under any address, and
 * campaigns greet people by name, so a link here would arrive in a real email from Limicon. Initials
 * such as J.R. are fine.
 */
export function looksLikeAddress(name: string): boolean {
  return /[:/\\@<>]|[\p{L}\p{N}]\.[\p{L}\p{N}]{2,}/u.test(name);
}

/**
 * A mailing-list address and optional name, from the home page's box or the console's Add form.
 * The name keeps to one line.
 */
export function parseSignup(
  form: FormData,
): { ok: true; value: { email: string; name: string | null } } | { ok: false; errors: { email?: string; name?: string } } {
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const rawEmail = read("email");
  const email = normalizeEmail(rawEmail);
  const name = read("name").replace(/\s+/g, " ");
  const errors: { email?: string; name?: string } = {};
  if (!rawEmail) errors.email = "Enter your email address.";
  else if (!email) errors.email = "Enter an email address such as name@example.com.";
  if ([...name].length > CONTACT_NAME_MAX) errors.name = `Keep the name under ${CONTACT_NAME_MAX} characters.`;
  else if (looksLikeAddress(name)) errors.name = "Enter a name without web or email addresses.";
  if (errors.email || errors.name) return { ok: false, errors };
  return { ok: true, value: { email: email!, name: name || null } };
}
