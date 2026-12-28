import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { Avatar } from "~/components/profile-ui";
import { matchAdmins, MAX_SUGGESTIONS } from "~/lib/admin-tags";
import { EVERYONE, isGroupMention, mentionQuery, mentionsIn, splitMentions, teamsAmong, workingTags, type Mention, type TagPerson } from "~/lib/mentions";

export type Suggestion = Mention & { avatarKey: string | null };

/**
 * A text box that suggests members while someone types "@" and a name, as Facebook does. Choosing
 * one writes "@Full Name", which turns blue; each name still in the text posts its member's id as
 * `mention`.
 * Admins also get "@everyone", and `people` the teams they're on, such as
 * "@Tech Team"; the server reads these from the text.
 */
export function MentionTextarea({
  name,
  id,
  label,
  defaultValue = "",
  initialMentions = [],
  canMentionEveryone,
  rows = 3,
  maxLength,
  placeholder,
  submitOnEnter = false,
  canSendEmpty = false,
  autoFocus,
  className,
  mentionName = "mention",
  labelClassName = "sr-only",
  describedBy,
  invalid,
  people,
}: {
  name: string;
  id: string;
  label: React.ReactNode;
  defaultValue?: string;
  initialMentions?: Mention[];
  canMentionEveryone: boolean;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  /** Enter sends the form, Shift+Enter starts a new line: for comments. */
  submitOnEnter?: boolean;
  /** Enter sends even with no words, as there's a picture to send. */
  canSendEmpty?: boolean;
  autoFocus?: boolean;
  className: string;
  /** The name each tagged member's id is posted under. */
  mentionName?: string;
  /** Shown above the box when given; Community's boxes label it for screen readers only. */
  labelClassName?: string;
  describedBy?: string;
  invalid?: boolean;
  /** Suggests only these people, such as those with roles in the console, in place of all members. */
  people?: readonly TagPerson[];
}) {
  const [value, setValue] = useState(defaultValue);
  const [mentions, setMentions] = useState<Mention[]>(initialMentions);
  const [typing, setTyping] = useState<{ query: string; start: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const { suggestions, active, setActive } = useMentionSuggestions(typing?.query ?? "", canMentionEveryone, people);
  const open = typing !== null && suggestions.length > 0;

  useEffect(() => {
    if (autoFocus && box.current) {
      const end = box.current.value.length;
      box.current.focus();
      box.current.setSelectionRange(end, end);
    }
  }, [autoFocus]);

  function track(text: string, caret: number) {
    setTyping(mentionQuery(text.slice(0, caret)));
  }

  function choose(person: Suggestion) {
    if (!typing || !box.current) return;
    const caret = box.current.selectionStart;
    const insert = `@${person.name} `;
    const next = value.slice(0, typing.start) + insert + value.slice(caret);
    const at = typing.start + insert.length;
    setValue(next);
    if (!isGroupMention(person)) setMentions((current) => [...current.filter((m) => m.id !== person.id), { id: person.id, name: person.name }]);
    setTyping(null);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    });
  }

  const kept = mentionsIn(value, mentions).filter((m) => !isGroupMention(m));
  const tags = workingTags(value, mentions, { everyone: canMentionEveryone, people });

  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor={id} className={labelClassName}>{label}</label>
      <textarea
        ref={box}
        id={id}
        name={name}
        value={value}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className={className}
        onChange={(event) => {
          setValue(event.target.value);
          track(event.target.value, event.target.selectionStart);
        }}
        onClick={(event) => track(event.currentTarget.value, event.currentTarget.selectionStart)}
        onBlur={() => setTimeout(() => setTyping(null), 150)}
        onKeyDown={(event) => {
          // Enter and the arrows belong to the keyboard's own suggestions while it's composing a word.
          if (event.nativeEvent.isComposing) return;
          if (open) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive((i) => (i + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
              return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              choose(suggestions[active]!);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setTyping(null);
              return;
            }
          }
          if (submitOnEnter && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            const form = event.currentTarget.form;
            // One send at a time: the form's button is off while a comment is on its way.
            const busy = form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled;
            if ((value.trim() || canSendEmpty) && !busy) form?.requestSubmit();
          }
        }}
      />
      {tags.length > 0 && <ColoredTags box={box} value={value} tags={tags} />}
      {kept.map((m) => <input key={m.id} type="hidden" name={mentionName} value={m.id} />)}
      <MentionList id={listId} open={open} suggestions={suggestions} active={active} setActive={setActive} choose={choose} />
    </div>
  );
}

