import type { CSSProperties } from "react";

import { Field, SelectField, SliderField } from "~/components/editor-controls";
import {
  CHROMA_MAX,
  colorCss,
  FONTS,
  fontStack,
  hueAndChroma,
  PRESETS,
  RADII,
  themeColorHex,
  themeVars,
  type FontKey,
  type SiteTheme,
} from "~/lib/site-theme";

/**
 * The page editor's Theme panel: pick a ready-made theme or set the colors, fonts and button
 * corners by hand. The page behind it shows the theme straight away; "Use on the whole site"
 * saves it for every page, the Members area and the console included.
 */
export function ThemePanel({ theme, saved, onChange, onSave, saving, onClose }: {
  theme: SiteTheme;
  saved: SiteTheme;
  onChange: (theme: SiteTheme) => void;
  onSave: () => void;
  saving: boolean;
  onClose: () => void;
}) {
  const changed = JSON.stringify(theme) !== JSON.stringify(saved);
  const custom = (patch: Partial<SiteTheme>) => onChange({ ...theme, ...patch, preset: "custom" });
  return (
    <aside aria-label="Theme" className="fixed top-0 right-0 bottom-0 z-50 flex w-80 flex-col border-l border-brand-9db5b9 bg-white text-brand-15383f shadow-2xl">
      <div className="flex items-center justify-between border-b border-brand-c9dadc px-4 py-3">
        <h2 className="text-lg font-semibold">Theme</h2>
        <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm underline">Close</button>
      </div>
      <div className="grid flex-1 content-start gap-5 overflow-y-auto p-4">
        <p className="text-sm">
          The theme sets the colors and fonts of the whole site: these pages, the Members area and the console. Try one here; nothing
          changes for anyone else until you choose <b>Use on the whole site</b>.
        </p>
        <div className="grid gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={theme.preset === p.key}
              onClick={() => onChange(p.theme)}
              className={`grid gap-1 rounded border p-2 text-left ${theme.preset === p.key ? "border-brand-15383f ring-2 ring-brand-2e6b78" : "border-brand-c9dadc"}`}
              style={themeVars(p.theme) as CSSProperties}
            >
              <span className="flex items-center gap-1">
                {(["deep", "main", "light", "soft", "cream"] as const).map((k) => (
                  <span key={k} className="size-5 rounded-full border border-black/10" style={{ background: colorCss(`theme:${k}`) }} />
                ))}
                <span className="ml-2 font-semibold" style={{ fontFamily: fontStack(p.theme.headingFont) }}>{p.label}</span>
              </span>
              <span className="text-xs" style={{ fontFamily: fontStack(p.theme.bodyFont) }}>{p.description}</span>
            </button>
          ))}
          {theme.preset === "custom" && <p className="text-sm font-semibold">Your own theme</p>}
        </div>

        <fieldset className="grid gap-3">
          <legend className="mb-2 font-semibold">Make it your own</legend>
          <ColorInput
            label="Main color"
            help="Buttons, links, headings and dark sections. Its shades stay as light or dark as they are now, so text stays easy to read."
            value={themeColorHex("main", theme)}
            onPick={(hex) => {
              const { hue, chroma } = hueAndChroma(hex);
              custom({ brandHue: hue, brandChroma: chroma });
            }}
          />
          <SliderField
            label="How colorful"
            value={Math.round((theme.brandChroma / CHROMA_MAX) * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => custom({ brandChroma: (v / 100) * CHROMA_MAX })}
          />
          <ColorInput
            label="Accent color"
            help="Light text on dark sections, and warm touches."
            value={themeColorHex("cream", theme)}
            onPick={(hex) => {
              const { hue, chroma } = hueAndChroma(hex);
              // The accent is mostly pale, which can't hold much color.
              custom({ warmHue: hue, warmChroma: Math.min(chroma, 0.08) });
            }}
          />
          <FontField label="Headings font" value={theme.headingFont} onChange={(headingFont) => custom({ headingFont })} sample="Welcome to Limicon" />
          <FontField label="Text font" value={theme.bodyFont} onChange={(bodyFont) => custom({ bodyFont })} sample="Sessions, gatherings and conversations." />
          <SelectField label="Button corners" value={theme.radius} options={RADII} onChange={(radius) => custom({ radius })} />
        </fieldset>
      </div>
      <div className="grid gap-2 border-t border-brand-c9dadc p-4">
        <button
          type="button"
          disabled={!changed || saving}
          onClick={() => {
            if (confirm("Use this theme on the whole site? Every page, the Members area and the console change straight away.")) onSave();
          }}
          className="rounded bg-brand-15383f px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {saving ? "Saving…" : changed ? "Use on the whole site" : "This is the site's theme"}
        </button>
        {changed && (
          <button type="button" onClick={() => onChange(saved)} className="text-sm underline">
            Back to the site's theme
          </button>
        )}
      </div>
    </aside>
  );
}

function ColorInput({ label, help, value, onPick }: { label: string; help: string; value: string; onPick: (hex: string) => void }) {
  return (
    <Field label={label}>
      <label className="flex items-center gap-2">
        <input type="color" value={value} onChange={(event) => onPick(event.target.value)} className="h-9 w-12 cursor-pointer rounded border border-brand-9db5b9" />
        <span className="text-xs">{help}</span>
      </label>
    </Field>
  );
}

function FontField({ label, value, onChange, sample }: { label: string; value: FontKey; onChange: (value: FontKey) => void; sample: string }) {
  return (
    <div className="grid gap-1">
      <SelectField label={label} value={value} options={FONTS.map((f) => ({ value: f.key, label: f.label }))} onChange={onChange} />
      <p className="text-lg" style={{ fontFamily: fontStack(value) }}>{sample}</p>
    </div>
  );
}
