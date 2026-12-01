/** Limits for chats, shared by their server code and pages. */
export const CHAT_MESSAGE_MAX = 5000;
export const CHAT_PAGE = 50;

/** The other person's id when `url` is the page that opens, and so reads, the latest of a chat. */
export function openChatWith(url: string | URL): string | null {
  const { pathname, searchParams } = new URL(url);
  const id = /^\/members\/chats\/([0-9a-f-]{36})(?:\.data)?\/?$/.exec(pathname)?.[1];
  return id && !searchParams.has("before") ? id : null;
}
