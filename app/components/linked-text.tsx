import { splitLinks } from "~/lib/links";

/**
 * Plain text with its web and email addresses as links, for anything people type. Every page that
 * shows such text draws it with this, or with `MentionText` or `RichText`, which use it. Never
 * goes inside a link or a button.
 */
export function LinkedText({ text }: { text: string }) {
  return splitLinks(text).map((piece, i) => (piece.href ? <TextLink key={i} href={piece.href}>{piece.text}</TextLink> : piece.text));
}

/** An address as a link, broken across lines where it's too long for one. Web pages open in a new tab. */
export function TextLink({ href, children }: { href: string; children: string }) {
  const web = /^https?:/i.test(href);
  return (
    <a href={href} className="underline [overflow-wrap:anywhere]" {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
  );
}
