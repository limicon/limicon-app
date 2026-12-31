/**
 * Co-Creation Meeting Input: suggestions from members who can't make a co-creation meeting, for the
 * Organizing Team to read at one. Shared by server and page code.
 */
export const CO_CREATION_MAX = 5000;

/** The member's suggestion from the form, or why it can't be sent. */
export function checkSuggestion(form: FormData): { ok: true; body: string } | { ok: false; problem: string } {
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) return { ok: false, problem: "Write your suggestions first." };
  if (body.length > CO_CREATION_MAX) return { ok: false, problem: `Keep it to ${CO_CREATION_MAX.toLocaleString("en-US")} characters.` };
  return { ok: true, body };
}

/**
 * Co-creation meetings are ordinary sessions, so their title is what tells them apart: "Co-Creation
 * Meeting", "Cocreation call". A Postgres pattern, matched whatever the case.
 */
export const CO_CREATION_TITLE = "\\mco[- ]?creation\\M";
