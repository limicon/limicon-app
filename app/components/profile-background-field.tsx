import { useState } from "react";

import { FieldError } from "~/components/admin-ui";
import { ImageUploadField } from "~/components/image-upload-field";
import {
  backgroundKind,
  backgroundStyle,
  GRADIENT_PRESETS,
  SOLID_PRESETS,
  type BackgroundKind,
  type ProfileBackground,
} from "~/lib/profile-background";

const KINDS: { kind: BackgroundKind; label: string }[] = [
  { kind: "none", label: "None" },
  { kind: "photo", label: "Photo" },
  { kind: "color", label: "Solid color" },
  { kind: "gradient", label: "Gradient" },
];

const swatch = "block size-9 rounded-full border-2 border-white shadow ring-2 ring-transparent peer-checked:ring-[#15383F] peer-focus-visible:ring-[#15383F] dark:border-[#0F2226] dark:peer-checked:ring-white dark:peer-focus-visible:ring-white";

/**
 * The editor's choice of banner for the top of the profile: none, an uploaded photo, a solid color
 * or a gradient, with suggested colors and a picker for any other. A preview shows the colors as
 * they'll look; the photo shows in its own upload preview.
 */
export function ProfileBackgroundField({ initial, error }: { initial: ProfileBackground; error?: string }) {
  const [kind, setKind] = useState<BackgroundKind>(() => backgroundKind(initial));
  const startColors = initial && "colors" in initial ? initial.colors : null;
  const [solid, setSolid] = useState(startColors?.length === 1 ? startColors[0] : SOLID_PRESETS[0]!);
  const [gradient, setGradient] = useState<[string, string]>(
    startColors?.length === 2 ? [startColors[0], startColors[1]!] : GRADIENT_PRESETS[0]!,
  );
  const colors = kind === "gradient" ? gradient : [solid, solid];

  return (
    <div className="grid gap-4">
      <div role="radiogroup" aria-label="Background" className="flex flex-wrap gap-x-5 gap-y-2">
        {KINDS.map((option) => (
          <label key={option.kind} className="flex items-center gap-2">
            <input type="radio" name="backgroundKind" value={option.kind} checked={kind === option.kind}
              onChange={() => setKind(option.kind)} className="size-4" />
            {option.label}
          </label>
        ))}
      </div>

      {/* Kept in the form while hidden, so switching to colors and back doesn't lose the photo. */}
      <div hidden={kind !== "photo"}>
        <ImageUploadField
          name="backgroundPhotoKey"
          initialKey={initial && "photoKey" in initial ? initial.photoKey : null}
          label="Your profile background"
          endpoint="/upload/photo"
          uploadLabel="Upload a photo"
          help="PNG, JPEG, GIF or WebP, up to 10 MB. A wide photo, about 1600 × 500, looks best; it's trimmed to fit the banner."
          previewClassName="h-32 w-full max-w-xl"
        />
      </div>

      {(kind === "color" || kind === "gradient") && (
        <>
          <input type="hidden" name="backgroundColor1" value={colors[0]} />
          <input type="hidden" name="backgroundColor2" value={colors[1]} />
          <div aria-hidden="true" className="h-24 w-full max-w-xl rounded border border-[#C9DADC] dark:border-[#24363B]"
            style={backgroundStyle(kind === "gradient" ? { colors: gradient } : { colors: [solid] })} />
          <fieldset>
            <legend className="text-sm font-semibold">Suggestions</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {kind === "color"
                ? SOLID_PRESETS.map((preset) => (
                    <label key={preset} title={preset} className="cursor-pointer">
                      <input type="radio" name="backgroundPreset" checked={solid === preset} onChange={() => setSolid(preset)}
                        aria-label={`Color ${preset}`} className="peer sr-only" />
                      <span className={swatch} style={{ backgroundColor: preset }} />
                    </label>
                  ))
                : GRADIENT_PRESETS.map((preset) => (
                    <label key={preset.join()} title={preset.join(" to ")} className="cursor-pointer">
                      <input type="radio" name="backgroundPreset" checked={gradient[0] === preset[0] && gradient[1] === preset[1]}
                        onChange={() => setGradient(preset)} aria-label={`Gradient from ${preset[0]} to ${preset[1]}`} className="peer sr-only" />
                      <span className={swatch} style={backgroundStyle({ colors: preset })} />
                    </label>
                  ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-5">
            {kind === "color" ? (
              <label className="flex items-center gap-2">
                <input type="color" value={solid} onChange={(event) => setSolid(event.target.value)} className="h-9 w-14 cursor-pointer" />
                Pick any color
              </label>
            ) : (
              <>
                <label className="flex items-center gap-2">
                  <input type="color" value={gradient[0]} onChange={(event) => setGradient([event.target.value, gradient[1]])} className="h-9 w-14 cursor-pointer" />
                  First color
                </label>
                <label className="flex items-center gap-2">
                  <input type="color" value={gradient[1]} onChange={(event) => setGradient([gradient[0], event.target.value])} className="h-9 w-14 cursor-pointer" />
                  Second color
                </label>
              </>
            )}
          </div>
        </>
      )}
      <FieldError id="background-error" message={error} />
    </div>
  );
}
