/**
 * Text admins wrote in a plain box, on the page: line breaks stay, and email addresses become links.
 * `email` fills in `{email}`, in bold. Goes inside a paragraph.
 */
export function Words({ text, email }: { text: string; email?: string }) {
  return (
    <span className="whitespace-pre-line">
      {text.split(/(\{email\}|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/).map((part, i) => {
        if (i % 2 === 0) return part;
        if (part === "{email}") return email ? <strong key={i}>{email}</strong> : part;
        return <a key={i} href={`mailto:${part}`} className="underline">{part}</a>;
      })}
    </span>
  );
}
