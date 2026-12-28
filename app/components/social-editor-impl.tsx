import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import TextAlign from "@tiptap/extension-text-align";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useId, useRef, useState } from "react";

import { MentionList, useMentionSuggestions, type Suggestion } from "~/components/mention-textarea";
import { Toolbar } from "~/components/rich-text-editor-impl";
import type { SocialEditorProps } from "~/components/social-editor";
import { usePopover } from "~/components/use-popover";
import { EMOJI } from "~/lib/emoji";
import { EVERYONE, mentionQuery, mentionsIn, splitMentions, workingTags, type Mention } from "~/lib/mentions";
import { richTextToPlain, type RichDoc } from "~/lib/rich-text";

/** The name being typed after "@" at the cursor, and where its "@" is in the document. */
function typedMention(editor: Editor) {
  const { $from, empty } = editor.state.selection;
  if (!empty) return null;
  // A line break counts as one character, as it does in the document, so positions match.
  const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
  const typed = mentionQuery(before);
  return typed && { query: typed.query, from: $from.pos - (before.length - typed.start), to: $from.pos };
}

/** Colors each tag that works as it's written, `tagsIn` saying which those are. */
const coloredTags = (tagsIn: (text: string) => Mention[]) =>
  Extension.create({
    name: "coloredTags",
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          decorations(state) {
            const found: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isTextblock) return;
              // A line break counts as one character, as in `typedMention`.
              const text = node.textBetween(0, node.content.size, "\n", "\n");
              let at = pos + 1;
              for (const segment of splitMentions(text, tagsIn(text))) {
                const end = at + segment.text.length;
                if ("mention" in segment) found.push(Decoration.inline(at, end, { class: "tag-typed" }));
                at = end;
              }
            });
            return DecorationSet.create(state.doc, found);
          },
        },
      }),
    ],
  });

