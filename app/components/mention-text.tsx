import { Link } from "react-router";

import { isGroupMention, splitMentions, type Mention } from "~/lib/mentions";

/**
 * Text with each "@Name" linked to its profile, and "@everyone" and "@Organizing Team" in bold. `inherit` keeps the
 * surrounding text's color, such as on a post's background.
 */
export function MentionPieces({ body, mentions, inherit = false }: { body: string; mentions: Mention[]; inherit?: boolean }) {
  const color = inherit ? "underline" : "text-brand-1f6f86 hover:underline dark:text-brand-8cc7d3";
  return splitMentions(body, mentions).map((segment, i) =>
    "mention" in segment ? (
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

/** A paragraph of plain text with its mentions linked. */
export function MentionText({ body, mentions, className, inherit }: { body: string; mentions: Mention[]; className?: string; inherit?: boolean }) {
  return <p className={className}><MentionPieces body={body} mentions={mentions} inherit={inherit} /></p>;
}
