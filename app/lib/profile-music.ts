/**
 * The song on a member's profile. Songs are kept under `music/` in the media bucket and served only
 * to members, never at the public /media/ address. Shared by the music route, the editor and the
 * profile page.
 */

/** About 10 minutes of a typical MP3. */
export const MUSIC_MAX_BYTES = 10 * 1024 * 1024;

/** Types every current browser plays, Safari included. */
export const MUSIC_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
};

export const MUSIC_ACCEPT = ".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav";

/** A stored song's key, such as `music/3f2a….mp3`. Matches the database's own check. */
export const MUSIC_KEY = /^music\/[0-9a-f-]{36}\.(mp3|m4a|wav)$/;

/** The address a song plays from. */
export function musicUrl(key: string) {
  return `/members/music/${key.slice("music/".length)}`;
}

export type ByteRange = { offset: number; length: number };

/**
 * The part of a file a Range header asks for: "unsatisfiable" when it starts past the end, or null
 * to send the whole file, for no header or one we don't handle, such as several ranges at once.
 * Safari plays audio only from servers that answer ranges.
 */
export function parseRange(header: string | null, size: number): ByteRange | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size);
    return length > 0 ? { offset: size - length, length } : "unsatisfiable";
  }
  const offset = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (offset >= size) return "unsatisfiable";
  return end < offset ? null : { offset, length: end - offset + 1 };
}
