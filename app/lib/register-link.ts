/** Where registering starts, in the cave under the dock. */
export const REGISTER_PATH = "/tickets";

/**
 * Whether a link starts registering from the top: this site's /tickets with no step or anchor.
 * Links into a later step (/tickets?step=…) go straight there.
 */
export function isRegisterLink(href: string, origin: string): boolean {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }
  return url.origin === origin && url.pathname.replace(/\/$/, "") === REGISTER_PATH && !url.search && !url.hash;
}
