import { LinkedText } from "~/components/linked-text";

/**
 * An FAQ answer as admins typed it: blank lines start new paragraphs, and web and email addresses
 * become links. Answers are plain text, so nothing an admin types can inject markup.
 */
export function FaqAnswer({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n\s*\n/).map((paragraph, i) => (
        <p key={i} className="mt-2 whitespace-pre-line first:mt-0">
          <LinkedText text={paragraph} />
        </p>
      ))}
    </>
  );
}
