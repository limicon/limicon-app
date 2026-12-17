import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useFetcher } from "react-router";

import { secondaryButton } from "~/components/admin-ui";
import { Avatar } from "~/components/profile-ui";
import { usePopover } from "~/components/use-popover";
import type { Reactor } from "~/lib/community.server";
import { LIKE, QUICK_REACTIONS, reactionLabel, withMine, type Reactions } from "~/lib/reactions";

const EmojiPicker = lazy(() => import("./emoji-picker"));

const small = "rounded-lg px-2 py-1 text-sm font-semibold underline-offset-2 hover:underline";

/** Room the pop-up needs across and down, with every emoji showing, and from the window's edge. */
const MENU = { width: 320, height: 440, edge: 12 };

/**
 * Where the pop-up goes in the window: beside `button`, on the side with more room unless it fits
 * below. Chats need this, as their scrolling list would cut off a pop-up placed inside it. Null on
 * a phone, where it goes along the bottom of the screen.
 */
function placeBeside(button: HTMLElement): CSSProperties | null {
  if (!window.matchMedia("(min-width: 40rem)").matches) return null;
  const rect = button.getBoundingClientRect();
  const left = Math.max(MENU.edge, Math.min(rect.left, window.innerWidth - MENU.width - MENU.edge));
  // The list can scroll the button out of the window, but the pop-up stays in it.
  const inWindow = (y: number) => Math.max(MENU.edge, Math.min(y, window.innerHeight - MENU.edge));
  const top = inWindow(rect.top);
  const bottom = inWindow(rect.bottom);
  const below = window.innerHeight - bottom - MENU.edge;
  const above = top - MENU.edge;
  const common: CSSProperties = { position: "fixed", left, overflowY: "auto" };
  return below >= MENU.height || below >= above
    ? { ...common, top: bottom, bottom: "auto", maxHeight: below }
    : { ...common, top: "auto", bottom: window.innerHeight - top, maxHeight: above };
}

/**
 * The Like button, as on Facebook: pressing it likes, or takes the member's reaction away.
 * Resting the mouse on it, or pressing the arrow beside it, offers the five quick reactions and
 * a + for every emoji. Beside them, the reactions so far open the list of who gave them.
 * `compact`, for chat messages, has one small button that opens the reactions instead.
 */
