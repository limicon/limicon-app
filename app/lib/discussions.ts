/** The admins' discussions (docs/feature-admin-console.md → Discussions): the rules apart from the database. */

export const DISCUSSION_MAX = 10_000;
export const DISCUSSION_PAGE = 30;

/** A discussion's picture. It has its own folder in storage, which only admins are served from. */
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
