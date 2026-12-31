/**
 * Forms admins make from scratch with Add New Form on the console's Forms page
 * (docs/feature-admin-console.md → Forms). Each is a title, a paragraph under it, and questions
 * and sections from the Forms editor (app/lib/form-builder.ts → `CUSTOM`). Members fill them in
 * at /members/forms/<slug>; admins read the answers on the form's Responses page. The database
 * side is custom-forms.server.ts. Shared by server and page code.
 */
import { titleSlug } from "~/lib/site-documents";

export const CUSTOM_FORM_TITLE_MAX = 120;
export const CUSTOM_FORM_INTRO_MAX = 2000;

/** When a shown form appears, for the editor's Show setting. */
export const CUSTOM_FORM_WHEN_SHOWN =
  "It appears on every member's Home, and its shared link opens it. A new form starts hidden, so members don't see it while you're still writing it.";

/** The address of Choose Your Own Adventure, the form a migration made and admins edit (docs/feature-admin-console.md). */
export const ADVENTURE_SLUG = "choose-your-own-adventure";

/** The members' page for the form, which a shared link opens. */
export function customFormPath(slug: string) {
  return `/members/forms/${slug}`;
}

/** Where admins edit the form; with `part`, its preview or responses. */
export function customFormAdminPath(slug: string, part?: "preview" | "responses") {
  return `/admin/forms/custom/${slug}${part ? `/${part}` : ""}`;
}

/** The end of a new form's address, from its title: "Volunteer sign-up" → `volunteer-sign-up`. */
export function customFormSlug(title: string, attempt = 1) {
  return titleSlug(title, "form", attempt);
}

export type CustomFormDetails = { title: string; intro: string };
export type CustomFormDetailErrors = { title?: string; intro?: string };

/** Reads and checks a form's title and the text under it, as the Add New Form window and the editor post them. */
export function checkCustomFormDetails(
  form: { get(name: string): unknown },
): { ok: true; value: CustomFormDetails } | { ok: false; input: CustomFormDetails; errors: CustomFormDetailErrors } {
  const read = (name: string) => {
    const raw = form.get(name);
    return typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
  };
  const input = { title: read("title"), intro: read("intro") };
  const errors: CustomFormDetailErrors = {};
  if (!input.title) errors.title = "Give the form a title.";
  else if ([...input.title].length > CUSTOM_FORM_TITLE_MAX) errors.title = `Keep the title to ${CUSTOM_FORM_TITLE_MAX} characters.`;
  if ([...input.intro].length > CUSTOM_FORM_INTRO_MAX) errors.intro = `Keep this to ${CUSTOM_FORM_INTRO_MAX.toLocaleString("en-US")} characters.`;
  return Object.keys(errors).length > 0 ? { ok: false, input, errors } : { ok: true, value: input };
}
