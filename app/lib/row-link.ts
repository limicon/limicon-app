/** What a click on a table row should do: go to the row's page, open it in a new tab, or nothing. */
export type RowClick = "open" | "new-tab" | null;

/** The parts of a row that answer their own clicks. */
const CONTROLS = "a, button, input, select, textarea, label, summary, dialog";

/**
 * Reads a click on a row whose title links to its page. The row handles the click itself, since
 * a link stretched over a <tr> needs the row to be its positioning box, and Safari on iPhones
 * doesn't always make it one: the link then covers the whole page and takes every tap.
 */
export function rowClick({ target, row, newTab, selecting }: {
  target: { closest(selector: string): unknown };
  /** Whether the target is inside the row's own markup, not a pop-up React bubbles through it. */
  row: boolean;
  newTab: boolean;
  /** Whether the member is selecting text rather than clicking. */
  selecting: boolean;
}): RowClick {
  if (!row || selecting || target.closest(CONTROLS)) return null;
  return newTab ? "new-tab" : "open";
}
