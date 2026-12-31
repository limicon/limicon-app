import { MentionText } from "~/components/mention-text";
import { RichText } from "~/components/rich-text";
import type { Mention } from "~/lib/mentions";
import { findBackground } from "~/lib/post-backgrounds";
import type { RichDoc } from "~/lib/rich-text";

/** Text from a social editor: its formatted document, or its plain text when it has no formatting. */
export function SocialText({ body, doc, mentions = [], className = "", inherit = false }: {
  body: string;
  doc?: RichDoc | null;
  mentions?: Mention[];
  className?: string;
  /** Keeps the surrounding text's color for mentions. */
  inherit?: boolean;
}) {
  return doc ? (
    <RichText doc={doc} compact mentions={mentions} inherit={inherit} className={`break-words [&>*]:min-w-0 ${className}`} />
  ) : (
    <MentionText body={body} mentions={mentions} inherit={inherit} className={`wrap-anywhere whitespace-pre-line ${className}`} />
  );
}

/** A post's text, large and centered when it has a background. */
export function PostText({ body, doc, mentions, background }: { body: string; doc: RichDoc | null; mentions: Mention[]; background: string | null }) {
  const chosen = findBackground(background);
  if (!chosen) return <SocialText body={body} doc={doc} mentions={mentions} className="mt-3" />;
  return (
    <div style={chosen.style} className="on-background mt-3 grid min-h-72 content-center rounded-lg p-8 text-center text-2xl font-bold">
      <SocialText body={body} doc={doc} mentions={mentions} inherit />
    </div>
  );
}
