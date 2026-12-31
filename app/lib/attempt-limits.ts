/** How often anyone may ask for a sign-in email, try its code or send a public form (attempt-limits.server.ts counts). */

export type LimitedAttempt = "sign-in-email" | "sign-in-code" | "contact" | "mailing-list";

/**
 * Per hour: for one email address, whoever asks, and for one network, whichever addresses it asks
 * about. Supabase sends 200 sign-in emails an hour for everyone together, so no one network may use
 * up much of that. A right code clears the address's wrong ones. A site can't tell one device from
 * another, so the public forms go by network.
 */
export const ATTEMPT_LIMITS: Record<LimitedAttempt, { address: number; network: number }> = {
  "sign-in-email": { address: 6, network: 20 },
  "sign-in-code": { address: 10, network: 30 },
  contact: { address: 3, network: 3 },
  "mailing-list": { address: 3, network: 3 },
};

/**
 * The network a request comes from, by the visitor's address as Cloudflare gives it. Home and phone
 * connections have a whole IPv6 /64 to pick addresses from, so those count as one. Null for a
 * developer's own computer, or when there's no address.
 */
export function networkOf(ip: string | null): string | null {
  const address = ip?.trim().toLowerCase();
  if (!address || address === "::1" || /^(::ffff:)?127\./.test(address)) return null;
  if (!address.includes(":") || address.includes(".")) return address.replace(/^::ffff:/, "");
  const [before = "", after] = address.split("::");
  const head = before ? before.split(":") : [];
  const tail = after ? after.split(":") : [];
  const groups = after === undefined ? head : [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
