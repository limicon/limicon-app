import { lazy, Suspense, useEffect, useState } from "react";

import type { PostBackground } from "~/lib/post-backgrounds";
import type { Mention } from "~/lib/mentions";
import type { RichDoc } from "~/lib/rich-text";
import type { SocialKind } from "~/lib/social-text";

// As with rich-text-editor.tsx, TipTap runs only in the browser.
const Editor = lazy(() => import("./social-editor-impl"));

export type SocialEditorProps = {
  /** The hidden field the document posts in; the server reads it with `readSocialText`. */
  name: string;
  /** Posts get the formatting toolbar; messages get an emoji button and keyboard shortcuts. */
  kind: SocialKind;
  label: string;
  placeholder?: string;
  initial?: RichDoc | null;
  initialMentions?: Mention[];
  /** Suggests members after "@", or nobody in chats; `everyone` also offers "@everyone". */
  mentions: "none" | "members" | "everyone";
  /** Suggests only these people after "@", in place of all members. */
  people?: readonly Mention[];
  /** Enter sends the form, Shift+Enter starts a new line. */
  submitOnEnter?: boolean;
  /** Enter sends even with no words, as there's a picture to send. */
  canSendEmpty?: boolean;
  autoFocus?: boolean;
  /** Opens the emojis above the box, where there's no room below. */
  emojiAbove?: boolean;
  /** Shows the text as it'll look on this background. */
  background?: PostBackground | null;
  /** Told the plain text as it changes. */
  onText?: (text: string) => void;
};

/**
 * The box members write Community posts, comments, replies and chat messages in. It shows
 * formatting as it's typed: Ctrl or ⌘ with B, I and U make text bold, italic and underlined.
 */
export function SocialEditor(props: SocialEditorProps) {
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => setInBrowser(true), []);
  const loading = (
    <div className={`min-w-0 flex-1 rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e ${props.kind === "post" ? "min-h-32" : ""}`}>
      {/* Keeps what's saved if the form is posted before the editor arrives. */}
      <input type="hidden" name={props.name} value={props.initial ? JSON.stringify(props.initial) : ""} />
      <span className="opacity-75">{props.placeholder ?? "Loading…"}</span>
    </div>
  );
  if (!inBrowser) return loading;
  return (
    <Suspense fallback={loading}>
      <Editor {...props} />
    </Suspense>
  );
}
