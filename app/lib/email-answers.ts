/**
 * A sent form's questions and answers for an email to the team, such as an incident report or a
 * host's feedback: written below the email's own wording, and attached as a file the team can keep
 * or forward without searching the console for it.
 */
import { escapeHtml } from "./email-html";
import type { RichNode } from "./rich-text";

export type EmailAnswers = { title: string; rows: { question: string; answer: string | string[] | null }[] };

/** A file attached to an email, as Postmark takes it. */
export type EmailAttachment = { Name: string; Content: string; ContentType: string };

const lines = (answer: string | string[] | null) =>
  (Array.isArray(answer) ? answer : [answer ?? ""]).flatMap((a) => a.split("\n")).map((a) => a.trim()).filter(Boolean);

/** The answered questions only. */
const answered = (form: EmailAnswers) => form.rows.filter((row) => lines(row.answer).length > 0);

/** The answers as rich text to add after an email's wording: a heading, then each question in bold with its answer. */
export function answersDoc(form: EmailAnswers): RichNode[] {
  const text = (value: string, bold = false): RichNode => ({ type: "text", text: value, ...(bold ? { marks: [{ type: "bold" }] } : {}) }) as RichNode;
  return [
    { type: "horizontalRule" },
    { type: "heading", attrs: { level: 3 }, content: [text(form.title)] } as RichNode,
    ...answered(form).flatMap((row) => [
      { type: "paragraph", content: [text(row.question, true)] } as RichNode,
      ...lines(row.answer).map((line) => ({ type: "paragraph", content: [text(line)] }) as RichNode),
    ]),
  ];
}

/** UTF-8 text as base64, which Postmark wants for an attachment's content. */
function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** A file name from a title: letters, digits, spaces and dashes, at most 80 characters. */
export function fileName(title: string): string {
  return (title.replace(/[^\p{L}\p{N} -]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Form") + ".html";
}

/** The answers as a web page to attach, which opens in any browser and prints cleanly. */
export function answersFile(form: EmailAnswers, intro: string): EmailAttachment {
  const rows = answered(form)
    .map((row) => `<dt>${escapeHtml(row.question)}</dt>${lines(row.answer).map((line) => `<dd>${escapeHtml(line)}</dd>`).join("")}`)
    .join("\n");
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(form.title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;line-height:1.5}dt{font-weight:600;margin-top:1rem}dd{margin:0.25rem 0 0}</style>
</head><body><h1>${escapeHtml(form.title)}</h1><p>${escapeHtml(intro)}</p><dl>
${rows}
</dl></body></html>`;
  return { Name: fileName(form.title), Content: base64(html), ContentType: "text/html" };
}
