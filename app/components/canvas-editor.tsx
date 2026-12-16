import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import {
  ColorField,
  EffectField,
  NumberField,
  SelectField,
  SliderField,
  TextField,
  Toggle,
} from "~/components/editor-controls";
import { ImageUploadField } from "~/components/image-upload-field";
import { RichTextEditor } from "~/components/rich-text-editor";
import { CanvasStage, ElementContent } from "~/components/site-sections";
import {
  addElement,
  boxFor,
  contentBottom,
  customize,
  duplicate,
  HANDLES,
  heightFor,
  isFlow,
  placeElement,
  resizeBox,
  restack,
  snapBox,
  uncustomize,
  type Guides,
  type Handle,
} from "~/lib/canvas";
import type { RichDoc } from "~/lib/rich-text";
import {
  CANVAS_HEIGHT_MAX,
  DESIGN_WIDTH,
  DEVICES,
  ELEMENTS_MAX,
  newElement,
  newId,
  type Box,
  type CanvasElement,
  type CanvasSection,
  type Device,
  type ElementKind,
  type FontChoice,
} from "~/lib/site-pages";
import { FONTS } from "~/lib/site-theme";

/** What's selected in the page editor: a section, and maybe one element in it. */
export type Selection = { sectionId: string; elementId?: string };

type Mode = "record" | "preview" | "silent";
type SectionChange = (next: (s: CanvasSection) => CanvasSection, mode?: Mode) => void;

const NO_GUIDES: Guides = { x: [], y: [] };
const deviceLabel = (device: Device) => DEVICES.find((d) => d.key === device)!.label.toLowerCase();

const heading = (text: string): RichDoc => ({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] }] });
const paragraph = (text: string): RichDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** What the "Add" buttons put in a section, and how big. */
const ADDABLE: { key: string; label: string; make: (box: (w: number, h: number) => Box) => CanvasElement }[] = [
  { key: "heading", label: "Heading", make: (b) => ({ ...(newElement("text", newId(), b(600, 60)) as Extract<CanvasElement, { kind: "text" }>), doc: heading("A new heading"), size: 40, font: "heading" }) },
  { key: "text", label: "Text", make: (b) => ({ ...(newElement("text", newId(), b(420, 60)) as Extract<CanvasElement, { kind: "text" }>), doc: paragraph("Double-click to write.") }) },
  { key: "image", label: "Image", make: (b) => newElement("image", newId(), b(360, 240)) },
  { key: "button", label: "Button", make: (b) => newElement("button", newId(), b(180, 52)) },
  { key: "box", label: "Box", make: (b) => newElement("shape", newId(), b(260, 160)) },
  { key: "circle", label: "Circle", make: (b) => ({ ...(newElement("shape", newId(), b(160, 160)) as Extract<CanvasElement, { kind: "shape" }>), shape: "ellipse", fill: "theme:light" }) },
  { key: "line", label: "Line", make: (b) => ({ ...(newElement("shape", newId(), b(320, 12)) as Extract<CanvasElement, { kind: "shape" }>), shape: "line", fill: null, stroke: "theme:deep", strokeWidth: 2 }) },
];

/**
 * A free-layout section in the page editor. Click to select, drag to move (snapping to the
 * section's center and other elements' edges; hold Alt to place freely), drag a handle to resize,
 * double-click a text box to write in it. On tablets and phones it shows that device's layout.
 */
