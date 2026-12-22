/**
 * The small controls the page editor's panels are made of: colors (the theme's or any), numbers,
 * choices, and a section's background. Each is controlled: it shows `value` and reports changes.
 */
import { useId, useState, type ReactNode } from "react";

import { ImageUploadField } from "~/components/image-upload-field";
import { usePopover } from "~/components/use-popover";
import { BACKGROUND_KINDS, EFFECTS, type Background, type BackgroundKind, type Effect } from "~/lib/site-pages";
import { colorCss, THEME_COLORS, type ColorRef } from "~/lib/site-theme";

export const fieldClass = "w-full rounded-lg border border-brand-9db5b9 bg-white px-2 py-1 text-sm text-brand-15383f";
const labelClass = "block text-xs font-semibold tracking-wide text-brand-3a5359 uppercase";

export function Field({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className={labelClass}>{label}</label>
      {children}
    </div>
  );
}

export function NumberField({ label, value, onChange, min, max, step = 1, suffix }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}) {
  const id = useId();
  // What's being typed, kept as it is until the box is left: the first digit of a number is often
  // too small on its own, and an empty box is on its way to a new number.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field label={label} htmlFor={id}>
      <div className="flex items-center gap-1">
        <input
          id={id}
          type="number"
          value={typed ?? (Number.isFinite(value) ? value : "")}
          min={min}
          max={max}
          step={step}
          onChange={(event) => {
            setTyped(event.target.value);
            const n = Number(event.target.value);
            if (event.target.value !== "" && n >= min && n <= max) onChange(n);
          }}
          onBlur={() => {
            const n = Number(typed || NaN);
            if (n < min || n > max) onChange(Math.min(max, Math.max(min, n)));
            setTyped(null);
          }}
          className={fieldClass}
        />
        {suffix && <span className="text-xs text-brand-3a5359">{suffix}</span>}
      </div>
    </Field>
  );
}

export function SliderField({ label, value, onChange, min, max, step = 1, suffix = "" }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}) {
  const id = useId();
  return (
    <Field label={`${label}: ${value}${suffix}`} htmlFor={id}>
      <input id={id} type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} className="w-full accent-brand-2e6b78" />
    </Field>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)} className={fieldClass}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </Field>
  );
}

export function TextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <input id={id} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={fieldClass} />
    </Field>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 accent-brand-2e6b78" />
      {label}
    </label>
  );
}

/**
 * A color: one of the theme's, which changes with the theme, or any color picked by hand.
 * `allowNone` adds "None", for fills and borders.
 */
