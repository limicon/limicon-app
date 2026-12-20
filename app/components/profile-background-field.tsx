import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { FieldError } from "~/components/admin-ui";
import { ImageUploadField } from "~/components/image-upload-field";
import {
  BANNER_CLASS,
  backgroundKind,
  backgroundStyle,
  CENTERED,
  coverOverflow,
  dragPosition,
  GRADIENT_PRESETS,
  SOLID_PRESETS,
  type BackgroundKind,
  type PhotoPosition,
  type ProfileBackground,
} from "~/lib/profile-background";
import { mediaUrl } from "~/lib/media";

const KINDS: { kind: BackgroundKind; label: string }[] = [
  { kind: "none", label: "None" },
  { kind: "photo", label: "Photo" },
  { kind: "color", label: "Solid color" },
  { kind: "gradient", label: "Gradient" },
];

const swatch = "block size-9 rounded-full border-2 border-white shadow ring-2 ring-transparent peer-checked:ring-brand-15383f peer-focus-visible:ring-brand-15383f dark:border-brand-0f2226 dark:peer-checked:ring-white dark:peer-focus-visible:ring-white";

/**
 * The editor's choice of banner for the top of the profile: none, an uploaded photo, a solid color
 * or a gradient, with suggested colors and a picker for any other. The preview is the banner as
 * it will look; members drag a photo in it to choose which part shows.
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
          help="PNG, JPEG, GIF or WebP, up to 10 MB. A wide photo, about 1500 × 500, fits best. Drag it to choose which part shows."
          renderPreview={(key) => (
            <DraggableBanner key={key} photoKey={key}
              initial={initial && "photoKey" in initial && initial.photoKey === key ? initial.position : CENTERED} />
          )}
        />
      </div>

      {(kind === "color" || kind === "gradient") && (
        <>
          <input type="hidden" name="backgroundColor1" value={colors[0]} />
          <input type="hidden" name="backgroundColor2" value={colors[1]} />
          <div aria-hidden="true" className={`${BANNER_CLASS} border border-brand-c9dadc dark:border-brand-24363b`}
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

const STEP = 5;

/**
 * The photo in the banner's shape, dragged with a mouse, finger or the arrow keys to choose which
 * part shows. A photo the banner's shape already fits has nothing trimmed, so it doesn't move.
 */
function DraggableBanner({ photoKey, initial }: { photoKey: string; initial: PhotoPosition }) {
  const [position, setPosition] = useState(initial);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: PhotoPosition } | null>(null);

  useEffect(() => {
    const image = new Image();
    image.onload = () => setNatural({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = mediaUrl(photoKey);
  }, [photoKey]);

  const overflow = () => {
    const rect = frame.current?.getBoundingClientRect();
    return natural && rect ? coverOverflow(natural, rect) : { x: 0, y: 0 };
  };
  const room = natural ? overflow() : { x: 0, y: 0 };
  const movable = room.x > 0.5 || room.y > 0.5;

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!movable) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, from: position };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start) setPosition(dragPosition(start.from, event.clientX - start.x, event.clientY - start.y, overflow()));
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    // The arrow moves the view the way it points, which shows more of that side of the photo.
    setPosition((p) => ({
      x: room.x > 0.5 ? Math.min(100, Math.max(0, p.x + move[0])) : p.x,
      y: room.y > 0.5 ? Math.min(100, Math.max(0, p.y + move[1])) : p.y,
    }));
  }

  return (
    <div className="grid gap-2">
      <input type="hidden" name="backgroundPhotoX" value={position.x} />
      <input type="hidden" name="backgroundPhotoY" value={position.y} />
      <div
        ref={frame}
        role={movable ? "slider" : "img"}
        tabIndex={movable ? 0 : undefined}
        aria-label={movable ? "Your profile background. Drag it, or use the arrow keys, to choose which part shows." : "Your profile background"}
        aria-valuetext={movable ? `${position.x}% across, ${position.y}% down` : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
        className={`${BANNER_CLASS} touch-none border border-brand-c9dadc select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-15383f dark:border-brand-24363b dark:focus-visible:outline-white ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={backgroundStyle({ photoKey, position })}
      />
      {movable && <p className="text-sm opacity-80">Drag the photo to choose which part shows.</p>}
    </div>
  );
}
