/** The FAQ's headlines, and putting its questions in order under them. */
import { moveItem } from "~/lib/reorder";

/** In the order the page shows them. The database checks the ids (`faq_entries.category`). */
export const FAQ_CATEGORIES = [
  { id: "about", label: "About Limicon" },
  { id: "tickets", label: "Tickets & Proceeds" },
  { id: "data", label: "Data & Privacy" },
  { id: "sessions", label: "Sessions" },
  { id: "involved", label: "Get Involved" },
  { id: "accessibility", label: "Accessibility" },
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number]["id"];

export function isFaqCategory(value: unknown): value is FaqCategory {
  return FAQ_CATEGORIES.some((category) => category.id === value);
}

/** Every headline with its questions, in the order they came. */
export function groupFaq<T extends { category: FaqCategory }>(entries: readonly T[]) {
  return FAQ_CATEGORIES.map((category) => ({ ...category, entries: entries.filter((entry) => entry.category === category.id) }));
}

/** A line of the list people rearrange: a headline, or a question under the headline above it. */
export type FaqLine<T> = { category: FaqCategory; label: string; entry: null } | { entry: T };

export function faqLines<T extends { category: FaqCategory }>(entries: readonly T[]): FaqLine<T>[] {
  return groupFaq(entries).flatMap(({ id, label, entries: under }) => [{ category: id, label, entry: null }, ...under.map((entry) => ({ entry }))]);
}

/** Moves a question to another line. Passing a headline puts it under that one; nothing goes above the first. */
export function moveFaqLine<T>(lines: readonly FaqLine<T>[], from: number, to: number): FaqLine<T>[] {
  return moveItem(lines, from, Math.max(1, to));
}

/** The headline the question at `index` is under, and its place there, counting from 1. */
export function faqPlace<T>(lines: readonly FaqLine<T>[], index: number): { category: FaqCategory; label: string; place: number } {
  for (let i = index; i >= 0; i--) {
    const line = lines[i]!;
    if ("label" in line) return { category: line.category, label: line.label, place: index - i };
  }
  return { category: FAQ_CATEGORIES[0].id, label: FAQ_CATEGORIES[0].label, place: index + 1 };
}

export type FaqPlacement = { id: number; category: FaqCategory };

/** Reads the posted order, one `<category>:<question id>` for each question; null when it isn't one. */
export function readFaqOrder(values: readonly unknown[]): FaqPlacement[] | null {
  const order: FaqPlacement[] = [];
  for (const value of values) {
    const [, category, id] = (typeof value === "string" && /^([a-z]+):([1-9]\d{0,14})$/.exec(value)) || [];
    if (!isFaqCategory(category)) return null;
    order.push({ id: Number(id), category });
  }
  return order.length > 0 && new Set(order.map((p) => p.id)).size === order.length ? order : null;
}