/** What decides where each letter of a text box falls. */
const TEXT_STYLES = [
  "color", "direction", "fontFamily", "fontFeatureSettings", "fontKerning", "fontSize", "fontStretch", "fontStyle", "fontVariationSettings", "fontWeight",
  "letterSpacing", "lineHeight", "paddingBottom", "paddingLeft", "paddingRight", "paddingTop", "tabSize", "textAlign", "textIndent", "textTransform", "wordSpacing",
] as const;

/**
 * A text box can't color some of its words, so while it holds a tag its own letters are clear, and
 * these, laid exactly over them, are what's seen. Screen readers get only the box.
 */
function ColoredTags({ box, value, tags }: { box: RefObject<HTMLTextAreaElement | null>; value: string; tags: Mention[] }) {
  const over = useRef<HTMLDivElement>(null);
  const place = useRef(() => {});
  place.current = () => {
    const from = box.current;
    const to = over.current;
    if (!from || !to) return;
    from.classList.add("tags-colored");
    const styles = getComputedStyle(from);
    for (const name of TEXT_STYLES) to.style[name] = styles[name];
    to.style.left = `${from.offsetLeft + from.clientLeft}px`;
    to.style.top = `${from.offsetTop + from.clientTop}px`;
    to.style.width = `${from.clientWidth}px`;
    to.style.height = `${from.clientHeight}px`;
    to.scrollTop = from.scrollTop;
  };
  // Every keystroke can move the words or the scroll.
  useLayoutEffect(() => place.current());
  useLayoutEffect(() => {
    const from = box.current;
    if (!from) return;
    const again = () => place.current();
    from.addEventListener("scroll", again);
    const resized = new ResizeObserver(again);
    resized.observe(from);
    return () => {
      from.classList.remove("tags-colored");
      from.removeEventListener("scroll", again);
      resized.disconnect();
    };
  }, [box]);
  return (
    <div ref={over} aria-hidden="true" className="tags-over pointer-events-none absolute overflow-hidden break-words whitespace-pre-wrap">
      {splitMentions(value, tags).map((segment, i) => ("mention" in segment ? <span key={i} className="tag-typed">{segment.text}</span> : segment.text))}
      {/* A last empty line takes up no room without something on it. */}
      {"\u200b"}
    </div>
  );
}

/**
 * Members whose names match `query`, and "@everyone" for those who may use it. Empty for an empty
 * query. Given `people`, matches among them and their teams alone, with no request to the server.
 */
export function useMentionSuggestions(query: string, canMentionEveryone: boolean, people?: readonly TagPerson[]) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!query) {
      setSuggestions([]);
      return;
    }
    if (people) {
      setSuggestions([...matchAdmins(teamsAmong(people), query), ...matchAdmins(people, query).slice(0, MAX_SUGGESTIONS)].map(({ id, name }) => ({ id, name, avatarKey: null })));
      setActive(0);
      return;
    }
    const everyone: Suggestion[] =
      canMentionEveryone && EVERYONE.startsWith(query.toLowerCase()) ? [{ id: EVERYONE, name: EVERYONE, avatarKey: null }] : [];
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/members/community/mentions?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const { people } = (await response.json()) as { people: Suggestion[] };
        setSuggestions([...everyone, ...people]);
        setActive(0);
      } catch {
        // A newer keystroke replaced this search, or the network failed; the box just shows no suggestions.
      }
    }, 150);
    setSuggestions(everyone);
    setActive(0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, canMentionEveryone, people]);
  return { suggestions, active, setActive };
}

/** The suggestions under a text box, each option's id being `<id>-<its place>`. */
export function MentionList({ id, open, suggestions, active, setActive, choose }: {
  id: string;
  open: boolean;
  suggestions: Suggestion[];
  active: number;
  setActive: (index: number) => void;
  choose: (person: Suggestion) => void;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="People to mention"
      hidden={!open}
      className="absolute left-0 z-30 mt-1 w-72 max-w-full overflow-hidden rounded-lg border border-brand-c9dadc bg-white py-1 text-left text-base font-normal text-brand-15383f shadow-lg dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      {suggestions.map((person, i) => (
        <li
          key={person.id}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === active}
          onMouseDown={(event) => {
            event.preventDefault();
            choose(person);
          }}
          onMouseEnter={() => setActive(i)}
          className={`flex cursor-pointer items-center gap-2 px-3 py-2 ${i === active ? "bg-brand-e1eef0 dark:bg-brand-1c3238" : ""}`}
        >
          {isGroupMention(person) ? (
            <>
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-warm-f3e6d7 text-sm font-bold text-brand-15383f">@</span>
              <span><span className="font-semibold">@{person.name}</span> <span className="text-sm opacity-75">· tags everyone {person.id === EVERYONE ? "here" : "on it"}</span></span>
            </>
          ) : (
            <>
              <Avatar name={person.name} avatarKey={person.avatarKey} className="size-7 text-xs" />
              <span className="font-medium">{person.name}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
