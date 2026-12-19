/** The Organizing Team's discussions (docs/feature-admin-console.md → Discussions): the rules apart from the database. */
import type { Mention } from "./mentions";
import { TASK_TITLE_MAX } from "./tasks";

export const DISCUSSION_MAX = 10_000;
export const DISCUSSION_PAGE = 30;

/** A discussion's picture. It has its own folder in storage, which only the team is served from. */
export const DISCUSSION_IMAGE_KEY = /^discuss\/[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$/;

/** The address a discussion's picture shows from. */
export function discussionImageUrl(key: string) {
  return `/admin/discussions/pictures/${key.slice("discuss/".length)}`;
}

/** Whether something is new to a viewer who has seen everything up to `since`. Their own never is. */
export function isNewTo(item: { authorId: string | null; createdAt: Date | string }, viewerId: string, since: Date | string): boolean {
  return item.authorId !== viewerId && new Date(item.createdAt) > new Date(since);
}

/** A reaction's fields for a post or a comment, and where to send it and list who gave it. */
export const discussionReaction = (target: "post" | "comment", id: string) => ({
  action: "/admin/discussions",
  fields: { target, id },
  who: `/admin/discussions/reactions?target=${target}&id=${id}`,
});

/**
 * A task's name suggested from a post or comment: its words on one line, without the tag a reply
 * starts with, and cut at a word when it's longer than a name can be.
 */
export function suggestTask(body: string, mentions: readonly Mention[]): string {
  let words = body.replace(/\s+/g, " ").trim();
  const tag = mentions.map((m) => `@${m.name}`).sort((a, b) => b.length - a.length).find((t) => words.startsWith(t));
  if (tag) words = words.slice(tag.length).replace(/^[\s,:;.–—-]+/, "");
  const letters = [...words];
  if (letters.length <= TASK_TITLE_MAX) return words;
  const cut = letters.slice(0, TASK_TITLE_MAX - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > TASK_TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
