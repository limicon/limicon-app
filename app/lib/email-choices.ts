/**
 * What members can choose to hear about, by email and on their phone, on the Settings page. The keys
 * match the database's checks on `profiles.email_notify` and `phone_notify`. By email, new posts on
 * Announcements are on by default; on a phone they turned notifications on for, everything is.
 */
export const EMAIL_CHOICES = [
  { key: "update_post", label: "A new post in Announcements", help: "When the Organizing Team posts news. Not comments on it." },
  { key: "mention", label: "Someone mentions me", help: "In a post, comment or reply, in Community Discussions or in Announcements." },
  { key: "reply", label: "Someone replies to my comment", help: "In Community Discussions or in Announcements." },
  { key: "comment", label: "Someone comments on my post", help: "In Community Discussions or in Announcements. Not replies to other people's comments." },
  { key: "everyone", label: "An admin tags @everyone", help: "" },
] as const;

export type EmailChoice = (typeof EMAIL_CHOICES)[number]["key"];

/** The choices in a submitted form, in the list's order, ignoring anything else. */
export function readEmailChoices(values: unknown[]): EmailChoice[] {
  const picked = new Set(values.map(String));
  return EMAIL_CHOICES.map((c) => c.key).filter((key) => picked.has(key));
}
