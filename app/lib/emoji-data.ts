/**
 * Every emoji, by group, with words to search for it by. It's large, so only the emoji picker
 * loads it, the first time someone opens it.
 */
import keywords from "emojilib";
import groups from "unicode-emoji-json/data-by-group.json";

import { QUICK_REACTIONS } from "~/lib/reactions";

export type EmojiEntry = { emoji: string; name: string; tones: boolean; search: string };
export type EmojiGroup = { name: string; icon: string; emojis: EmojiEntry[] };

const words = keywords as Record<string, string[] | undefined>;
const quick = new Map<string, string>(QUICK_REACTIONS.map((r) => [r.emoji, r.label]));

export const EMOJI_GROUPS: EmojiGroup[] = groups.map((group) => ({
  name: group.name,
  icon: group.emojis[0]!.emoji,
  emojis: group.emojis.map((e) => ({
    emoji: e.emoji,
    name: e.name,
    tones: e.skin_tone_support,
    search: [e.name, quick.get(e.emoji) ?? "", ...(words[e.emoji] ?? [])].join(" ").replaceAll("_", " ").toLowerCase(),
  })),
}));

/** Emojis with every word typed somewhere in their name or keywords. */
export function searchEmojis(query: string): EmojiEntry[] {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!typed.length) return [];
  return EMOJI_GROUPS.flatMap((g) => g.emojis).filter((e) => typed.every((word) => e.search.includes(word)));
}
