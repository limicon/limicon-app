import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { BackgroundColor, Color, TextStyle } from "@tiptap/extension-text-style";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useRef, useState } from "react";

import { EMOJI } from "~/lib/emoji";
import { FILE_ACCEPT, IMAGE_ACCEPT } from "~/lib/media";
import type { RichDoc } from "~/lib/rich-text";

/**
 * The editor itself, loaded only in the browser through `RichTextEditor` (rich-text-editor.tsx):
 * TipTap can't run in the Worker. A word-processor-style editor for admins: bold, italic, underline, strikethrough, headings,
 * lists, quotes, alignment, links, emoji, and uploaded images and files. It posts the document
 * as JSON in a hidden field called `name`; the server cleans it before saving.
 *
 * `initial` is a saved document, or HTML to start from (such as a policy's built-in text).
 * `basic` keeps to text formatting, lists, quotes, links and emoji, for members: no headings,
 * alignment, colors or uploads, which go through the admin console.
 *
 * `onChange` hears every change, for editors that keep the document themselves. `inline` draws
 * the text in place, in the surrounding font and color, with the toolbar floating above it, for
 * text boxes in the page editor. `contentClass` gives the writing area the classes the saved text
 * is drawn with, so editing a section's words in place looks just like the page; `toolbarOnFocus`
 * shows the floating toolbar only while the words are being edited.
 */
export default function RichTextEditorImpl({
  name,
  initial,
  label,
  describedBy,
  basic = false,
  onChange,
  inline = false,
  autoFocus = false,
  contentClass,
  toolbarOnFocus = false,
}: {
  name?: string;
  initial: RichDoc | string | null;
  label: string;
  describedBy?: string;
  basic?: boolean;
  onChange?: (doc: RichDoc) => void;
  inline?: boolean;
  /** Puts the cursor in the text: at its end, or at "start", above a signature. */
  autoFocus?: boolean | "start";
  contentClass?: string;
  toolbarOnFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [json, setJson] = useState(() => (initial && typeof initial !== "string" ? JSON.stringify(initial) : ""));
  const [problem, setProblem] = useState<string | null>(null);
  // The editor keeps the options it was made with, so it calls the latest onChange through this.
  const changed = useRef(onChange);
  changed.current = onChange;
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: basic ? false : { levels: [2, 3, 4] },
        horizontalRule: basic ? false : undefined,
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, protocols: ["mailto"], HTMLAttributes: { rel: "noopener noreferrer" } },
      }),
      ...(basic ? [] : [Image, TextAlign.configure({ types: ["heading", "paragraph"] }), TextStyle, Color, BackgroundColor]),
    ],
    autofocus: autoFocus === "start" ? "start" : autoFocus ? "end" : false,
    content: initial ?? "",
    // The server can't run the editor, so it draws on the client only.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: inline ? `${contentClass ?? "cv-rich"} focus:outline-none` : `rich-text-editor ${basic ? "min-h-32" : "min-h-48"} px-3 py-2 focus:outline-none`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
      },
    },
    onCreate: ({ editor }) => setJson(JSON.stringify(editor.getJSON())),
    onUpdate: ({ editor }) => {
      setJson(JSON.stringify(editor.getJSON()));
      changed.current?.(editor.getJSON() as RichDoc);
    },
  });

  if (inline) {
    return (
      <div
        className="relative"
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        {editor && (!toolbarOnFocus || focused) && (
          // The toolbar keeps the console's own look, whatever the text box's font and size.
          <div className="absolute bottom-full left-0 z-40 mb-2 w-max max-w-[min(90vw,44rem)] rounded-lg border border-brand-9db5b9 bg-white text-left font-sans text-sm leading-normal font-normal tracking-normal text-brand-15383f normal-case not-italic shadow-lg">
            <Toolbar editor={editor} onProblem={setProblem} blocks media />
            {problem && <p role="alert" className="px-3 py-2 text-sm text-[#5C1712]">{problem}</p>}
          </div>
        )}
        <EditorContent editor={editor} />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-brand-9db5b9 bg-white focus-within:outline-2 focus-within:outline-brand-15383f dark:border-brand-3a5359 dark:bg-brand-0f1c1e dark:focus-within:outline-brand-8cc7d3">
      {name && <input type="hidden" name={name} value={json} />}
      {editor ? <Toolbar editor={editor} onProblem={setProblem} blocks={!basic} media={!basic} /> : <div className="h-11 border-b border-brand-c9dadc dark:border-brand-24363b" />}
      {problem && (
        <p role="alert" className="border-b border-[#E8B4B0] bg-[#FCEDEC] px-3 py-2 text-sm text-[#5C1712]">
          {problem}
        </p>
      )}
      <EditorContent editor={editor} />
      {!editor && <p className="px-3 py-2 text-sm opacity-70">Loading the editor…</p>}
    </div>
  );
}

