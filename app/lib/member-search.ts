/**
 * The Filter on All members without AI: every word of the search must appear as a whole word
 * somewhere on the member's profile, with no synonyms or close meanings (docs/feature-profiles.md
 * → Finding members).
 */

/** The most words an exact search uses; the rest are ignored. */
export const EXACT_WORDS_MAX = 12;

const REGEX_SPECIAL = /[\\^$.|?*+()[\]{}]/g;

/** The search's words, lower-cased, without the punctuation around them, each once. */
export function searchWords(query: string): string[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, ""))
    .filter(Boolean);
  return [...new Set(words)].slice(0, EXACT_WORDS_MAX);
}

/**
 * One Postgres regular expression per word, matching it only as a whole word: "farm" finds
 * "farm" and "Farm," but not "farming". Used case-insensitively (`~*`).
 */
export function wholeWordPatterns(query: string): string[] {
  return searchWords(query).map((word) => `(^|[^[:alnum:]_])${word.replace(REGEX_SPECIAL, (c) => `\\${c}`)}($|[^[:alnum:]_])`);
}
