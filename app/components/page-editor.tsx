import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useFetcher, useNavigation, useRouteLoaderData, useSubmit } from "react-router";

import { dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { CanvasEditor, ElementInspector, type Selection } from "~/components/canvas-editor";
import { BackgroundFields, EffectField, Toggle } from "~/components/editor-controls";
import { ImageUploadField } from "~/components/image-upload-field";
import { RichTextEditor } from "~/components/rich-text-editor";
import { DockScene } from "~/components/dock-scene";
import { ON_PAPER, SectionBody, SectionShell } from "~/components/site-sections";
import { ThemePanel } from "~/components/theme-panel";
import { usePopover } from "~/components/use-popover";
import { addElement, duplicate as duplicateElement } from "~/lib/canvas";
import type { EventDetails } from "~/lib/event.server";
import { DOCK_PHOTO, SIGN_BOARD } from "~/lib/dock";
import { canRedo, canUndo, preview, record, redo, settle, startHistory, undo, type History } from "~/lib/history";
import {
  BOTTLE_MESSAGE_MAX,
  BOTTLE_TITLE_MAX,
  BUTTONS_MAX,
  canJoinAbove,
  SIGN_MAX,
  STEP_TEXT_MAX,
  STEP_TITLE_MAX,
  STEPS_MAX,
  DESIGN_WIDTH,
  DEVICES,
  MENU_LABEL_MAX,
  newId,
  newSection,
  SECTION_KINDS,
  SECTIONS_MAX,
  slugFromTitle,
  TITLE_MAX,
  type CanvasElement,
  type Device,
  type PageErrors,
  type PageMeta,
  type Section,
  type SectionType,
} from "~/lib/site-pages";
import { DEFAULT_THEME, themeVars, type SiteTheme } from "~/lib/site-theme";

/** The editor's document: the page's settings and its sections. */
export type PageDoc = { meta: PageMeta; sections: Section[] };

/**
 * How a change joins the undo history: as a step, as part of a drag or a burst of typing, or
 * not at all, for what the editor works out itself (a text box's height).
 */
export type ChangeMode = "record" | "preview" | "silent";

/**
 * Builds a page from sections, laid out as the page will look. Sections can be added anywhere,
 * moved, copied and removed; free-layout sections take text boxes, images, buttons and shapes
 * placed anywhere (canvas-editor.tsx). Every change can be undone, and the work is saved as a
 * draft as it goes, so only Publish shows it to visitors. The device buttons show and arrange the
 * page as tablets and phones see it; the Theme panel tries out colors and fonts for the whole site.
 */
export function PageEditor({
  meta,
  sections: initialSections,
  draft,
  isHome,
  isNew = false,
  event,
  errors = {},
  cancelHref,
}: {
  meta: PageMeta;
  sections: Section[];
  /** Unpublished changes an editor left, which the editor opens on. */
  draft?: { meta: PageMeta; sections: Section[]; savedAt: string | Date; savedBy: string | null } | null;
  isHome: boolean;
  isNew?: boolean;
  event: EventDetails | null;
  errors?: PageErrors;
  cancelHref: string;
}) {
  const busy = useNavigation().state !== "idle";
  const submit = useSubmit();
  const [history, setHistory] = useState<History<PageDoc>>(() =>
    startHistory(draft ? { meta: draft.meta, sections: draft.sections } : { meta, sections: initialSections }),
  );
  // Bumped when undo or redo replaces the document, so text editors start again from it.
  const [revision, setRevision] = useState(0);
  const doc = history.present;
  const [device, setDevice] = useState<Device>("desktop");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [previewing, setPreviewing] = useState(false);
  // Times show in the editor's own time zone, which the server doesn't know.
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => setInBrowser(true), []);

  // --- Changes and history ---------------------------------------------------------------------
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const change = useCallback((next: (doc: PageDoc) => PageDoc, mode: ChangeMode = "record") => {
    setHistory((h) =>
      mode === "record" ? record(h, next(h.present)) : mode === "preview" ? preview(h, next(h.present)) : { ...h, present: next(h.present) },
    );
  }, []);
  const endGesture = useCallback(() => setHistory((h) => settle(h)), []);
  /** Typing becomes one undo step once it pauses. */
  const typed = useCallback((next: (doc: PageDoc) => PageDoc) => {
    change(next, "preview");
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(endGesture, 800);
  }, [change, endGesture]);
  const setSection = useCallback((id: string, next: (s: Section) => Section, mode: ChangeMode = "record") =>
    change((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? next(s) : s)) }), mode), [change]);
  const setMeta = (patch: Partial<PageMeta>) => typed((d) => ({ ...d, meta: { ...d.meta, ...patch } }));
  const doUndo = useCallback(() => {
    setHistory((h) => undo(h));
    setRevision((r) => r + 1);
  }, []);
  const doRedo = useCallback(() => {
    setHistory((h) => redo(h));
    setRevision((r) => r + 1);
  }, []);

  // --- Autosave --------------------------------------------------------------------------------
  const draftSaver = useFetcher<{ draftSavedAt: string | null }>();
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(draft ? new Date(draft.savedAt) : null);
  const [pendingSave, setPendingSave] = useState(false);
  const firstDoc = useRef(doc);
  useEffect(() => {
    if (isNew || doc === firstDoc.current) return;
    setPendingSave(true);
    const timer = setTimeout(() => {
      void draftSaver.submit({ intent: "save-draft", page: JSON.stringify(doc) }, { method: "post" });
      setPendingSave(false);
    }, 1500);
    return () => clearTimeout(timer);
    // The fetcher's identity changes as it works; only a new document starts a save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, isNew]);
  useEffect(() => {
    if (draftSaver.data?.draftSavedAt) setDraftSavedAt(new Date(draftSaver.data.draftSavedAt));
  }, [draftSaver.data]);
  const unsaved = pendingSave || draftSaver.state !== "idle";
  useEffect(() => {
    if (!unsaved && !isNew) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (isNew && doc === firstDoc.current) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, isNew, doc]);

  const publish = () => {
    clearTimeout(settleTimer.current);
    submit({ intent: "save-page", page: JSON.stringify(doc) }, { method: "post" });
  };

  // --- Theme -----------------------------------------------------------------------------------
  const savedTheme = useRouteLoaderData<{ theme: SiteTheme }>("root")?.theme ?? DEFAULT_THEME;
  const [theme, setTheme] = useState<SiteTheme>(savedTheme);
  const [themeOpen, setThemeOpen] = useState(false);
  // "Change the site's colors and fonts" on the console's Website page opens the editor on the Theme panel.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("panel") === "theme") setThemeOpen(true);
  }, []);
  const themeSaver = useFetcher();
  useEffect(() => setTheme(savedTheme), [savedTheme]);

  // --- Keyboard --------------------------------------------------------------------------------
  const clipboard = useRef<CanvasElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [contenteditable=true]");
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z" && !typing) {
        event.preventDefault();
        if (event.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (mod && event.key.toLowerCase() === "y" && !typing) {
        event.preventDefault();
        doRedo();
        return;
      }
      if (typing || !selection?.elementId) return;
      const { sectionId, elementId } = selection;
      const section = doc.sections.find((s) => s.id === sectionId);
      if (section?.type !== "canvas") return;
      const element = section.elements.find((e) => e.id === elementId);
      if (!element) return;
      if (event.key === "Escape") setSelection({ sectionId });
      else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        setSection(sectionId, (s) => (s.type === "canvas" ? { ...s, elements: s.elements.filter((e) => e.id !== elementId) } : s));
        setSelection({ sectionId });
      } else if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        const copy = duplicateElement(element);
        setSection(sectionId, (s) => (s.type === "canvas" ? addElement(s, copy) : s));
        setSelection({ sectionId, elementId: copy.id });
      } else if (mod && event.key.toLowerCase() === "c") {
        clipboard.current = structuredClone(element);
      } else if (mod && event.key.toLowerCase() === "v" && clipboard.current) {
        event.preventDefault();
        const copy = duplicateElement(clipboard.current);
        setSection(sectionId, (s) => (s.type === "canvas" ? addElement(s, copy) : s));
        setSelection({ sectionId, elementId: copy.id });
      } else if (event.key.startsWith("Arrow")) {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("canvas-nudge", { detail: { key: event.key, by: event.shiftKey ? 10 : 1 } }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, doc, doUndo, doRedo, setSection]);

  // --- Sections --------------------------------------------------------------------------------
  const add = (index: number, type: SectionType) => {
    const section = newSection(type, newId());
    change((d) => ({ ...d, sections: [...d.sections.slice(0, index), section, ...d.sections.slice(index)] }));
    setAdding(null);
    setSelection({ sectionId: section.id });
  };
  const move = (index: number, by: -1 | 1) =>
    change((d) => {
      const next = [...d.sections];
      const [s] = next.splice(index, 1);
      next.splice(index + by, 0, s!);
      return { ...d, sections: next };
    });
  const copySection = (index: number) =>
    change((d) => {
      const copy = { ...structuredClone(d.sections[index]!), id: newId() };
      if (copy.type === "canvas") copy.elements = copy.elements.map((e) => ({ ...e, id: newId() }));
      return { ...d, sections: [...d.sections.slice(0, index + 1), copy, ...d.sections.slice(index + 1)] };
    });
  const sectionErrors = errors.section ?? {};
  const selectedSection = selection ? doc.sections.find((s) => s.id === selection.sectionId) : undefined;
  const selectedElement =
    selectedSection?.type === "canvas" && selection?.elementId ? selectedSection.elements.find((e) => e.id === selection.elementId) : undefined;

  const frameWidth = device === "desktop" ? undefined : DESIGN_WIDTH[device];

  return (
    <div className="pb-24" onPointerDown={(event) => {
      // A click outside every section lets go of what was selected.
      if (!(event.target as HTMLElement).closest("[data-section], aside, [data-keep-selection]")) setSelection(null);
    }}>
      {/* Top bar */}
      <div data-keep-selection className="sticky top-0 z-40 border-b border-brand-c9dadc bg-[#FFF8E1] px-4 py-2 text-brand-15383f shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto min-w-0 font-semibold">
            <span className="truncate">Editing {isNew ? "a new page" : `“${doc.meta.title || meta.title}”`}</span>
            <span className="ml-2 text-sm font-normal" role="status">
              {isNew ? "Publish once to start saving as you go." : unsaved ? "Saving draft…" : draftSavedAt ? `Draft saved${inBrowser ? ` ${draftSavedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}. Visitors see it once you publish.` : "No unpublished changes."}
            </span>
          </p>
          <div role="group" aria-label="Show the page as on" className="flex overflow-hidden rounded border border-brand-9db5b9 bg-white">
            {DEVICES.map((d) => (
              <button
                key={d.key}
                type="button"
                aria-pressed={device === d.key}
                onClick={() => setDevice(d.key)}
                className={`px-3 py-1.5 text-sm ${device === d.key ? "bg-brand-15383f text-white" : ""}`}
              >
                {d.key === "desktop" ? "🖥" : d.key === "tablet" ? "▭" : "📱"} {d.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={doUndo} disabled={!canUndo(history)} title="Undo (⌘Z)" className={`${secondaryButton} bg-white disabled:opacity-40`}>↶ Undo</button>
          <button type="button" onClick={doRedo} disabled={!canRedo(history)} title="Redo (⇧⌘Z)" className={`${secondaryButton} bg-white disabled:opacity-40`}>↷ Redo</button>
          <button type="button" aria-pressed={themeOpen} onClick={() => { setThemeOpen(!themeOpen); setSelection(null); }} className={`${secondaryButton} bg-white`}>🎨 Theme</button>
          <button type="button" aria-pressed={previewing} onClick={() => { setPreviewing(!previewing); setSelection(null); }} className={`${secondaryButton} bg-white`}>
            {previewing ? "✎ Back to editing" : "👁 Preview"}
          </button>
          {draftSavedAt && !isNew && (
            <button
              type="button"
              onClick={() => confirm("Throw away every change since the page was last published? This can't be undone.") && submit({ intent: "discard-draft" }, { method: "post" })}
              className={`${dangerButton} bg-white`}
            >
              Discard changes
            </button>
          )}
          <button type="button" disabled={busy} onClick={publish} className={primaryButton}>{busy ? "Publishing…" : "Publish"}</button>
          <Link to={cancelHref} className={`${secondaryButton} bg-white`}>Close</Link>
        </div>
        {draft && !isNew && history.past.length === 0 && (
          <p className="mt-1 text-sm">
            This opened on unpublished changes{draft.savedBy ? ` ${draft.savedBy} made` : ""}. Publish them, keep working, or discard them.
          </p>
        )}
      </div>

      {Object.keys(errors).length > 0 && (
        <p role="alert" className="mx-auto mt-4 max-w-5xl rounded border border-[#B3261E] bg-white p-3 font-medium text-[#B3261E]">
          {errors.sections ?? "Some things need fixing before this can be published. They're marked below."}
        </p>
      )}

      {!previewing && (
        <PageSettings meta={doc.meta} isHome={isHome} isNew={isNew} errors={errors} slugTouched={slugTouched} onSlugTouched={() => setSlugTouched(true)} onChange={setMeta} />
      )}

      {/* The page, drawn in the theme being tried out, at the width of the device chosen. */}
      <div className="mt-4 overflow-x-auto">
        <div
          className={`mx-auto bg-white font-sans text-gray-900 ${device === "desktop" ? "min-w-[1024px]" : "shadow-[0_0_0_1px_#c9dadc,0_8px_30px_rgb(0_0_0/0.12)]"}`}
          style={{ ...(themeVars(theme) as CSSProperties), fontFamily: "var(--font-body)", width: frameWidth }}
        >
          {!previewing && <Adder index={0} adding={adding} setAdding={setAdding} add={add} full={doc.sections.length >= SECTIONS_MAX} />}
          {doc.sections.map((section, index) => (
            <div key={section.id} data-section>
              <div className={previewing ? "" : `relative ${selection?.sectionId === section.id ? "outline-2 outline-offset-[-2px] outline-brand-2e6b78" : "outline-1 outline-offset-[-1px] outline-brand-2e6b78/30 outline-dashed"}`}>
                {!previewing && (
                  <SectionToolbar
                    section={section}
                    index={index}
                    count={doc.sections.length}
                    canJoin={canJoinAbove(doc.sections, index)}
                    onSelect={() => setSelection({ sectionId: section.id })}
                    onMove={(by) => move(index, by)}
                    onCopy={() => copySection(index)}
                    onRemove={() => change((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== section.id) }))}
                    onChange={(next) => setSection(section.id, next)}
                  />
                )}
                <EditableSection
                  key={`${section.id}-${revision}`}
                  section={section}
                  event={event}
                  device={device}
                  previewing={previewing}
                  selection={selection?.sectionId === section.id ? selection : null}
                  onSelect={setSelection}
                  onChange={(next, mode) => setSection(section.id, next, mode)}
                  onTyped={(next) => typed((d) => ({ ...d, sections: d.sections.map((s) => (s.id === section.id ? next(s) : s)) }))}
                  onGestureEnd={endGesture}
                />
                {sectionErrors[section.id] && (
                  <p role="alert" className="mx-auto max-w-5xl px-4 pb-4 font-medium text-[#B3261E]">{sectionErrors[section.id]}</p>
                )}
              </div>
              {!previewing && <Adder index={index + 1} adding={adding} setAdding={setAdding} add={add} full={doc.sections.length >= SECTIONS_MAX} />}
            </div>
          ))}
          {doc.sections.length === 0 && <p className="mx-auto max-w-5xl px-4 py-6 text-center opacity-80">This page is empty. Add a section to start.</p>}
        </div>
      </div>

      {themeOpen && (
        <ThemePanel
          theme={theme}
          saved={savedTheme}
          onChange={setTheme}
          saving={themeSaver.state !== "idle"}
          onSave={() => void themeSaver.submit({ intent: "save-theme", theme: JSON.stringify(theme) }, { method: "post" })}
          onClose={() => setThemeOpen(false)}
        />
      )}
      {!themeOpen && !previewing && selectedSection?.type === "canvas" && selectedElement && (
        <ElementInspector
          key={`${selectedElement.id}-${revision}`}
          section={selectedSection}
          element={selectedElement}
          device={device}
          onChange={(next, mode) => setSection(selectedSection.id, (s) => (s.type === "canvas" ? next(s) : s), mode)}
          onGestureEnd={endGesture}
          onSelect={setSelection}
          onClose={() => setSelection({ sectionId: selectedSection.id })}
        />
      )}
    </div>
  );
}

function PageSettings({ meta, isHome, isNew, errors, slugTouched, onSlugTouched, onChange }: {
  meta: PageMeta;
  isHome: boolean;
  isNew: boolean;
  errors: PageErrors;
  slugTouched: boolean;
  onSlugTouched: () => void;
  onChange: (patch: Partial<PageMeta>) => void;
}) {
  return (
    <details open={isNew || Boolean(errors.title || errors.slug || errors.menuLabel)} className="mx-auto mt-4 max-w-5xl rounded-lg border border-brand-c9dadc bg-white p-4 text-brand-15383f">
      <summary className="cursor-pointer font-semibold">Page settings</summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="page-title" className="block text-sm font-medium">Title</label>
          <input
            id="page-title"
            maxLength={TITLE_MAX}
            value={meta.title}
            onChange={(event) => onChange({ title: event.target.value, ...(slugTouched || isHome ? {} : { slug: slugFromTitle(event.target.value) }) })}
            className={`${inputClass} mt-1`}
            {...(errors.title ? { "aria-invalid": true, "aria-describedby": "page-title-error" } : {})}
          />
          <FieldError id="page-title-error" message={errors.title} />
        </div>
        {!isHome && (
          <div>
            <label htmlFor="page-slug" className="block text-sm font-medium">Address</label>
            <div className="mt-1 flex items-center gap-1">
              <span className="opacity-70">/</span>
              <input
                id="page-slug"
                value={meta.slug}
                onChange={(event) => {
                  onSlugTouched();
                  onChange({ slug: event.target.value.toLowerCase() });
                }}
                className={inputClass}
                {...(errors.slug ? { "aria-invalid": true, "aria-describedby": "page-slug-error" } : {})}
              />
            </div>
            <FieldError id="page-slug-error" message={errors.slug} />
          </div>
        )}
        {!isHome && (
          <>
            <div>
              <label htmlFor="page-menu" className="block text-sm font-medium">Name in the menu <span className="font-normal">(optional)</span></label>
              <input id="page-menu" maxLength={MENU_LABEL_MAX} value={meta.menuLabel} onChange={(event) => onChange({ menuLabel: event.target.value })} placeholder="The title" className={`${inputClass} mt-1`} />
              <FieldError id="page-menu-error" message={errors.menuLabel} />
            </div>
            <div className="grid content-end gap-2">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={meta.inMenu} onChange={(event) => onChange({ inMenu: event.target.checked })} className="size-4" />
                Show in the site menu
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={meta.published} onChange={(event) => onChange({ published: event.target.checked })} className="size-4" />
                Published: anyone can see this page once you publish
              </label>
            </div>
          </>
        )}
        {isHome && <p className="text-sm opacity-80 sm:self-end">The front page is always published, at the site's main address.</p>}
      </div>
    </details>
  );
}

function Adder({ index, adding, setAdding, add, full }: {
  index: number;
  adding: number | null;
  setAdding: (index: number | null) => void;
  add: (index: number, type: SectionType) => void;
  full: boolean;
}) {
  return adding === index ? (
    <div data-keep-selection className="mx-auto my-3 max-w-5xl rounded-lg border-2 border-dashed border-brand-2e6b78 bg-white p-4 text-brand-15383f">
      <p className="mb-3 font-semibold">Add a section</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {SECTION_KINDS.map((k) => (
          <button key={k.type} type="button" onClick={() => add(index, k.type)} className="rounded border border-brand-c9dadc p-3 text-left hover:border-brand-15383f">
            <span className="block font-semibold">{k.label}</span>
            <span className="block text-sm opacity-80">{k.help}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setAdding(null)} className="mt-3 text-sm underline">Cancel</button>
    </div>
  ) : (
    <div className="relative mx-auto flex max-w-5xl justify-center py-1">
      <button
        type="button"
        disabled={full}
        onClick={() => setAdding(index)}
        className="rounded-full border border-dashed border-brand-2e6b78 bg-white px-3 py-1 text-sm font-semibold text-brand-15383f hover:bg-brand-e6f5f6"
      >
        + Add section
      </button>
    </div>
  );
}

function SectionToolbar({ section, index, count, canJoin, onSelect, onMove, onCopy, onRemove, onChange }: {
  section: Section;
  index: number;
  count: number;
  /** Whether this section and the one above are both on paper, so they can share it. */
  canJoin: boolean;
  onSelect: () => void;
  onMove: (by: -1 | 1) => void;
  onCopy: () => void;
  onRemove: () => void;
  onChange: (next: (s: Section) => Section) => void;
}) {
  const kind = SECTION_KINDS.find((k) => k.type === section.type)!;
  const look = usePopover<HTMLDivElement>();
  return (
    <div className="relative z-20 flex flex-wrap items-center gap-2 bg-brand-2e6b78 px-3 py-1.5 font-sans text-sm text-white" onPointerDown={onSelect}>
      <span className="mr-auto font-semibold">{kind.label}</span>
      <div ref={look.box} className="relative">
        <button ref={look.button} type="button" aria-expanded={look.open} onClick={() => look.setOpen(!look.open)} className="rounded px-2 py-0.5 hover:bg-white/20">
          Background and effect ▾
        </button>
        {look.open && (
          <div className="absolute top-full right-0 z-50 mt-1 grid w-72 gap-3 rounded border border-brand-9db5b9 bg-white p-3 text-brand-15383f shadow-xl">
            <BackgroundFields idPrefix={section.id} value={section.background} onChange={(background) => onChange((s) => ({ ...s, background }))} />
            <EffectField label="As it scrolls into view" value={section.effect} onChange={(effect) => onChange((s) => ({ ...s, effect }))} />
            {canJoin && (
              <Toggle
                label="On the same paper as the section above"
                checked={!!section.joinAbove}
                onChange={(join) => onChange(({ joinAbove: _, ...s }) => (join ? { ...s, joinAbove: true } : s) as Section)}
              />
            )}
          </div>
        )}
      </div>
      <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move this ${kind.label.toLowerCase()} section up`} className="rounded px-2 hover:bg-white/20 disabled:opacity-40">↑</button>
      <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move this ${kind.label.toLowerCase()} section down`} className="rounded px-2 hover:bg-white/20 disabled:opacity-40">↓</button>
      <button type="button" onClick={onCopy} className="rounded px-2 hover:bg-white/20">Copy</button>
      <button type="button" onClick={() => confirm(`Remove this ${kind.label.toLowerCase()} section? Undo brings it back.`) && onRemove()} className="rounded px-2 font-semibold hover:bg-white/20">Remove</button>
    </div>
  );
}

/** A section's content, edited where it will appear. */
function EditableSection({ section, event, device, previewing, selection, onSelect, onChange, onTyped, onGestureEnd }: {
  section: Section;
  event: EventDetails | null;
  device: Device;
  previewing: boolean;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  onChange: (next: (s: Section) => Section, mode?: ChangeMode) => void;
  onTyped: (next: (s: Section) => Section) => void;
  onGestureEnd: () => void;
}) {
  const shell = (children: React.ReactNode) => (
    <SectionShell background={section.background} canvas={section.type === "canvas"} paper={ON_PAPER.has(section.type)}>{children}</SectionShell>
  );
  if (section.type === "dock") return previewing ? <DockScene section={section} /> : <DockEditor section={section} onTyped={onTyped} />;
  if (previewing) return shell(<SectionBody section={section} event={event} signedIn />);
  const id = section.id;
  switch (section.type) {
    case "steps": {
      const setStep = (i: number, patch: Partial<{ title: string; text: string }>) =>
        onTyped((s) => (s.type === "steps" ? { ...s, steps: s.steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : s));
      return shell(
        <div className="grid gap-3">
          <label className="block">
            <span className="sr-only">Heading</span>
            <input value={section.heading} maxLength={TITLE_MAX} placeholder="Heading" onChange={(e) => onTyped((s) => (s.type === "steps" ? { ...s, heading: e.target.value } : s))} className={`${onPaperInput} text-center font-[family-name:var(--lc-display)] text-2xl`} />
          </label>
          <div className={section.layout === "columns" ? "grid gap-3 md:grid-cols-2 xl:grid-cols-4" : "grid gap-3"}>
            {section.steps.map((step, i) => (
              <div key={i} className="grid content-start gap-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-[family-name:var(--lc-display)] text-2xl text-[#8a5a22]" aria-hidden>{i + 1}</span>
                  <input aria-label={`Step ${i + 1} title`} value={step.title} maxLength={STEP_TITLE_MAX} placeholder="Title" onChange={(e) => setStep(i, { title: e.target.value })} className={`${onPaperInput} font-semibold`} />
                  <button type="button" onClick={() => onChange((s) => (s.type === "steps" ? { ...s, steps: s.steps.filter((_, j) => j !== i) } : s))} aria-label={`Remove step ${i + 1}`} className="rounded px-2 text-[#8a2a1a] hover:bg-black/10">×</button>
                </div>
                <textarea aria-label={`Step ${i + 1} words`} value={step.text} maxLength={STEP_TEXT_MAX} rows={5} onChange={(e) => setStep(i, { text: e.target.value })} className={onPaperInput} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <button type="button" disabled={section.steps.length >= STEPS_MAX} onClick={() => onChange((s) => (s.type === "steps" ? { ...s, steps: [...s.steps, { title: "", text: "" }] } : s))} className={`${secondaryButton} bg-white/70`}>+ Add step</button>
            <SmallSelect id={`layout-${id}`} label="Steps" value={section.layout} options={[{ value: "columns", label: "Side by side" }, { value: "list", label: "One under another" }]} onChange={(layout) => onChange((s) => (s.type === "steps" ? { ...s, layout: layout as "columns" } : s))} />
            <p className="text-[#5b4220]">{plainTextHelp}</p>
          </div>
        </div>,
      );
    }
    case "canvas":
      return shell(
        <CanvasEditor
          section={section}
          device={device}
          selection={selection}
          onSelect={onSelect}
          onChange={(next, mode) => onChange((s) => (s.type === "canvas" ? next(s) : s), mode)}
          onTyped={(next) => onTyped((s) => (s.type === "canvas" ? next(s) : s))}
          onGestureEnd={onGestureEnd}
        />,
      );
    case "event":
      return shell(
        <>
          <div className="pointer-events-none opacity-90">
            <SectionBody section={section} event={event} signedIn />
          </div>
          <p className="mx-auto mt-4 max-w-3xl rounded bg-[#FFF8E1] p-3 text-sm text-[#3A3214]">
            The event's image, name, teaser, dates and About come from the{" "}
            <Link to="/admin/settings" className="underline">Settings page</Link> in the admin console.
          </p>
        </>,
      );
    case "text":
      return shell(
        <div className="max-w-3xl text-brand-15383f">
          <RichTextEditor initial={section.doc} label="Text" onChange={(doc) => onTyped((s) => ({ ...s, doc }))} />
        </div>,
      );
    case "image":
      return shell(
        <div className="mx-auto grid max-w-3xl gap-3 text-brand-15383f">
          <ImageUploadField name={`imageKey-${id}`} initialKey={section.imageKey} label={section.alt || "The image"} onUploaded={(imageKey) => onChange((s) => ({ ...s, imageKey }))} />
          <SmallInput id={`alt-${id}`} label="Describe the image, for people who can't see it" value={section.alt} onChange={(alt) => onTyped((s) => ({ ...s, alt }))} />
          <SmallInput id={`caption-${id}`} label="Caption (optional)" value={section.caption} onChange={(caption) => onTyped((s) => ({ ...s, caption }))} />
          <SmallSelect id={`size-${id}`} label="Width" value={section.size} options={[{ value: "medium", label: "Medium" }, { value: "full", label: "Full width" }]} onChange={(size) => onChange((s) => ({ ...s, size: size as "medium" }))} />
        </div>,
      );
    case "imageText":
      return shell(
        <div className="grid gap-6 text-brand-15383f md:grid-cols-2">
          <div className="grid content-start gap-3">
            <ImageUploadField name={`imageKey-${id}`} initialKey={section.imageKey} label={section.alt || "The image"} onUploaded={(imageKey) => onChange((s) => ({ ...s, imageKey }))} />
            <SmallInput id={`alt-${id}`} label="Describe the image" value={section.alt} onChange={(alt) => onTyped((s) => ({ ...s, alt }))} />
            <SmallSelect id={`side-${id}`} label="Image on the" value={section.imageSide} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} onChange={(imageSide) => onChange((s) => ({ ...s, imageSide: imageSide as "left" }))} />
          </div>
          <RichTextEditor initial={section.doc} label="Text beside the image" onChange={(doc) => onTyped((s) => ({ ...s, doc }))} />
        </div>,
      );
    case "columns":
      return shell(
        <>
          <div className="mb-3 flex items-center gap-2 text-sm">
            <span>Columns:</span>
            {[2, 3].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={section.columns.length === n}
                onClick={() => onChange((s) => (s.type === "columns" ? { ...s, columns: Array.from({ length: n }, (_, i) => s.columns[i] ?? null) } : s))}
                className={`rounded border px-2 py-0.5 ${section.columns.length === n ? "bg-brand-15383f text-warm-f3e6d7" : ""}`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className={`grid gap-4 text-brand-15383f ${section.columns.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            {section.columns.map((column, i) => (
              <RichTextEditor
                key={i}
                initial={column}
                label={`Column ${i + 1}`}
                onChange={(doc) => onTyped((s) => (s.type === "columns" ? { ...s, columns: s.columns.map((c, j) => (j === i ? doc : c)) } : s))}
              />
            ))}
          </div>
        </>,
      );
    case "buttons":
      return shell(
        <div className="grid gap-3">
          {section.buttons.map((b, i) => {
            const set = (patch: Partial<typeof b>) => onTyped((s) => (s.type === "buttons" ? { ...s, buttons: s.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : s));
            return (
              <div key={i} className="grid items-end gap-2 rounded bg-white/90 p-3 text-brand-15383f sm:grid-cols-[1fr_1.5fr_auto_auto]">
                <SmallInput id={`btn-label-${id}-${i}`} label={`Button ${i + 1} text`} value={b.label} onChange={(label) => set({ label })} />
                <SmallInput id={`btn-href-${id}-${i}`} label="Links to" value={b.href} placeholder="/tickets or https://…" onChange={(href) => set({ href })} />
                <SmallSelect id={`btn-style-${id}-${i}`} label="Style" value={b.style} options={[{ value: "primary", label: "Filled" }, { value: "secondary", label: "Outline" }]} onChange={(style) => set({ style: style as "primary" })} />
                <button type="button" onClick={() => onChange((s) => (s.type === "buttons" ? { ...s, buttons: s.buttons.filter((_, j) => j !== i) } : s))} className={dangerButton}>Remove</button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              disabled={section.buttons.length >= BUTTONS_MAX}
              onClick={() => onChange((s) => (s.type === "buttons" ? { ...s, buttons: [...s.buttons, { label: "", href: "", style: "primary" }] } : s))}
              className={`${secondaryButton} bg-white text-brand-15383f`}
            >
              + Add button
            </button>
            <div className="text-brand-15383f">
              <SmallSelect id={`align-${id}`} label="Line up" value={section.align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }]} onChange={(align) => onChange((s) => ({ ...s, align: align as "left" }))} />
            </div>
          </div>
        </div>,
      );
  }
}

const onPaperInput = "w-full rounded border border-dashed border-[#8a5a22]/50 bg-white/40 px-2 py-1 text-[#3b2a14] placeholder:text-[#7a5a2c]/70 focus:bg-white/70 focus:outline-2 focus:outline-[#8a5a22]";
const plainTextHelp = "A blank line starts a new paragraph. Start a line with “- ” for a bullet.";
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/**
 * The dock, edited where its words appear: the sign's words in a text box on the photo's sign,
 * and each bottle's title and message on paper below. Preview shows the dock as visitors see it.
 */
function DockEditor({ section, onTyped }: {
  section: Extract<Section, { type: "dock" }>;
  onTyped: (next: (s: Section) => Section) => void;
}) {
  const set = (next: (s: Extract<Section, { type: "dock" }>) => Extract<Section, { type: "dock" }>) =>
    onTyped((s) => (s.type === "dock" ? next(s) : s));
  return (
    <div className="bg-[#050817] px-4 pt-4 pb-6 font-[family-name:var(--lc-body)] text-white">
      <div
        className="relative mx-auto max-w-5xl overflow-hidden rounded"
        style={{ aspectRatio: `${DOCK_PHOTO.w} / ${DOCK_PHOTO.h}`, background: `linear-gradient(rgb(1 3 8 / 0.35), rgb(1 3 8 / 0.35)), url(${DOCK_PHOTO.src}) center / cover` }}
      >
        <label
          className="absolute flex flex-col"
          style={{ left: pct(SIGN_BOARD[0] + 40, DOCK_PHOTO.w), top: pct(SIGN_BOARD[1] + 40, DOCK_PHOTO.h), width: pct(SIGN_BOARD[2] - 80, DOCK_PHOTO.w), height: pct(SIGN_BOARD[3] - 80, DOCK_PHOTO.h) }}
        >
          <span className="sr-only">The sign's words</span>
          <textarea
            value={section.sign}
            maxLength={SIGN_MAX}
            onChange={(e) => set((s) => ({ ...s, sign: e.target.value }))}
            className="h-full w-full resize-none rounded border border-dashed border-[#5b3a12]/60 bg-[#fff8e8]/45 p-2 text-center text-[15px] leading-snug text-[#33230f] focus:bg-[#fff8e8]/80 focus:outline-2 focus:outline-[#ffd27a]"
          />
        </label>
      </div>
      <p className="mx-auto mt-2 max-w-5xl text-sm opacity-85">
        The sign's words. {plainTextHelp} The last paragraph is set a little larger, like a signature. On small screens the words shrink to fit and then scroll, so the layout never breaks.
      </p>
      <h3 className="mx-auto mt-5 max-w-5xl font-[family-name:var(--lc-display)] text-xl">The messages in the bottles</h3>
      <div className="mx-auto mt-2 grid max-w-5xl gap-4 md:grid-cols-3">
        {section.bottles.map((bottle, i) => (
          <div key={i} className="grid content-start gap-2 rounded bg-[#f3e4c4] p-3 text-[#3b2a14] shadow-lg">
            <label className="text-sm font-semibold">
              Bottle {i + 1}, {["the left", "the middle", "the right"][i]} one: its question
              <input value={bottle.title} maxLength={BOTTLE_TITLE_MAX} onChange={(e) => set((s) => ({ ...s, bottles: s.bottles.map((b, j) => (j === i ? { ...b, title: e.target.value } : b)) }))} className={`${onPaperInput} mt-1 font-[family-name:var(--lc-display)] text-lg font-normal`} />
            </label>
            <label className="text-sm font-semibold">
              Its message
              <textarea value={bottle.message} maxLength={BOTTLE_MESSAGE_MAX} rows={9} onChange={(e) => set((s) => ({ ...s, bottles: s.bottles.map((b, j) => (j === i ? { ...b, message: e.target.value } : b)) }))} className={`${onPaperInput} mt-1 font-normal`} />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

function SmallInput({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <input id={id} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1 text-brand-15383f`} />
    </div>
  );
}

function SmallSelect({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1 text-brand-15383f`}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}
