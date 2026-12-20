import { useEffect, useId, useState } from "react";

import { inputClass } from "~/components/admin-ui";
import { EMOJI_GROUPS, searchEmojis } from "~/lib/emoji-data";
import { SKIN_TONES, withTone } from "~/lib/reactions";

const TONE_KEY = "limicon-emoji-tone";

/**
 * Every emoji, by group, with a search and skin tones. Load it with `lazy`, as its emoji list is
 * large. The browser remembers the skin tone chosen.
 */
export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const id = useId();
  const [group, setGroup] = useState(0);
  const [query, setQuery] = useState("");
  const [tone, setTone] = useState("");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(TONE_KEY);
      if (SKIN_TONES.some((t) => t.tone === saved)) setTone(saved!);
    } catch {
      // Storage can be off; the default tone will do.
    }
  }, []);
  const choose = (next: string) => {
    setTone(next);
    try {
      localStorage.setItem(TONE_KEY, next);
    } catch {
      // As above.
    }
  };

  const searching = query.trim() !== "";
  const shown = searching ? searchEmojis(query) : EMOJI_GROUPS[group]!.emojis;
  const on = "bg-brand-e1eef0 dark:bg-brand-1c3238";
  return (
    <div>
      <label htmlFor={`${id}-search`} className="sr-only">Search emojis</label>
      <input
        id={`${id}-search`}
        type="search"
        value={query}
        autoFocus
        autoComplete="off"
        placeholder="Search emojis"
        onChange={(event) => setQuery(event.target.value)}
        className={inputClass}
      />
      <div role="group" aria-label="Kinds of emoji" className="mt-2 grid grid-cols-9">
        {EMOJI_GROUPS.map((g, index) => (
          <button
            key={g.name}
            type="button"
            title={g.name}
            aria-label={g.name}
            aria-pressed={!searching && index === group}
            onClick={() => {
              setQuery("");
              setGroup(index);
            }}
            className={`rounded-lg py-1 text-lg ${!searching && index === group ? on : "hover:bg-black/5 dark:hover:bg-white/10"}`}
          >
            {g.icon}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="mt-2 text-sm font-semibold">
        {!searching ? EMOJI_GROUPS[group]!.name : shown.length ? "Search results" : "No emojis match. Try another word."}
      </p>
      <div role="group" aria-label="Emojis" className="mt-1 grid h-48 auto-rows-min grid-cols-8 overflow-y-auto">
        {shown.map((entry) => {
          const emoji = entry.tones ? withTone(entry.emoji, tone) : entry.emoji;
          return (
            <button
              key={entry.emoji}
              type="button"
              title={entry.name}
              aria-label={entry.name}
              onClick={() => onPick(emoji)}
              className="rounded-lg py-1 text-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              {emoji}
            </button>
          );
        })}
      </div>
      <div role="group" aria-label="Skin tone" className="mt-2 flex items-center gap-1 border-t border-brand-c9dadc pt-2 text-sm dark:border-brand-24363b">
        <span aria-hidden="true" className="mr-auto">Skin tone</span>
        {SKIN_TONES.map((option) => (
          <button
            key={option.tone}
            type="button"
            title={option.label}
            aria-label={option.label}
            aria-pressed={option.tone === tone}
            onClick={() => choose(option.tone)}
            className={`rounded-lg px-1 py-0.5 text-lg ${option.tone === tone ? on : "hover:bg-black/5 dark:hover:bg-white/10"}`}
          >
            {withTone("✋", option.tone)}
          </button>
        ))}
      </div>
    </div>
  );
}