export function ColorField({ label, value, onChange, allowNone = false }: {
  label: string;
  value: ColorRef | null;
  onChange: (value: ColorRef | null) => void;
  allowNone?: boolean;
}) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const custom = value?.startsWith("#") ? value : "#336699";
  const name = value === null ? "None" : value.startsWith("theme:") ? THEME_COLORS.find((c) => `theme:${c.key}` === value)?.label : value;
  return (
    <Field label={label}>
      <div ref={box} className="relative">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${fieldClass} flex items-center gap-2 text-left`}
        >
          <Swatch color={value} />
          <span className="truncate">{name}</span>
        </button>
        {open && (
          <div className="absolute top-full left-0 z-50 mt-1 w-60 rounded-lg border border-brand-9db5b9 bg-white p-3 text-brand-15383f shadow-lg">
            <p className={labelClass}>Theme colors</p>
            <p className="mb-2 text-xs text-brand-3a5359">These change when the theme does.</p>
            <div className="grid grid-cols-5 gap-1.5">
              {THEME_COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  aria-pressed={value === `theme:${c.key}`}
                  onClick={() => {
                    onChange(`theme:${c.key}`);
                    setOpen(false);
                  }}
                  className={`size-9 rounded-lg border ${value === `theme:${c.key}` ? "ring-2 ring-brand-2e6b78 ring-offset-1" : "border-brand-c9dadc"}`}
                  style={{ background: colorCss(`theme:${c.key}`) }}
                />
              ))}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="color" value={custom} onChange={(event) => onChange(event.target.value as ColorRef)} className="h-8 w-10 cursor-pointer" />
              Any other color
            </label>
            {allowNone && (
              <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="mt-2 text-sm underline">
                None
              </button>
            )}
          </div>
        )}
      </div>
    </Field>
  );
}

export function Swatch({ color }: { color: ColorRef | null }) {
  return (
    <span
      aria-hidden
      className="inline-block size-5 shrink-0 rounded-lg border border-black/20"
      style={color ? { background: colorCss(color) } : { background: "repeating-linear-gradient(45deg, #fff 0 4px, #e2e8e9 4px 8px)" }}
    />
  );
}

export function EffectField({ label = "Entrance effect", value, onChange }: { label?: string; value: Effect; onChange: (value: Effect) => void }) {
  return <SelectField label={label} value={value} options={EFFECTS} onChange={onChange} />;
}

/** The starting values for each kind of background, so switching kinds shows something at once. */
function backgroundOfKind(kind: BackgroundKind, from: Background): Background {
  const ink = "ink" in from ? from.ink : "dark";
  switch (kind) {
    case "plain":
    case "tint":
    case "dark":
    case "night":
      return { kind };
    case "color":
      return { kind, color: "theme:soft", ink };
    case "gradient":
      return { kind, from: "theme:deep", to: "theme:main", angle: 135, ink: "light" };
    case "image":
      return { kind, imageKey: null, overlay: "theme:night", overlayOpacity: 30, fixed: false, ink: "light" };
  }
}

/** A section's background: a starting style, a color, a gradient or a photo. */
export function BackgroundFields({ value, onChange, idPrefix }: { value: Background; onChange: (value: Background) => void; idPrefix: string }) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Kind of background">
        {BACKGROUND_KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            aria-pressed={value.kind === k.value}
            onClick={() => onChange(backgroundOfKind(k.value, value))}
            className={`rounded-lg border px-2 py-1 text-sm ${value.kind === k.value ? "border-brand-15383f bg-brand-15383f text-white" : "border-brand-9db5b9 bg-white"}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      {value.kind === "color" && <ColorField label="Color" value={value.color} onChange={(color) => color && onChange({ ...value, color })} />}
      {value.kind === "gradient" && (
        <>
          <ColorField label="From" value={value.from} onChange={(from) => from && onChange({ ...value, from })} />
          <ColorField label="To" value={value.to} onChange={(to) => to && onChange({ ...value, to })} />
          <SliderField label="Direction" value={value.angle} min={0} max={360} step={15} suffix="°" onChange={(angle) => onChange({ ...value, angle })} />
        </>
      )}
      {value.kind === "image" && (
        <>
          <ImageUploadField
            key={value.imageKey ?? "none"}
            name={`${idPrefix}-background-photo`}
            initialKey={value.imageKey}
            label="The background photo"
            help="A large photo, about 2400 × 1400, looks best."
            previewClassName="max-h-32 w-full object-cover"
            onUploaded={(imageKey) => onChange({ ...value, imageKey })}
          />
          <ColorField label="Shade over the photo" value={value.overlay} onChange={(overlay) => overlay && onChange({ ...value, overlay })} />
          <SliderField label="Shade strength" value={value.overlayOpacity} min={0} max={90} step={5} suffix="%" onChange={(overlayOpacity) => onChange({ ...value, overlayOpacity })} />
          <Toggle label="Photo stays still as the page scrolls (parallax)" checked={value.fixed} onChange={(fixed) => onChange({ ...value, fixed })} />
        </>
      )}
      {"ink" in value && (
        <SelectField
          label="Text on it"
          value={value.ink}
          options={[{ value: "dark", label: "Dark text" }, { value: "light", label: "Light text" }]}
          onChange={(ink) => onChange({ ...value, ink })}
        />
      )}
    </div>
  );
}
