import { useState } from "react";

import { AI_FEATURES, AI_LEVEL_LABELS, AI_LEVELS, includes, type AiLevel } from "~/lib/ai-integration";

/**
 * Settings' AI question: a slider from No integration to Full integration, with every AI feature
 * listed under it, one a line, and the ones the chosen level leaves out crossed off, so members see
 * what they get and what they give up before saving. Posts `aiIntegration`.
 */
export function AiIntegrationField({ initial }: { initial: AiLevel }) {
  const [level, setLevel] = useState(initial);
  const index = AI_LEVELS.indexOf(level);
  const { name, note } = AI_LEVEL_LABELS[level];

  return (
    <div className="grid gap-4">
      <input type="hidden" name="aiIntegration" value={level} />
      <div>
        <label htmlFor="ai-integration" className="font-medium">How much do you want to integrate AI into your Limicon experience?</label>
        <input
          id="ai-integration"
          type="range"
          min={0}
          max={AI_LEVELS.length - 1}
          step={1}
          value={index}
          aria-valuetext={name}
          aria-describedby="ai-integration-note"
          onChange={(event) => setLevel(AI_LEVELS[Number(event.target.value)]!)}
          className="mt-4 block w-full cursor-pointer rounded-lg accent-brand-15383f dark:accent-brand-8cc7d3"
        />
        {/* Equal thirds, so each name sits under its stop. On a phone they are small enough for the longest word to fit. */}
        <div className="mt-1 flex gap-1 text-xs sm:gap-2 sm:text-sm" aria-hidden="true">
          {AI_LEVELS.map((value, i) => (
            <button
              key={value}
              type="button"
              tabIndex={-1}
              onClick={() => setLevel(value)}
              className={`min-w-0 flex-1 wrap-break-word ${i === 0 ? "text-left" : i === AI_LEVELS.length - 1 ? "text-right" : "text-center"} ${value === level ? "font-semibold" : "opacity-70"}`}
            >
              {AI_LEVEL_LABELS[value].name}
            </button>
          ))}
        </div>
      </div>
      <p id="ai-integration-note" aria-live="polite">
        <span className="font-semibold">{name}.</span> {note}
      </p>
      <ul className="grid gap-1.5" aria-label={`What ${name} includes`}>
        {AI_FEATURES.map((feature) => {
          const kept = includes(level, feature);
          return (
            <li key={feature.key} className={`flex items-start gap-2 ${kept ? "" : "opacity-60"}`}>
              <span aria-hidden="true" className={`mt-0.5 w-4 shrink-0 text-center font-bold ${kept ? "text-[#1E7A4F] dark:text-[#8FD4AE]" : "text-[#B3261E] dark:text-[#F2B8B5]"}`}>
                {kept ? "✓" : "✕"}
              </span>
              {kept ? <span>{feature.text}</span> : <s>{feature.text}<span className="sr-only"> (not included)</span></s>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
