/**
 * Emoji reactions on Community and Announcements posts and comments, and on chat messages
 * (docs/feature-community.md → Reactions). Each member has one on each: one of these five, or any other emoji.
 */
export const QUICK_REACTIONS = [
  { emoji: "👍", label: "Like" },
  { emoji: "❤️", label: "Love" },
  { emoji: "😮", label: "Wow" },
  { emoji: "👏", label: "Clap" },
  { emoji: "✋", label: "High five" },
] as const;

/** What the Like button gives. Matches the database's default. */
export const LIKE = QUICK_REACTIONS[0].emoji;

/** A quick reaction's name, or null for any other emoji. */
export const reactionLabel = (emoji: string) => QUICK_REACTIONS.find((r) => r.emoji === emoji)?.label ?? null;

export type ReactionCount = { emoji: string; count: number };

/** A post's or comment's reactions, the most common first, and the viewer's own. */
export type Reactions = { counts: ReactionCount[]; mine: string | null };

/** What a reaction is to: a Community post or comment, or an Announcements one. Chat messages have their own code. */
export type ReactionTarget = "post" | "comment" | "update-post" | "update-comment";

export function isReactionTarget(value: unknown): value is ReactionTarget {
  return value === "post" || value === "comment" || value === "update-post" || value === "update-comment";
}

let single: RegExp | null | undefined;

/** Whether `value` is exactly one emoji. A browser too old to tell leaves it to the server. */
export function isEmoji(value: unknown): value is string {
  if (typeof value !== "string" || !value || [...value].length > 16) return false;
  if (single === undefined) {
    try {
      // Built here, not written as /…/v, which would stop an older browser loading this file.
      single = new RegExp("^\\p{RGI_Emoji}$", "v");
    } catch {
      single = null;
    }
  }
  return single ? single.test(value) : true;
}

/**
 * The reaction in a form and what it's to, or null when it isn't one emoji. A null `reaction` takes
 * theirs back.
 */
export function readReaction(form: FormData): { target: ReactionTarget; reaction: string | null } | null {
  const target = form.get("target");
  const reaction = form.get("emoji") || null;
  return isReactionTarget(target) && (reaction === null || isEmoji(reaction)) ? { target, reaction } : null;
}

/** Where `ReactionBar` sends reactions to a post or comment, and lists them. `action` is the page it's on. */
export const reactTo = (action: "/members/community" | "/members/updates", target: ReactionTarget, id: string) => ({
  action,
  fields: { target, id },
  who: `/members/community/reactions?target=${target}&id=${id}`,
});

/** The reactions once the viewer's becomes `next`, to show before the server answers. */
export function withMine({ counts, mine }: Reactions, next: string | null): Reactions {
  if (next === mine) return { counts, mine };
  const changed = counts.map((c) => ({ ...c, count: c.count - (c.emoji === mine ? 1 : 0) + (c.emoji === next ? 1 : 0) }));
  if (next && !changed.some((c) => c.emoji === next)) changed.push({ emoji: next, count: 1 });
  return { counts: changed.filter((c) => c.count > 0).sort((a, b) => b.count - a.count), mine: next };
}

/** How many people a reaction names before the rest are a number. */
const NAMED = 3;

/** Who gave `emoji`, or any reaction when it's null: the first few by name, and how many more there are. */
export function whoReacted(people: { name: string; emoji: string }[], emoji: string | null): { names: string; more: number } {
  const theirs = people.filter((person) => emoji === null || person.emoji === emoji);
  return { names: theirs.slice(0, NAMED).map((person) => person.name).join(", "), more: Math.max(0, theirs.length - NAMED) };
}

/** Skin tones for the emojis that take one, by the character that sets it. */
export const SKIN_TONES = [
  { tone: "", label: "Default" },
  { tone: "🏻", label: "Light" },
  { tone: "🏼", label: "Medium-light" },
  { tone: "🏽", label: "Medium" },
  { tone: "🏾", label: "Medium-dark" },
  { tone: "🏿", label: "Dark" },
] as const;

/** The emoji in a skin tone, with everyone in it the same tone, or unchanged when it can't be. */
export function withTone(emoji: string, tone: string): string {
  if (!tone) return emoji;
  const toned = emoji.replace(/(\p{Emoji_Modifier_Base})️?/gu, `$1${tone}`);
  return isEmoji(toned) ? toned : emoji;
}
