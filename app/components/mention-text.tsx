import { Link } from "react-router";

import { TextLink } from "~/components/linked-text";
import { splitLinks } from "~/lib/links";
import { isGroupMention, splitMentions, type Mention, type Segment } from "~/lib/mentions";

/**
 * Text with each "@Name" linked to its profile, "@everyone" and teams in bold, and web and email
 * addresses as links. `inherit` keeps the surrounding text's color, such as on a post's background.
 */
export function MentionPieces({ body, mentions, inherit = false }: { body: string; mentions: Mention[]; inherit?: boolean }) {
  const color = inherit ? "underline" : "text-[#1a5fd0] hover:underline dark:text-[#8ab8ff]";
  // Addresses first: one such as medium.com/@ada can hold a member's name.
  const segments = splitLinks(body).flatMap(({ text, href }): (Segment | { text: string; href: string })[] => (href ? [{ text, href }] : splitMentions(text, mentions)));
  return segments.map((segment, i) =>
    "href" in segment ? (
      <TextLink key={i} href={segment.href}>{segment.text}</TextLink>
    ) : "mention" in segment ? (
      isGroupMention(segment.mention) ? (
        <strong key={i} className={`font-semibold ${inherit ? "" : color}`}>{segment.text}</strong>
      ) : (
        <Link key={i} to={`/members/people/${segment.mention.id}`} className={`font-semibold ${color}`}>{segment.text}</Link>
      )
    ) : (
      segment.text
    ),
  );
}

/** A paragraph of plain text with its mentions and addresses linked. */
export function MentionText({ body, mentions, className, inherit }: { body: string; mentions: Mention[]; className?: string; inherit?: boolean }) {
  return <p className={className}><MentionPieces body={body} mentions={mentions} inherit={inherit} /></p>;
}