export function ReactionBar({ action, fields, who, about, reactions, compact = false, readOnly = false }: {
  /** Where a reaction is posted, with the `fields` that say what it's to. */
  action: string;
  fields: Record<string, string>;
  /** The address that lists who reacted. */
  who: string;
  /** Names what it's to for screen readers, such as "Ada's post". */
  about: string;
  reactions: Reactions;
  compact?: boolean;
  /** Only shows the reactions so far. */
  readOnly?: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean; problem?: string }>();
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const [all, setAll] = useState(false);
  const hover = useRef<number | undefined>(undefined);
  const menuId = useId();
  useEffect(() => () => window.clearTimeout(hover.current), []);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  // Follows its button as the list scrolls, such as when a message arrives.
  useLayoutEffect(() => {
    if (!open || !compact) return;
    const update = () => button.current && setPlace(placeBeside(button.current));
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, compact, button]);

  // Show the choice straight away, before the server answers.
  const pending = fetcher.formData?.get("emoji");
  const { counts, mine } = typeof pending === "string" ? withMine(reactions, pending || null) : reactions;

  const show = (next: boolean) => {
    window.clearTimeout(hover.current);
    setAll(false);
    setOpen(next);
  };
  const react = (emoji: string | null) => {
    const returnFocus = open && box.current?.contains(document.activeElement);
    show(false);
    if (returnFocus) button.current?.focus();
    void fetcher.submit({ intent: "react", ...fields, emoji: emoji ?? "" }, { method: "post", action });
  };
  // Only a mouse hovers: a finger's tap would open this as well as like.
  const onHover = (event: React.PointerEvent, next: boolean) => {
    if (compact || event.pointerType !== "mouse") return;
    window.clearTimeout(hover.current);
    // Once they're choosing from every emoji, only a choice, Escape or a click elsewhere closes it.
    if (next !== open && !all) hover.current = window.setTimeout(() => show(next), next ? 400 : 300);
  };
  // "Liked", so a like given shows in words as well as color.
  const label = !mine ? "Like" : mine === LIKE ? "Liked" : (reactionLabel(mine) ?? "Reacted");
  const problem = fetcher.state === "idle" ? fetcher.data?.problem : null;

  const soFar = counts.length > 0 && <Reactors who={who} about={about} counts={counts} />;
  if (readOnly) return soFar;
  return (
    <>
      <div
        ref={box}
        className="relative flex items-center"
        onPointerEnter={(event) => onHover(event, true)}
        onPointerLeave={(event) => onHover(event, false)}
      >
        {!compact && <button
          type="button"
          aria-pressed={mine !== null}
          aria-label={mine ? `${label} ${mine}: take back your reaction to ${about}` : `Like ${about}`}
          onClick={() => react(mine ? null : LIKE)}
          className={`${small} ${mine ? "text-brand-1f6f86 dark:text-brand-8cc7d3" : ""}`}
        >
          <span aria-hidden="true">{mine ?? LIKE}</span> {label}
        </button>}
        <button
          ref={button}
          type="button"
          aria-label={`Choose a reaction to ${about}`}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => show(!open)}
          title={compact ? "React" : undefined}
          className="rounded-lg px-1.5 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10"
        >
          <span aria-hidden="true">{compact ? "🙂+" : "▾"}</span>
        </button>
        {open && (
          <div
            id={menuId}
            role="group"
            aria-label="Reactions"
            style={(compact && place) || undefined}
            // Along the bottom of a phone's screen, where it always fits.
            className={`absolute top-full left-0 z-30 rounded-lg border border-brand-c9dadc bg-white p-2 text-brand-15383f shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-3 dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0 ${all ? "sm:w-80" : "w-max max-sm:w-auto"}`}
          >
            <div className="flex items-center justify-around gap-1">
              {QUICK_REACTIONS.map((r) => (
                <button
                  key={r.emoji}
                  type="button"
                  title={r.label}
                  aria-label={r.label}
                  aria-pressed={mine === r.emoji}
                  onClick={() => react(mine === r.emoji ? null : r.emoji)}
                  className={`grid size-10 place-items-center rounded-full text-2xl hover:bg-black/5 dark:hover:bg-white/10 ${mine === r.emoji ? "bg-brand-e1eef0 dark:bg-brand-1c3238" : ""}`}
                >
                  {r.emoji}
                </button>
              ))}
              <button
                type="button"
                title="All emojis"
                aria-label="All emojis"
                aria-expanded={all}
                onClick={() => setAll(!all)}
                className="grid size-10 place-items-center rounded-full bg-brand-f4f7f7 text-xl font-semibold hover:bg-brand-e1eef0 dark:bg-brand-0f1c1e dark:hover:bg-brand-1c3238"
              >
                <span aria-hidden="true">{all ? "−" : "+"}</span>
              </button>
            </div>
            {all && (
              <div className="mt-2">
                <Suspense fallback={<p className="p-2">Loading…</p>}>
                  <EmojiPicker onPick={react} />
                </Suspense>
              </div>
            )}
          </div>
        )}
      </div>
      {soFar}
      {problem && <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
    </>
  );
}

/** The most common reactions and how many there are in all, which opens who gave each. */
function Reactors({ who, about, counts }: { who: string; about: string; counts: Reactions["counts"] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [people, setPeople] = useState<Reactor[] | null>(null);
  const [failed, setFailed] = useState(false);
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  const summary = counts.map((c) => `${c.emoji} ${c.count}`).join(", ");

  async function show() {
    setPeople(null);
    setFailed(false);
    dialog.current?.showModal();
    try {
      const response = await fetch(who, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`Reactions: ${response.status}`);
      setPeople(((await response.json()) as { people: Reactor[] }).people);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button type="button" title="See who reacted" aria-label={`Reactions to ${about}: ${summary}. See who reacted`} onClick={show} className={small}>
        <span aria-hidden="true">{counts.slice(0, 3).map((c) => c.emoji).join("")} {total}</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold">Reactions</h2>
          <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Close</button>
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {counts.map((c) => <span key={c.emoji}>{c.emoji} {c.count}</span>)}
        </p>
        <div aria-live="polite" className="mt-3">
          {failed && <p>We couldn't load who reacted. Close this and try again.</p>}
          {!people && !failed && <p>Loading…</p>}
          {people && (
            <ul className="grid max-h-80 gap-2 overflow-y-auto">
              {people.map((person) => (
                <li key={person.id} className="flex items-center gap-3">
                  <Avatar name={person.name} avatarKey={person.avatarKey} className="size-9 text-sm" />
                  <Link to={`/members/people/${person.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{person.name}</Link>
                  <span className="text-xl">{person.emoji}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}
