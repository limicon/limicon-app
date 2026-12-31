/**
 * The Members area's Announcements page: posts by the Organizing Team, which members like and comment
 * on. docs/feature-updates.md covers who may do what.
 */
import { readRichText, type RichDoc } from "~/lib/rich-text";

export const POST_TITLE_MAX = 200;
export const COMMENT_MAX = 2000;

/** The longest name a template can have. Matches the database's own check. */
export const TEMPLATE_NAME_MAX = 80;

/** A template a new post can start from. Its title can be empty, to fill in for each post. */
export type UpdateTemplate = {
  id: string;
  name: string;
  title: string;
  body: RichDoc;
  /** The viewer can update it: they made it, or they're an admin. */
  canUpdate: boolean;
};

type FormLike = { get(name: string): unknown };

/** A post's title and body from its form. */
export function checkPostForm(form: FormLike):
  | { ok: true; title: string; body: RichDoc }
  | { ok: false; input: { title: string }; errors: { title?: string; body?: string } } {
  const title = typeof form.get("title") === "string" ? (form.get("title") as string).trim() : "";
  const body = readRichText(form.get("body"));
  const errors: { title?: string; body?: string } = {};
  if (!title) errors.title = "Give the post a title.";
  else if ([...title].length > POST_TITLE_MAX) errors.title = `Keep the title to ${POST_TITLE_MAX} characters.`;
  if (!body) errors.body = "Write something in the post.";
  if (errors.title || errors.body) return { ok: false, input: { title }, errors };
  return { ok: true, title, body: body! };
}

/** A template's title and body from the post being written, or what's wrong with them. */
export function checkTemplate(form: FormLike): { ok: true; title: string; body: RichDoc } | { ok: false; problem: string } {
  const title = typeof form.get("title") === "string" ? (form.get("title") as string).trim() : "";
  const body = readRichText(form.get("body"));
  if ([...title].length > POST_TITLE_MAX) return { ok: false, problem: `Keep the post's title to ${POST_TITLE_MAX} characters.` };
  if (!body) return { ok: false, problem: "Write something in the post first." };
  return { ok: true, title, body };
}

/** A template's name from its form, or what's wrong with it. */
export function checkTemplateName(value: unknown): { ok: true; name: string } | { ok: false; problem: string } {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) return { ok: false, problem: "Give the template a title." };
  if ([...name].length > TEMPLATE_NAME_MAX) return { ok: false, problem: `Keep the template's title to ${TEMPLATE_NAME_MAX} characters.` };
  return { ok: true, name };
}

/** A comment's text, trimmed, or what's wrong with it. With a picture, it needs no words. */
export function checkComment(value: unknown, hasPicture = false): { ok: true; body: string } | { ok: false; problem: string } {
  const body = typeof value === "string" ? value.trim() : "";
  if (!body && !hasPicture) return { ok: false, problem: "Write a comment or add a picture first." };
  if ([...body].length > COMMENT_MAX) return { ok: false, problem: `Keep comments to ${COMMENT_MAX} characters.` };
  return { ok: true, body };
}