/** The editor itself, loaded only in the browser through `SocialEditor` (social-editor.tsx). */
export default function SocialEditorImpl({
  name,
  kind,
  label,
  placeholder,
  initial = null,
  initialMentions = [],
  mentions: mentionable,
  people,
  submitOnEnter = false,
  canSendEmpty = false,
  autoFocus = false,
  emojiAbove = false,
  background = null,
  onText,
}: SocialEditorProps) {
  const post = kind === "post";
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [doc, setDoc] = useState<RichDoc | null>(initial);
  const [mentions, setMentions] = useState<Mention[]>(initialMentions);
  // The editor keeps the extensions it was made with, which read the people chosen from here.
  const chosen = useRef<Mention[]>(initialMentions);
  const [typing, setTyping] = useState<ReturnType<typeof typedMention>>(null);
  const { suggestions, active, setActive } = useMentionSuggestions(typing?.query ?? "", mentionable === "everyone", people);
  const open = typing !== null && suggestions.length > 0;
  // The editor keeps the key handler it was made with, which reads the latest one from here.
  const onKey = useRef<(event: KeyboardEvent) => boolean>(() => false);

  const track = (e: Editor) => setTyping(mentionable === "none" ? null : typedMention(e));
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        code: false,
        codeBlock: false,
        horizontalRule: false,
        ...(post
          ? { heading: { levels: [2, 3] }, link: { openOnClick: false, autolink: true, protocols: ["mailto"] } }
          : { heading: false, blockquote: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false, strike: false, link: false }),
      }),
      ...(post ? [TextAlign.configure({ types: ["heading", "paragraph"] })] : []),
      ...(mentionable === "none" ? [] : [coloredTags((words) => workingTags(words, chosen.current, { everyone: mentionable === "everyone" }))]),
    ],
    content: initial ?? "",
    autofocus: autoFocus ? "end" : false,
    // The server can't run the editor, so it draws on the client only.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: `rich-text-editor focus:outline-none ${post ? "min-h-24" : "social-message"}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        ...(placeholder ? { "aria-placeholder": placeholder } : {}),
        ...(mentionable === "none" ? {} : { "aria-autocomplete": "list", "aria-controls": listId }),
      },
      handleKeyDown: (_view, event) => onKey.current(event),
    },
    onUpdate: ({ editor: e }) => {
      const next = e.getJSON() as RichDoc;
      setDoc(next);
      onText?.(richTextToPlain(next));
      track(e);
    },
    onSelectionUpdate: ({ editor: e }) => track(e),
    onBlur: () => setTyping(null),
  });

  function choose(person: Suggestion) {
    if (!editor || !typing) return;
    // Before the name goes in, so it's colored as it does.
    if (person.id !== EVERYONE) chosen.current = [...chosen.current.filter((m) => m.id !== person.id), { id: person.id, name: person.name }];
    setMentions(chosen.current);
    // A text node, not a string: a string would be read as HTML.
    editor.chain().focus().insertContentAt({ from: typing.from, to: typing.to }, { type: "text", text: `@${person.name} ` }).run();
    setTyping(null);
  }

  const text = richTextToPlain(doc);
  onKey.current = (event) => {
    // Enter and the arrows belong to the keyboard's own suggestions while it's composing a word.
    if (event.isComposing) return false;
    if (open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        setActive((active + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        choose(suggestions[active]!);
        return true;
      }
      if (event.key === "Escape") {
        setTyping(null);
        return true;
      }
    }
    if (submitOnEnter && event.key === "Enter" && !event.shiftKey) {
      const form = field.current?.form;
      // One send at a time: the form's button is off while a message is on its way.
      const busy = form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled;
      if ((text || canSendEmpty) && !busy) form?.requestSubmit();
      return true;
    }
    return false;
  };

  useEffect(() => {
    const box = editor?.view.dom;
    if (!box) return;
    if (open) box.setAttribute("aria-activedescendant", `${listId}-${active}`);
    else box.removeAttribute("aria-activedescendant");
  }, [editor, open, active, listId]);

  const kept = mentionsIn(text, mentions).filter((m) => m.id !== EVERYONE);
  return (
    <div className="relative min-w-0 flex-1">
      <input ref={field} type="hidden" name={name} value={doc ? JSON.stringify(doc) : ""} />
      {kept.map((m) => <input key={m.id} type="hidden" name="mention" value={m.id} />)}
      <div className="rounded-lg border border-brand-9db5b9 bg-white focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-brand-1f6f86 dark:border-brand-3a5359 dark:bg-brand-0f1c1e dark:focus-within:outline-brand-8cc7d3">
        {post && editor && <Toolbar editor={editor} blocks media={false} />}
        <div className={post ? "" : "flex items-end"}>
          <div
            style={background?.style}
            className={`relative min-w-0 flex-1 px-3 py-2 ${background ? "on-background grid min-h-64 content-center rounded-b p-8 text-center text-2xl font-bold" : ""}`}
          >
            {(!editor || editor.isEmpty) && placeholder && (
              <span aria-hidden="true" className={`pointer-events-none absolute opacity-75 ${background ? "inset-x-8 top-1/2 -translate-y-1/2" : "right-3 left-3 truncate"}`}>
                {placeholder}
              </span>
            )}
            <EditorContent editor={editor} />
          </div>
          {!post && editor && <EmojiButton editor={editor} above={emojiAbove} />}
        </div>
      </div>
      <MentionList id={listId} open={open} suggestions={suggestions} active={active} setActive={setActive} choose={choose} />
    </div>
  );
}

/** Opens the emojis; each one goes in at the cursor, and the pop-up stays open for more. */
function EmojiButton({ editor, above }: { editor: Editor; above: boolean }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const id = useId();
  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-label="Add an emoji"
        aria-expanded={open}
        aria-controls={id}
        // Keeps the cursor in the text, so Enter right after an emoji sends it.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(!open)}
        className="px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10"
      >
        😊
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label="Emojis"
          className={`absolute right-0 z-30 grid max-h-56 w-72 max-w-[70vw] grid-cols-8 overflow-y-auto rounded-lg border border-brand-c9dadc bg-white p-2 shadow-lg dark:border-brand-24363b dark:bg-brand-12201f ${above ? "bottom-full mb-1" : "mt-1"}`}
        >
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Insert ${emoji}`}
              // Keeps the cursor where it is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                // Straight away: the focus command waits for the next frame, too late for a quick Enter.
                editor.view.focus();
                editor.commands.insertContent({ type: "text", text: emoji });
              }}
              className="rounded-lg py-1 text-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