export function CanvasEditor({ section, device, selection, onSelect, onChange, onTyped, onGestureEnd }: {
  section: CanvasSection;
  device: Device;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  onChange: SectionChange;
  onTyped: (next: (s: CanvasSection) => CanvasSection) => void;
  onGestureEnd: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [editingText, setEditingText] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const flow = isFlow(section, device);
  const width = DESIGN_WIDTH[device];
  const selectedId = selection?.elementId;
  // How many screen pixels one layout pixel is drawn as.
  const scale = () => (stage.current ? stage.current.getBoundingClientRect().width / width : 1);

  useEffect(() => {
    if (editingText && editingText !== selectedId) setEditingText(null);
  }, [selectedId, editingText]);

  // Text boxes are as tall as their text: measure it, and keep each box's height in step, quietly,
  // so it doesn't become a step to undo.
  const latest = useRef(section);
  latest.current = section;
  useEffect(() => {
    const root = stage.current;
    if (!root || flow || (device === "tablet" && !section.custom.tablet)) return;
    const measure = () => {
      const u = scale();
      const fixes: Record<string, number> = {};
      for (const el of root.querySelectorAll<HTMLElement>(".cv-text[data-id]")) {
        const element = latest.current.elements.find((e) => e.id === el.dataset.id);
        const box = element && boxFor(element, latest.current, device);
        const body = el.querySelector<HTMLElement>(".cv-text-body");
        const rich = el.querySelector<HTMLElement>(".cv-rich");
        if (!element || element.kind !== "text" || !box || !body || !rich) continue;
        const pad = parseFloat(getComputedStyle(body).paddingTop) + parseFloat(getComputedStyle(body).paddingBottom);
        const needed = Math.ceil((rich.offsetHeight + pad) / u);
        if (Math.abs(needed - box.h) >= 2) fixes[element.id] = needed;
      }
      if (!Object.keys(fixes).length) return;
      onChange((s) => {
        let next = s;
        for (const [id, h] of Object.entries(fixes)) {
          const element = next.elements.find((e) => e.id === id);
          const box = element && boxFor(element, next, device);
          if (box) next = placeElement(next, device, id, { ...box, h });
        }
        return next;
      }, "silent");
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const rich of root.querySelectorAll(".cv-text .cv-rich")) observer.observe(rich);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section.elements, device, flow, section.custom.tablet, editingText]);

  // Arrow keys move the selected element (the page editor sends them here).
  useEffect(() => {
    const nudge = (event: Event) => {
      const { key, by } = (event as CustomEvent<{ key: string; by: number }>).detail;
      if (!selectedId || flow) return;
      onChange((s) => {
        const ready = device === "tablet" && !s.custom.tablet ? customize(s, "tablet") : s;
        const element = ready.elements.find((e) => e.id === selectedId);
        const box = element && boxFor(element, ready, device);
        if (!box) return s;
        const dx = key === "ArrowLeft" ? -by : key === "ArrowRight" ? by : 0;
        const dy = key === "ArrowUp" ? -by : key === "ArrowDown" ? by : 0;
        return placeElement(ready, device, selectedId, { ...box, x: box.x + dx, y: Math.max(0, box.y + dy) });
      });
    };
    window.addEventListener("canvas-nudge", nudge);
    return () => window.removeEventListener("canvas-nudge", nudge);
  }, [selectedId, flow, device, onChange]);

  /** Moves an element, or resizes it from `handle`, following the pointer. */
  function drag(event: ReactPointerEvent, element: CanvasElement, handle?: Handle) {
    if (event.button !== 0 || flow || editingText === element.id) return;
    event.stopPropagation();
    event.preventDefault();
    onSelect({ sectionId: section.id, elementId: element.id });
    const start = device === "tablet" && !section.custom.tablet ? customize(section, "tablet") : section;
    const startBox = boxFor(element, start, device)!;
    const others = start.elements.filter((o) => o.id !== element.id && !o.hide[device]).map((o) => boxFor(o, start, device)!);
    const u = scale();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - from.x) / u;
      const dy = (ev.clientY - from.y) / u;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      let box: Box;
      if (handle) {
        // Pictures and circles keep their shape from a corner unless Shift is held; other things the other way round.
        const proportional = element.kind === "image" || (element.kind === "shape" && element.shape === "ellipse");
        box = resizeBox(startBox, handle, dx, dy, proportional !== ev.shiftKey);
      } else {
        box = { ...startBox, x: Math.round(startBox.x + dx), y: Math.round(startBox.y + dy) };
        if (!ev.altKey) {
          const snapped = snapBox(box, others, width, 6 / u);
          box = snapped.box;
          setGuides(snapped.guides);
        }
      }
      box = { ...box, y: Math.max(0, box.y) };
      onChange(() => placeElement(start, device, element.id, box), "preview");
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      setGuides(NO_GUIDES);
      if (moved) onGestureEnd();
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  }

  /** Drags the bottom of the section to make it taller or shorter. */
  function dragHeight(event: ReactPointerEvent) {
    if (flow) return;
    event.stopPropagation();
    event.preventDefault();
    const start = device === "tablet" && !section.custom.tablet ? customize(section, "tablet") : section;
    const startHeight = heightFor(start, device)!;
    const lowest = contentBottom(start.elements.map((e) => boxFor(e, start, device)!));
    const u = scale();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const fromY = event.clientY;
    const onMove = (ev: PointerEvent) => {
      const h = Math.round(Math.min(CANVAS_HEIGHT_MAX, Math.max(lowest + 8, 40, startHeight + (ev.clientY - fromY) / u)));
      onChange(() => ({ ...start, height: { ...start.height, [device]: h } }), "preview");
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      onGestureEnd();
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
  }

  function add(make: (typeof ADDABLE)[number]["make"]) {
    const count = section.elements.length;
    const element = make((w, h) => ({ x: Math.round((DESIGN_WIDTH.desktop - w) / 2), y: 40 + 24 * (count % 6), w, h }));
    onChange((s) => addElement(s, element));
    onSelect({ sectionId: section.id, elementId: element.id });
    if (element.kind === "text") setEditingText(element.id);
  }

  /** Turns the stacked phone layout into one admins arrange, keeping where things are now. */
  function arrangePhones() {
    const root = stage.current;
    if (!root) return;
    const u = scale();
    const origin = root.getBoundingClientRect();
    const boxes: Record<string, Box> = {};
    for (const el of root.querySelectorAll<HTMLElement>(".cv-el[data-id]")) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      boxes[el.dataset.id!] = { x: Math.round((r.left - origin.left) / u), y: Math.round((r.top - origin.top) / u), w: Math.round(r.width / u), h: Math.round(r.height / u) };
    }
    onChange((s) => customize(s, "mobile", { boxes, height: origin.height / u }));
  }

  const notice = (() => {
    if (device === "tablet") {
      return section.custom.tablet
        ? { text: "Tablets have their own layout for this section.", action: "Match the desktop layout again", run: () => onChange((s) => uncustomize(s, "tablet")) }
        : { text: "Tablets show the desktop layout, scaled to fit. Moving anything here gives tablets their own layout.", action: null, run: null };
    }
    if (device === "mobile") {
      return section.custom.mobile
        ? { text: "Phones have their own layout for this section.", action: "Stack things automatically again", run: () => onChange((s) => uncustomize(s, "mobile")) }
        : { text: "Phones show these one under another, top to bottom, without boxes and circles. Select something to style it for phones.", action: "Arrange freely for phones", run: arrangePhones };
    }
    return null;
  })();

  return (
    <div className="relative font-sans">
      {/* Floats over the section's top left, so the layout below it never moves. */}
      <div data-chrome data-keep-selection className="lc-cv-add" onPointerDown={(event) => event.stopPropagation()}>
        <span className="mr-1 font-semibold">+ Add</span>
        {ADDABLE.map((a) => (
          <button key={a.key} type="button" disabled={section.elements.length >= ELEMENTS_MAX} onClick={() => add(a.make)} className="lc-ed-btn">
            {a.label}
          </button>
        ))}
      </div>
      {notice && (
        <p data-chrome data-keep-selection className="lc-cv-notice" onPointerDown={(event) => event.stopPropagation()}>
          {notice.text}
          {notice.action && <button type="button" onClick={notice.run!} className="ml-2 font-semibold underline">{notice.action}</button>}
        </p>
      )}
      <div
        onPointerDown={(event) => {
          if (!(event.target as HTMLElement).closest(".cv-el")) onSelect({ sectionId: section.id });
        }}
      >
        <CanvasStage
          section={section}
          editing={{
            device,
            stageRef: stage,
            wrap: (element, content) => {
              const selected = element.id === selectedId;
              const writing = editingText === element.id && element.kind === "text";
              const handles = element.kind === "text" || (element.kind === "shape" && element.shape === "line") ? (["e", "w"] as const) : HANDLES;
              return (
                <div
                  className={`relative h-full min-h-[inherit] w-full ${selected ? "outline-2 outline-brand-2e6b78" : "hover:outline-1 hover:outline-brand-2e6b78/60"} ${flow || writing ? "" : "cursor-move"} ${writing ? "z-30" : ""}`}
                  onPointerDown={(event) => (flow ? onSelect({ sectionId: section.id, elementId: element.id }) : drag(event, element))}
                  onDoubleClick={() => element.kind === "text" && setEditingText(element.id)}
                >
                  {writing ? (
                    <ElementContent element={element}>
                      <RichTextEditor
                        inline
                        autoFocus
                        initial={element.doc}
                        label="Text box"
                        onChange={(doc) => onTyped((s) => ({ ...s, elements: s.elements.map((e) => (e.id === element.id && e.kind === "text" ? { ...e, doc } : e)) }))}
                      />
                    </ElementContent>
                  ) : (
                    <div className="pointer-events-none h-full min-h-[inherit]">{content}</div>
                  )}
                  {selected && !flow && !writing && handles.map((h) => (
                    <span
                      key={h}
                      aria-hidden
                      onPointerDown={(event) => drag(event, element, h)}
                      className="absolute z-20 size-3 rounded-sm border-2 border-brand-2e6b78 bg-white"
                      style={handleStyle(h)}
                    />
                  ))}
                </div>
              );
            },
            children: (
              <>
                {guides.x.map((x) => (
                  <span key={`x${x}`} aria-hidden className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-[#e5484d]" style={{ left: `calc(${x} * var(--u))` }} />
                ))}
                {guides.y.map((y) => (
                  <span key={`y${y}`} aria-hidden className="pointer-events-none absolute right-0 left-0 z-30 h-px bg-[#e5484d]" style={{ top: `calc(${y} * var(--u))` }} />
                ))}
                {!flow && (
                  <span
                    role="separator"
                    aria-label="Drag to change the section's height"
                    title="Drag to change the section's height"
                    onPointerDown={dragHeight}
                    className="absolute bottom-0 left-1/2 z-30 h-2.5 w-16 -translate-x-1/2 translate-y-1/2 cursor-ns-resize rounded-full border border-brand-2e6b78 bg-white"
                  />
                )}
              </>
            ),
          }}
        />
      </div>
    </div>
  );
}

function handleStyle(h: Handle): React.CSSProperties {
  const at = (v: "start" | "mid" | "end") => (v === "start" ? "-6px" : v === "mid" ? "calc(50% - 6px)" : "calc(100% - 6px)");
  const col = h.includes("w") ? "start" : h.includes("e") ? "end" : "mid";
  const row = h.includes("n") ? "start" : h.includes("s") ? "end" : "mid";
  const cursor = { n: "ns", s: "ns", e: "ew", w: "ew", ne: "nesw", sw: "nesw", nw: "nwse", se: "nwse" }[h];
  return { left: at(col), top: at(row), cursor: `${cursor}-resize` };
}

const FONT_OPTIONS: { value: FontChoice; label: string }[] = [
  { value: "heading", label: "The theme's headings font" },
  { value: "body", label: "The theme's text font" },
  ...FONTS.map((f) => ({ value: f.key as FontChoice, label: f.label })),
];
const WEIGHTS = [300, 400, 500, 600, 700, 800].map((w) => ({ value: String(w), label: { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold" }[w]! }));
const KIND_LABEL: Record<ElementKind, string> = { text: "Text box", image: "Image", button: "Button", shape: "Shape" };

/** The panel for the selected element: its look, its effects, and where it sits. */
export function ElementInspector({ section, element, device, onChange, onGestureEnd, onSelect, onClose }: {
  section: CanvasSection;
  element: CanvasElement;
  device: Device;
  onChange: (next: (s: CanvasSection) => CanvasSection, mode?: "record" | "preview") => void;
  onGestureEnd: () => void;
  onSelect: (selection: Selection | null) => void;
  onClose: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Discrete choices are steps of their own; sliders and typing settle into one once they pause. */
  const update = (patch: Partial<CanvasElement>, gradual = false) => {
    onChange((s) => ({ ...s, elements: s.elements.map((e) => (e.id === element.id ? ({ ...e, ...patch } as CanvasElement) : e)) }), gradual ? "preview" : "record");
    if (gradual) {
      clearTimeout(timer.current);
      timer.current = setTimeout(onGestureEnd, 600);
    }
  };
  const flow = isFlow(section, device);
  const box = boxFor(element, section, device);
  const place = (patch: Partial<Box>) =>
    onChange((s) => {
      const ready = device === "tablet" && !s.custom.tablet ? customize(s, "tablet") : s;
      const current = boxFor(element, ready, device);
      return current ? placeElement(ready, device, element.id, { ...current, ...patch }) : s;
    });
  const layer = (to: "forward" | "backward" | "front" | "back") => onChange((s) => ({ ...s, elements: restack(s.elements, element.id, to) }));

  return (
    <aside aria-label={`${KIND_LABEL[element.kind]} settings`} className="fixed top-14 right-0 bottom-0 z-50 flex w-80 flex-col border-l border-brand-9db5b9 bg-white text-brand-15383f shadow-2xl">
      <div className="flex items-center justify-between border-b border-brand-c9dadc px-4 py-2">
        <h2 className="font-semibold">{KIND_LABEL[element.kind]}</h2>
        <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm underline">Done</button>
      </div>
      <div className="grid flex-1 content-start gap-5 overflow-y-auto p-4">
        {element.kind === "text" && (
          <Group title="Text">
            <p className="text-xs">Double-click the box to write in it. Select words to make them bold, a link, or another color.</p>
            <SelectField label="Font" value={element.font} options={FONT_OPTIONS} onChange={(font) => update({ font })} />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Size" value={element.size} min={8} max={200} suffix="px" onChange={(size) => update({ size }, true)} />
              <NumberField label="On phones" value={element.sizeMobile ?? Math.round(element.size <= 20 ? element.size : 20 + (element.size - 20) * 0.55)} min={8} max={120} suffix="px" onChange={(sizeMobile) => update({ sizeMobile }, true)} />
            </div>
            <SelectField label="Weight" value={String(element.weight)} options={WEIGHTS} onChange={(w) => update({ weight: Number(w) })} />
            <ColorField label="Color" value={element.color} onChange={(color) => color && update({ color })} />
            <SliderField label="Line spacing" value={element.lineHeight} min={0.8} max={3} step={0.05} onChange={(lineHeight) => update({ lineHeight }, true)} />
            <SliderField label="Letter spacing" value={element.letterSpacing} min={-10} max={50} onChange={(letterSpacing) => update({ letterSpacing }, true)} />
            <ColorField label="Box color" value={element.fill} allowNone onChange={(fill) => update({ fill })} />
            {element.fill && (
              <div className="grid grid-cols-2 gap-2">
                <NumberField label="Space inside" value={element.padding} min={0} max={120} suffix="px" onChange={(padding) => update({ padding }, true)} />
                <NumberField label="Corners" value={element.radius} min={0} max={500} suffix="px" onChange={(radius) => update({ radius }, true)} />
              </div>
            )}
          </Group>
        )}
        {element.kind === "image" && (
          <Group title="Image">
            <ImageUploadField
              key={element.imageKey ?? "none"}
              name={`image-${element.id}`}
              initialKey={element.imageKey}
              label={element.alt || "The image"}
              previewClassName="max-h-36 w-full object-cover"
              onUploaded={(imageKey) => update({ imageKey })}
            />
            <TextField label="Describe it, for people who can't see it" value={element.alt} onChange={(alt) => update({ alt }, true)} />
            <SelectField label="Fit" value={element.fit} options={[{ value: "cover", label: "Fill the box (may crop)" }, { value: "contain", label: "Show the whole picture" }]} onChange={(fit) => update({ fit })} />
            <NumberField label="Corners" value={element.radius} min={0} max={1000} suffix="px" onChange={(radius) => update({ radius }, true)} />
            <ColorField label="Border" value={element.border} allowNone onChange={(border) => update({ border, borderWidth: border && !element.borderWidth ? 2 : element.borderWidth })} />
            {element.border && <NumberField label="Border width" value={element.borderWidth} min={0} max={40} suffix="px" onChange={(borderWidth) => update({ borderWidth }, true)} />}
          </Group>
        )}
        {element.kind === "button" && (
          <Group title="Button">
            <TextField label="Words on it" value={element.label} onChange={(label) => update({ label }, true)} />
            <LinkField value={element.href} onChange={(href) => update({ href }, true)} />
            <SelectField label="Style" value={element.variant} options={[{ value: "filled", label: "Filled" }, { value: "outline", label: "Outline" }, { value: "text", label: "Just text" }]} onChange={(variant) => update({ variant })} />
            <ColorField label={element.variant === "filled" ? "Button color" : "Color"} value={element.color} onChange={(color) => color && update({ color })} />
            {element.variant === "filled" && <ColorField label="Text color" value={element.textColor} onChange={(textColor) => textColor && update({ textColor })} />}
            <SelectField label="Font" value={element.font} options={FONT_OPTIONS} onChange={(font) => update({ font })} />
            <NumberField label="Text size" value={element.size} min={10} max={60} suffix="px" onChange={(size) => update({ size }, true)} />
            <Toggle label="Corners as the theme has them" checked={element.radius === null} onChange={(theme) => update({ radius: theme ? null : 8 })} />
            {element.radius !== null && <NumberField label="Corners" value={element.radius} min={0} max={999} suffix="px" onChange={(radius) => update({ radius }, true)} />}
          </Group>
        )}
        {element.kind === "shape" && (
          <Group title="Shape">
            <SelectField label="Shape" value={element.shape} options={[{ value: "rect", label: "Box" }, { value: "ellipse", label: "Circle or oval" }, { value: "line", label: "Line" }]} onChange={(shape) => update({ shape })} />
            {element.shape === "line" ? (
              <>
                <ColorField label="Color" value={element.stroke} onChange={(stroke) => update({ stroke })} />
                <NumberField label="Thickness" value={element.strokeWidth} min={1} max={40} suffix="px" onChange={(strokeWidth) => update({ strokeWidth }, true)} />
              </>
            ) : (
              <>
                <ColorField label="Fill" value={element.fill} allowNone onChange={(fill) => update({ fill })} />
                {element.fill && <ColorField label="Fade into (gradient)" value={element.fillTo} allowNone onChange={(fillTo) => update({ fillTo })} />}
                <ColorField label="Border" value={element.stroke} allowNone onChange={(stroke) => update({ stroke, strokeWidth: stroke && !element.strokeWidth ? 2 : element.strokeWidth })} />
                {element.stroke && <NumberField label="Border width" value={element.strokeWidth} min={0} max={40} suffix="px" onChange={(strokeWidth) => update({ strokeWidth }, true)} />}
                {element.shape === "rect" && <NumberField label="Corners" value={element.radius} min={0} max={1000} suffix="px" onChange={(radius) => update({ radius }, true)} />}
              </>
            )}
          </Group>
        )}
        {element.kind !== "button" && (
          <Group title="Link">
            <LinkField value={element.link} optional onChange={(link) => update({ link }, true)} />
          </Group>
        )}
        <Group title="Effects">
          <EffectField value={element.effect} onChange={(effect) => update({ effect })} />
          <SliderField label="See-through" value={100 - element.opacity} min={0} max={100} step={5} suffix="%" onChange={(v) => update({ opacity: 100 - v }, true)} />
          <SliderField label="Turn" value={element.rotate} min={-180} max={180} suffix="°" onChange={(rotate) => update({ rotate }, true)} />
          <Toggle label="Shadow" checked={element.shadow} onChange={(shadow) => update({ shadow })} />
        </Group>
        <Group title={`Position on ${deviceLabel(device)}s`}>
          {flow || !box ? (
            <p className="text-xs">Phones stack everything in order from top to bottom. To place things by hand, choose “Arrange freely for phones” above the section.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="From left" value={box.x} min={-DESIGN_WIDTH[device]} max={DESIGN_WIDTH[device] * 2} onChange={(x) => place({ x })} />
              <NumberField label="From top" value={box.y} min={0} max={CANVAS_HEIGHT_MAX} onChange={(y) => place({ y })} />
              <NumberField label="Width" value={box.w} min={4} max={DESIGN_WIDTH[device] * 2} onChange={(w) => place({ w })} />
              {element.kind !== "text" && <NumberField label="Height" value={box.h} min={1} max={CANVAS_HEIGHT_MAX} onChange={(h) => place({ h })} />}
            </div>
          )}
          <Toggle label={`Hide on ${deviceLabel(device)}s`} checked={element.hide[device]} onChange={(hidden) => update({ hide: { ...element.hide, [device]: hidden } })} />
          <div className="flex flex-wrap gap-1 text-sm">
            <SmallButton onClick={() => layer("front")}>To front</SmallButton>
            <SmallButton onClick={() => layer("forward")}>Forward</SmallButton>
            <SmallButton onClick={() => layer("backward")}>Backward</SmallButton>
            <SmallButton onClick={() => layer("back")}>To back</SmallButton>
          </div>
          <div className="flex flex-wrap gap-2">
            <SmallButton
              onClick={() => {
                const copy = duplicate(element);
                onChange((s) => addElement(s, copy));
                onSelect({ sectionId: section.id, elementId: copy.id });
              }}
            >
              Duplicate (⌘D)
            </SmallButton>
            <SmallButton
              danger
              onClick={() => {
                onChange((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== element.id) }));
                onSelect({ sectionId: section.id });
              }}
            >
              Delete
            </SmallButton>
          </div>
        </Group>
      </div>
    </aside>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="border-b border-brand-e2e8e9 pb-1 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function SmallButton({ children, onClick, danger = false }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`rounded border px-2 py-1 text-sm ${danger ? "border-[#B3261E] text-[#B3261E]" : "border-brand-9db5b9"}`}>
      {children}
    </button>
  );
}

/** A link: a page of this site, a web address or an email address. */
function LinkField({ value, onChange, optional = false }: { value: string; onChange: (value: string) => void; optional?: boolean }) {
  const ok = !value || /^(https?:\/\/|mailto:|\/(?!\/))/i.test(value.trim());
  return (
    <div className="grid gap-1">
      <TextField label={optional ? "Clicking it opens (optional)" : "Links to"} value={value} placeholder="/tickets or https://…" onChange={onChange} />
      {!ok && <p className="text-xs text-[#B3261E]">Start with / for a page of this site, https:// for another site, or mailto: for an email address.</p>}
    </div>
  );
}
