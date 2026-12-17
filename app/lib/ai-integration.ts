/**
 * How much AI each member wants in their Limicon experience, chosen on a slider in Settings
 * (docs/feature-profiles.md → AI integration). Left to right: none at all, help that never sends
 * their own information to an AI service, or everything. Every AI feature asks this module
 * whether it may run for a member.
 */
export const AI_LEVELS = ["none", "private", "full"] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

/** What a member has before they choose: the slider starts all the way to the right. */
export const DEFAULT_AI_LEVEL: AiLevel = "full";

export const AI_LEVEL_LABELS: Record<AiLevel, { name: string; note: string }> = {
  none: { name: "No integration", note: "Nothing of yours, and nothing you do, is sent to an AI service." },
  private: {
    name: "Privacy protected",
    note: "AI can help you, but your profile and other personal information are never sent to an AI service.",
  },
  full: { name: "Full integration", note: "Every AI feature, including the ones that read your profile." },
};

export type AiFeature = {
  key: "search" | "found" | "matches" | "why";
  text: string;
  /** The lowest level that includes it. */
  from: AiLevel;
};

/** One line each on the slider, in order from what most levels keep to what only full integration has. */
export const AI_FEATURES: readonly AiFeature[] = [
  { key: "search", text: "Search All members by meaning, not just exact words (only what you type is sent to AI)", from: "private" },
  { key: "found", text: "Members who search by meaning can find you, because AI reads your profile", from: "full" },
  { key: "matches", text: "View my matches: the members most like you, and the least like you", from: "full" },
  { key: "why", text: "A sentence on why each match fits, and matches sorted by how far away members are", from: "full" },
];

export const isAiLevel = (value: unknown): value is AiLevel => AI_LEVELS.includes(value as AiLevel);

/** Whether a member at this level gets this feature. */
export const includes = (level: AiLevel, feature: AiFeature) => AI_LEVELS.indexOf(level) >= AI_LEVELS.indexOf(feature.from);

/** Whether AI may read the member's profile: to match them, and to find them in others' searches. */
export const readsProfile = (level: AiLevel) => level === "full";

/** Whether the member's own searches on All members use AI. */
export const searchesWithAi = (level: AiLevel) => level !== "none";
