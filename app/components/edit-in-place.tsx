import { createElement, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Words the page editor lets admins change right where they appear, like a site builder: the
 * page draws them exactly as visitors see them, and clicking puts the cursor in them. Nothing
 * moves or changes size to make room for a text box.
 */

/** Text typed into an editable element, without the line break browsers leave at its end. */
function typedText(el: HTMLElement) {
  return el.innerText.replace(/\n$/, "");
}

/**
 * One line of words in place, such as a heading, a title or a button's words, written into the
 * element `as` with the page's own classes. Enter finishes; the words never break onto new lines.
 */
export function EditableLine({ as = "span", value, onChange, label, placeholder, maxLength, className, onClick }: {
  as?: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  onClick?: (event: React.MouseEvent) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  // The browser keeps what's typed; React writes the words only when they change from outside,
  // such as on undo, so the cursor never jumps.
  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.textContent !== value) el.textContent = value;
  }, [value]);
  return createElement(as, {
    ref,
    contentEditable: "plaintext-only",
    suppressContentEditableWarning: true,
    role: "textbox",
    "aria-label": label,
    "data-placeholder": placeholder ?? label,
    "data-edit": "",
    spellCheck: true,
    className,
    onClick,
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
    onInput: (event: React.FormEvent<HTMLElement>) => {
      const el = event.currentTarget;
      let text = typedText(el).replace(/\s*\n\s*/g, " ");
      if (maxLength && text.length > maxLength) {
        text = text.slice(0, maxLength);
        el.textContent = text;
      }
      onChange(text);
    },
    onPaste: (event: React.ClipboardEvent<HTMLElement>) => {
      // Pasted words come in as plain text on one line.
      event.preventDefault();
      document.execCommand("insertText", false, event.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " "));
    },
  });
}

/**
 * Plain text in place: paragraphs and "- " bullets, as admins write them on the dock's sign, in
 * bottles and in steps. It shows as the page shows it, and as written while the cursor is in it,
 * in the same spot, font and size, so its blank lines and bullets can be typed.
 */
export function EditablePlain({ value, onChange, label, maxLength, children, className = "" }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  maxLength?: number;
  /** The words as the page draws them. */
  children: ReactNode;
  className?: string;
}) {
  const [writing, setWriting] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!writing || !el) return;
    el.textContent = value;
    el.focus();
    // The cursor starts at the end of the words.
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    // Only opening it writes the words in; after that the browser keeps them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writing]);
  if (!writing) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`Edit ${label}`}
        data-edit=""
        className={`lc-edit-plain ${className}`}
        onClick={() => setWriting(true)}
        onKeyDown={(event) => event.key === "Enter" && setWriting(true)}
      >
        {value.trim() ? children : <p className="lc-edit-empty">{label}</p>}
      </div>
    );
  }
  return (
    <div
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      data-edit=""
      className={`lc-edit-plain lc-edit-writing ${className}`}
      onBlur={() => setWriting(false)}
      onKeyDown={(event) => event.key === "Escape" && event.currentTarget.blur()}
      onInput={(event) => {
        const el = event.currentTarget;
        let text = typedText(el);
        if (maxLength && text.length > maxLength) {
          text = text.slice(0, maxLength);
          el.textContent = text;
        }
        onChange(text);
      }}
    />
  );
}