/** The formatting buttons. `blocks` adds headings and alignment; `media` adds uploads and lines, for admins. */
export function Toolbar({ editor, onProblem, blocks, media }: {
  editor: Editor;
  onProblem?: (message: string | null) => void;
  blocks: boolean;
  media: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const [panel, setPanel] = useState<"link" | "emoji" | null>(null);
  const [href, setHref] = useState("");
  const [uploading, setUploading] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const chain = () => editor.chain().focus();

  async function upload(file: File, images: boolean) {
    onProblem?.(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.set("file", file);
      if (images) body.set("images", "1");
      const response = await fetch("/admin/upload", { method: "POST", body });
      const result = (await response.json().catch(() => null)) as { url?: string; name?: string; error?: string } | null;
      if (!response.ok || !result?.url) throw new Error(result?.error ?? "The upload didn't work. Try again.");
      if (images) chain().setImage({ src: result.url, alt: "" }).run();
      else chain().insertContent({ type: "text", text: result.name ?? "Download", marks: [{ type: "link", attrs: { href: result.url } }] }).insertContent(" ").run();
    } catch (error) {
      onProblem?.((error as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function applyLink() {
    const value = href.trim();
    if (!value) chain().extendMarkRange("link").unsetLink().run();
    else {
      const url = /^(https?:\/\/|mailto:|\/)/i.test(value) ? value : value.includes("@") && !value.includes("/") ? `mailto:${value}` : `https://${value}`;
      if (editor.state.selection.empty && !state.link) chain().insertContent({ type: "text", text: value, marks: [{ type: "link", attrs: { href: url } }] }).run();
      else chain().extendMarkRange("link").setLink({ href: url }).run();
    }
    setPanel(null);
  }

  return (
    <div className="border-b border-brand-c9dadc dark:border-brand-24363b">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 p-1">
        <Tool label="Bold" active={state.bold} onClick={() => chain().toggleBold().run()}><b>B</b></Tool>
        <Tool label="Italic" active={state.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></Tool>
        <Tool label="Underline" active={state.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></Tool>
        <Tool label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}><s>S</s></Tool>
        <Divider />
        {blocks && (
          <>
            <Tool label="Heading" active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>H1</Tool>
            <Tool label="Subheading" active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>H2</Tool>
          </>
        )}
        <Tool label="Bulleted list" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>• List</Tool>
        <Tool label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>1. List</Tool>
        <Tool label="Quote" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>❝</Tool>
        <Divider />
        {blocks && (
          <>
            <Tool label="Align left" active={!state.center && !state.right} onClick={() => chain().setTextAlign("left").run()}>⇤</Tool>
            <Tool label="Center" active={state.center} onClick={() => chain().setTextAlign("center").run()}>↔</Tool>
            <Tool label="Align right" active={state.right} onClick={() => chain().setTextAlign("right").run()}>⇥</Tool>
            <Divider />
          </>
        )}
        <Tool
          label="Link"
          active={state.link || panel === "link"}
          onClick={() => {
            setHref((editor.getAttributes("link").href as string | undefined) ?? "");
            setPanel(panel === "link" ? null : "link");
          }}
        >
          🔗 Link
        </Tool>
        <Tool label="Emoji" active={panel === "emoji"} onClick={() => setPanel(panel === "emoji" ? null : "emoji")}>😊</Tool>
        {media && (
          <>
            <Tool label="Add image" disabled={uploading} onClick={() => imageInput.current?.click()}>🖼 Image</Tool>
            <Tool label="Attach file" disabled={uploading} onClick={() => fileInput.current?.click()}>📎 File</Tool>
            <Tool label="Line" onClick={() => chain().setHorizontalRule().run()}>―</Tool>
            <Divider />
            <ColorTool label="Text color" symbol="A" value={(editor.getAttributes("textStyle").color as string | undefined) ?? "#15383f"} onPick={(c) => chain().setColor(c).run()} />
            <ColorTool label="Highlight" symbol="▇" value={(editor.getAttributes("textStyle").backgroundColor as string | undefined) ?? "#fff1c2"} onPick={(c) => chain().setBackgroundColor(c).run()} />
            <Tool label="Clear colors" onClick={() => chain().unsetColor().unsetBackgroundColor().run()}>⌀</Tool>
          </>
        )}
        <Divider />
        <Tool label="Undo" disabled={!state.canUndo} onClick={() => chain().undo().run()}>↶</Tool>
        <Tool label="Redo" disabled={!state.canRedo} onClick={() => chain().redo().run()}>↷</Tool>
        {uploading && <span className="px-2 text-sm" role="status">Uploading…</span>}
      </div>
      {panel === "link" && (
        <div className="flex flex-wrap items-center gap-2 border-t border-brand-e2e8e9 p-2 dark:border-brand-24363b">
          <label htmlFor={`${editor.instanceId}-href`} className="text-sm font-medium">Link to</label>
          <input
            id={`${editor.instanceId}-href`}
            value={href}
            onChange={(event) => setHref(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
            }}
            placeholder="https://… or an email address"
            className="min-w-60 flex-1 rounded-lg border border-brand-9db5b9 px-2 py-1 text-sm dark:border-brand-3a5359 dark:bg-brand-0f1c1e"
          />
          <button type="button" onClick={applyLink} className="rounded-lg bg-brand-15383f px-3 py-1 text-sm font-semibold text-warm-f3e6d7">
            Apply
          </button>
          {state.link && (
            <button type="button" onClick={() => { chain().extendMarkRange("link").unsetLink().run(); setPanel(null); }} className="px-2 py-1 text-sm underline">
              Remove link
            </button>
          )}
        </div>
      )}
      {panel === "emoji" && (
        <div className="flex flex-wrap gap-0.5 border-t border-brand-e2e8e9 p-2 dark:border-brand-24363b">
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Insert ${emoji}`}
              onClick={() => chain().insertContent(emoji).run()}
              className="rounded-lg px-1.5 py-1 text-lg hover:bg-black/5 dark:hover:bg-white/10"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file, true);
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept={FILE_ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file, false);
        }}
      />
    </div>
  );
}

/** A color for the selected words, picked with the browser's color picker. */
function ColorTool({ label, symbol, value, onPick }: { label: string; symbol: string; value: string; onPick: (color: string) => void }) {
  return (
    <label title={label} className="relative flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg px-1.5 hover:bg-black/5">
      <span aria-hidden className="font-semibold" style={{ borderBottom: `4px solid ${value}` }}>{symbol}</span>
      <span className="sr-only">{label}</span>
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#15383f"}
        onChange={(event) => onPick(event.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

function Tool({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keeps the editor's selection when a button is clicked.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`min-w-8 rounded-lg px-2 py-1 text-sm disabled:opacity-40 ${
        active ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-1 h-5 w-px bg-brand-c9dadc dark:bg-brand-3a5359" />;
}
