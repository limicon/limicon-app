import type { CSSProperties } from "react";

import { ColorField, Field, NumberField, SelectField, SliderField, Toggle } from "~/components/editor-controls";
import {
  CHROMA_MAX,
  colorCss,
  FONTS,
  fontStack,
  hueAndChroma,
  PRESETS,
  RADII,
  BUTTON_STYLES,
  DEFAULT_BUTTONS,
  DEFAULT_TEXT,
  TEXT_STYLES,
  textStyleFont,
  themeColorHex,
  themeVars,
  type ButtonStyle,
  type ButtonStyleKey,
  type FontKey,
  type SiteTheme,
  type TextStyle,
  type TextStyleKey,
} from "~/lib/site-theme";

/**
 * The page editor's Theme panel: pick a ready-made theme or set the colors, fonts, text styles
 * (size, weight, spacing, color of titles, headings and paragraphs) and the buttons' looks by hand. The page behind it shows the theme straight away; "Use on the whole site"
 * saves it for every page and the Members area; the console takes only its fonts.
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
    <aside aria-label="Theme" data-chrome className="fixed top-0 right-0 bottom-0 z-[96] flex font-sans w-80 flex-col border-l border-brand-9db5b9 bg-white text-brand-15383f shadow-2xl">
      <div className="flex items-center justify-between border-b border-brand-c9dadc px-4 py-3">
        <h2 className="text-lg font-semibold">Theme</h2>
        <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm underline">Close</button>
      </div>
      <div className="grid flex-1 content-start gap-5 overflow-y-auto p-4">
        <p className="text-sm">
          The theme sets the colors and fonts of these pages and the Members area, and the console's fonts. Try one here; nothing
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

        <details className="grid gap-3">
          <summary className="cursor-pointer font-semibold">Text styles</summary>
          <p className="mt-2 text-xs">How the page title, headings, subheadings and paragraphs look in every section but free layouts, whose text boxes are styled one by one.</p>
          {TEXT_STYLES.map(({ key, label, sample }) => (
            <TextStyleFields
              key={key}
              label={label}
              sample={sample}
              theme={theme}
              value={theme.text[key]}
              onChange={(patch) => custom({ text: { ...theme.text, [key]: { ...theme.text[key], ...patch } } as Record<TextStyleKey, TextStyle> })}
              onReset={() => custom({ text: { ...theme.text, [key]: DEFAULT_TEXT[key] } })}
            />
          ))}
        </details>

        <details className="grid gap-3">
          <summary className="cursor-pointer font-semibold">Buttons</summary>
          <p className="mt-2 text-xs">The buttons in buttons sections and the event's Get a ticket button. On the dock at night, buttons keep their gold and glass look.</p>
          {BUTTON_STYLES.map(({ key, label }) => (
            <ButtonStyleFields
              key={key}
              label={label}
              styleKey={key}
              theme={theme}
              value={theme.buttons[key]}
              onChange={(patch) => custom({ buttons: { ...theme.buttons, [key]: { ...theme.buttons[key], ...patch } } as Record<ButtonStyleKey, ButtonStyle> })}
              onReset={() => custom({ buttons: { ...theme.buttons, [key]: DEFAULT_BUTTONS[key] } })}
            />
          ))}
        </details>
      </div>
      <div className="grid gap-2 border-t border-brand-c9dadc p-4">
        <button
          type="button"
          disabled={!changed || saving}
          onClick={() => {
            if (confirm("Use this theme on the whole site? Every page and the Members area change straight away.")) onSave();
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

const WEIGHT_OPTIONS = [300, 400, 500, 600, 700, 800].map((w) => ({
  value: String(w),
  label: { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold" }[w]!,
}));
const TEXT_FONT_OPTIONS = [
  { value: "heading", label: "The headings font" },
  { value: "body", label: "The text font" },
  ...FONTS.map((f) => ({ value: f.key, label: f.label })),
];

function TextStyleFields({ label, sample, theme, value, onChange, onReset }: {
  label: string;
  sample: string;
  theme: SiteTheme;
  value: TextStyle;
  onChange: (patch: Partial<TextStyle>) => void;
  onReset: () => void;
}) {
  return (
    <fieldset className="mt-3 grid gap-2 rounded border border-brand-e2e8e9 p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <p
        className="truncate"
        style={{
          ...(themeVars(theme) as CSSProperties),
          fontFamily: textStyleFont(value.font),
          fontSize: Math.min(value.size, 32),
          fontWeight: value.weight,
          lineHeight: value.lineHeight,
          letterSpacing: `${value.letterSpacing / 100}em`,
          textTransform: value.uppercase ? "uppercase" : "none",
          fontStyle: value.italic ? "italic" : "normal",
          color: colorCss(value.color),
        }}
      >
        {sample}
      </p>
      <SelectField label="Font" value={value.font} options={TEXT_FONT_OPTIONS as { value: TextStyle["font"]; label: string }[]} onChange={(font) => onChange({ font })} />
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Size" value={value.size} min={8} max={160} suffix="px" onChange={(size) => onChange({ size })} />
        <SelectField label="Weight" value={String(value.weight)} options={WEIGHT_OPTIONS} onChange={(w) => onChange({ weight: Number(w) })} />
        <NumberField label="Line height" value={value.lineHeight} min={0.8} max={3} step={0.05} onChange={(lineHeight) => onChange({ lineHeight })} />
        <NumberField label="Spacing" value={value.letterSpacing} min={-10} max={50} suffix="%" onChange={(letterSpacing) => onChange({ letterSpacing })} />
      </div>
      <ColorField label="Color (None: the section's own)" value={value.color} allowNone onChange={(color) => onChange({ color })} />
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Toggle label="Capitals" checked={value.uppercase} onChange={(uppercase) => onChange({ uppercase })} />
        <Toggle label="Italic" checked={value.italic} onChange={(italic) => onChange({ italic })} />
      </div>
      <button type="button" onClick={onReset} className="justify-self-start text-xs underline">Back to the usual {label.toLowerCase()}</button>
    </fieldset>
  );
}

function ButtonStyleFields({ label, styleKey, theme, value, onChange, onReset }: {
  label: string;
  styleKey: ButtonStyleKey;
  theme: SiteTheme;
  value: ButtonStyle;
  onChange: (patch: Partial<ButtonStyle>) => void;
  onReset: () => void;
}) {
  return (
    <fieldset className="mt-3 grid gap-2 rounded border border-brand-e2e8e9 p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <div className="rounded bg-brand-f4f7f7 p-3 text-brand-15383f" style={themeVars(theme) as CSSProperties}>
        <span className={`site-btn ${styleKey === "primary" ? "site-btn-1" : "site-btn-2"}`}>{styleKey === "primary" ? "Get a ticket" : "Learn more"}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ColorField label="Fill" value={value.fill} allowNone onChange={(fill) => onChange({ fill })} />
        <ColorField label="Fill on hover" value={value.hoverFill} allowNone onChange={(hoverFill) => onChange({ hoverFill })} />
        <ColorField label="Words" value={value.text} allowNone onChange={(text) => onChange({ text })} />
        <ColorField label="Border" value={value.border} allowNone onChange={(border) => onChange({ border })} />
        <NumberField label="Border width" value={value.borderWidth} min={0} max={12} suffix="px" onChange={(borderWidth) => onChange({ borderWidth })} />
        <NumberField label="Corners" value={value.radius ?? -1} min={-1} max={999} suffix="px" onChange={(r) => onChange({ radius: r < 0 ? null : r })} />
        <NumberField label="Side padding" value={value.padX} min={0} max={80} suffix="px" onChange={(padX) => onChange({ padX })} />
        <NumberField label="Top padding" value={value.padY} min={0} max={40} suffix="px" onChange={(padY) => onChange({ padY })} />
        <NumberField label="Text size" value={value.size} min={10} max={40} suffix="px" onChange={(size) => onChange({ size })} />
        <SelectField label="Weight" value={String(value.weight)} options={WEIGHT_OPTIONS} onChange={(w) => onChange({ weight: Number(w) })} />
        <NumberField label="Spacing" value={value.letterSpacing} min={-10} max={50} suffix="%" onChange={(letterSpacing) => onChange({ letterSpacing })} />
      </div>
      <p className="text-xs">Corners of −1 follow the theme's button corners. Words and borders of None take the section's own text color.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Toggle label="Capitals" checked={value.uppercase} onChange={(uppercase) => onChange({ uppercase })} />
        <Toggle label="Shadow" checked={value.shadow} onChange={(shadow) => onChange({ shadow })} />
      </div>
      <button type="button" onClick={onReset} className="justify-self-start text-xs underline">Back to the usual {label.toLowerCase()}</button>
    </fieldset>
  );
}
