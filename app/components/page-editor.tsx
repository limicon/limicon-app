import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useFetcher, useNavigation, useRouteLoaderData, useSubmit } from "react-router";

import { FieldError, inputClass } from "~/components/admin-ui";
import { CanvasEditor, ElementInspector, type Selection } from "~/components/canvas-editor";
import { DockScene } from "~/components/dock-scene";
import { EditableLine, EditablePlain } from "~/components/edit-in-place";
import { BackgroundFields, EffectField, SelectField, TextField, Toggle } from "~/components/editor-controls";
import { ImageUploadField } from "~/components/image-upload-field";
import { PlainText } from "~/components/plain-text";
import { RichText } from "~/components/rich-text";
import { RichTextEditor } from "~/components/rich-text-editor";
import { SectionBody, siteButtonClass, SiteSections, titleOnPaper } from "~/components/site-sections";
import { ThemePanel } from "~/components/theme-panel";
import { addElement, duplicate as duplicateElement } from "~/lib/canvas";
import type { EventDetails } from "~/lib/event.server";
import { canRedo, canUndo, preview, record, redo, settle, startHistory, undo, type History } from "~/lib/history";
import { mediaUrl } from "~/lib/media";
import type { RichDoc } from "~/lib/rich-text";
import {
  BUTTONS_MAX,
  canJoinAbove,
  DESIGN_WIDTH,
  DEVICES,
  MENU_LABEL_MAX,
  newId,
  newSection,
  pageLook,
  SECTION_KINDS,
  SECTIONS_MAX,
  slugFromTitle,
  STEP_TEXT_MAX,
  STEP_TITLE_MAX,
  STEPS_MAX,
  TITLE_MAX,
  type CanvasElement,
  type Device,
  type PageErrors,
  type PageMeta,
  type Section,
  type SectionType,
} from "~/lib/site-pages";
import { DEFAULT_THEME, themeCss, type SiteTheme } from "~/lib/site-theme";

/** The editor's document: the page's settings and its sections. */
export type PageDoc = { meta: PageMeta; sections: Section[] };

/**
 * How a change joins the undo history: as a step, as part of a drag or a burst of typing, or
 * not at all, for what the editor works out itself (a text box's height).
 */
export type ChangeMode = "record" | "preview" | "silent";

type SectionChange = (next: (s: Section) => Section, mode?: ChangeMode) => void;

/** The side panel showing, if any: a section's settings, the page's, or the theme. */
type Panel = "section" | "page" | "theme" | null;

/**
 * Edits a page the way a site builder does: the page is drawn exactly as visitors see it, by the
 * same code (SiteSections), and every word on it changes right where it is: click a heading, a
 * paragraph, the dock's sign or a bottle's message and type. Nothing shrinks, scrolls or moves to
 * make room: the editor's outlines, section toolbars and "+ Add section" buttons float over the
 * page, its settings open in panels at the side, and its own bar floats at the foot of the screen.
 * Free layouts take text boxes, images, buttons and shapes dragged anywhere (canvas-editor.tsx).
 * Every change can be undone, and the work is saved as a draft as it goes, so only Publish shows
 * it to visitors. The device buttons show the page as tablets and phones see it; the Theme panel
 * tries out colors, fonts, text styles and buttons for the whole site.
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
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const submit = useSubmit();
  const [history, setHistory] = useState<History<PageDoc>>(() =>
    startHistory(draft ? { meta: draft.meta, sections: draft.sections } : { meta, sections: initialSections }),
  );
  // Bumped when undo or redo replaces the document, so text editors start again from it.
  const [revision, setRevision] = useState(0);
  const doc = history.present;
  const [device, setDevice] = useState<Device>("desktop");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [panel, setPanel] = useState<Panel>(isNew || errors.title || errors.slug || errors.menuLabel ? "page" : null);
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
  const typeSection = useCallback((id: string, next: (s: Section) => Section) =>
    typed((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? next(s) : s)) })), [typed]);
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
  /** The document as last sent to the server, or as it opened. */
  const savedDoc = useRef(doc);
  const posting = navigation.formData?.get("intent");
  const leaving = busy && !posting;
  useEffect(() => {
    if (isNew) return;
    if (doc === savedDoc.current) {
      setPendingSave(false);
      return;
    }
    setPendingSave(true);
    // Publishing and discarding both drop the draft, which a save landing after them would bring back.
    if (posting) return;
    const save = () => {
      savedDoc.current = doc;
      void draftSaver.submit({ intent: "save-draft", page: JSON.stringify(doc) }, { method: "post" });
      setPendingSave(false);
    };
    if (leaving) {
      save();
      return;
    }
    const timer = setTimeout(save, 1500);
    return () => clearTimeout(timer);
    // The fetcher's identity changes as it works; only a new document, or leaving, starts a save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, isNew, posting, leaving]);
  // Discarding reopens this same page, so the editor goes back to the published one itself.
  const discarding = useRef(false);
  useEffect(() => {
    if (posting === "discard-draft") discarding.current = true;
    if (busy || !discarding.current) return;
    discarding.current = false;
    clearTimeout(settleTimer.current);
    const published = { meta, sections: initialSections };
    firstDoc.current = savedDoc.current = published;
    setHistory(startHistory(published));
    setRevision((r) => r + 1);
    setDraftSavedAt(null);
    setSelection(null);
  }, [busy, posting, meta, initialSections]);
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
  // "Change the site's colors and fonts" on the console's Website page opens the editor on the Theme panel.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("panel") === "theme") setPanel("theme");
  }, []);
  const themeSaver = useFetcher();
  useEffect(() => setTheme(savedTheme), [savedTheme]);
  const tryingTheme = JSON.stringify(theme) !== JSON.stringify(savedTheme);

  // --- Keyboard --------------------------------------------------------------------------------
  const clipboard = useRef<CanvasElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [contenteditable=true], [contenteditable=plaintext-only]");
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
  const removeSection = (id: string) => {
    change((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== id) }));
    setSelection(null);
    if (panel === "section") setPanel(null);
  };
  const sectionErrors = errors.section ?? {};
  const selectedSection = selection ? doc.sections.find((s) => s.id === selection.sectionId) : undefined;
  const selectedIndex = selectedSection ? doc.sections.indexOf(selectedSection) : -1;
  const selectedElement =
    selectedSection?.type === "canvas" && selection?.elementId ? selectedSection.elements.find((e) => e.id === selection.elementId) : undefined;

  const night = pageLook(doc.sections) === "night";
  const editing = !previewing;
  const pageTitle = editing ? (
    <EditableLine as="h1" className={titleOnPaper(doc.sections) ? undefined : "lc-pub-title"} value={doc.meta.title} onChange={(title) => setMeta({ title, ...(slugTouched || isHome ? {} : { slug: slugFromTitle(title) }) })} label="The page's title" maxLength={TITLE_MAX} />
  ) : (
    doc.meta.title
  );

  const page = (
    <main>
      {/* A page on the night writes its title on its first paper scroll, or else over the photo. */}
      {night && !titleOnPaper(doc.sections) && (
        <div className="lc-night lc-night-pad">{editing ? pageTitle : <h1 className="lc-pub-title">{doc.meta.title}</h1>}</div>
      )}
      {doc.sections.length > 0 ? (
        <SiteSections
          key={revision}
          sections={doc.sections}
          event={event}
          signedIn
          title={night ? pageTitle : undefined}
          editing={editing ? {
            body: (section) => (
              <EditBody
                key={`${section.id}-${revision}`}
                section={section}
                event={event}
                device={device}
                selection={selection?.sectionId === section.id ? selection : null}
                onSelect={setSelection}
                onChange={(next, mode) => setSection(section.id, next, mode)}
                onTyped={(next) => typeSection(section.id, next)}
                onGestureEnd={endGesture}
                onOpenSettings={() => {
                  setSelection({ sectionId: section.id });
                  setPanel("section");
                }}
              />
            ),
            frame: (section, index, content) => (
              <SectionFrame
                section={section}
                index={index}
                count={doc.sections.length}
                selected={selection?.sectionId === section.id}
                error={sectionErrors[section.id]}
                full={doc.sections.length >= SECTIONS_MAX}
                onSelect={() => selection?.sectionId !== section.id && setSelection({ sectionId: section.id })}
                onSettings={() => {
                  setSelection({ sectionId: section.id });
                  setPanel("section");
                }}
                onMove={(by) => move(index, by)}
                onCopy={() => copySection(index)}
                onRemove={() => removeSection(section.id)}
                onAdd={(at) => setAdding(at)}
              >
                {content}
              </SectionFrame>
            ),
          } : undefined}
        />
      ) : (
        <div className="mx-auto grid max-w-5xl place-items-center gap-4 px-4 py-24 text-center">
          <p className="opacity-80">This page is empty.</p>
          <button type="button" onClick={() => setAdding(0)} className="lc-ed-pill">+ Add a section</button>
        </div>
      )}
    </main>
  );

  return (
    <div
      className={editing ? "lc-editing" : ""}
      onPointerDown={(event) => {
        // A click outside every section and panel lets go of what was selected.
        if (!(event.target as HTMLElement).closest("[data-section], aside, [data-keep-selection], .lc-paper")) setSelection(null);
      }}
      onClickCapture={(event) => {
        // While editing, the page's links and buttons don't leave the page; the editor's own do.
        const link = (event.target as HTMLElement).closest("a");
        if (editing && link && !link.closest("[data-chrome]")) event.preventDefault();
      }}
    >
      {/* A theme being tried out covers the saved one, on the menu and footer too. */}
      {tryingTheme && <style>{themeCss(theme)}</style>}

      {device === "desktop" ? (
        page
      ) : (
        <div className="lc-ed-device" style={{ width: DESIGN_WIDTH[device] }}>{page}</div>
      )}

      {Object.keys(errors).length > 0 && (
        <p role="alert" data-chrome className="fixed top-20 left-1/2 z-[95] w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 rounded-lg border border-[#B3261E] bg-white p-3 font-sans font-medium text-[#B3261E] shadow-xl">
          {errors.sections ?? "Some things need fixing before this can be published."}{" "}
          {(errors.title || errors.slug || errors.menuLabel) && (
            <button type="button" className="underline" onClick={() => setPanel("page")}>Open the page settings</button>
          )}
        </p>
      )}

      {/* The editor's own bar, floating at the foot of the screen. */}
      <div data-keep-selection data-chrome className={`lc-ed-bar ${panel || selectedElement ? "lc-ed-bar-side" : ""}`}>
        <span className="min-w-0 truncate px-1">
          <b className="font-semibold">{isNew ? "New page" : doc.meta.title || meta.title}</b>
          <span className="ml-2 opacity-80" role="status">
            {isNew ? "Publish once to start saving as you go." : unsaved ? "Saving…" : draftSavedAt ? `Draft saved${inBrowser ? ` ${draftSavedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}` : "Published"}
          </span>
        </span>
        <span className="lc-ed-sep" />
        <div role="group" aria-label="Show the page as on" className="flex">
          {DEVICES.map((d) => (
            <button key={d.key} type="button" aria-pressed={device === d.key} title={d.label} onClick={() => setDevice(d.key)} className="lc-ed-btn">
              <span aria-hidden>{d.key === "desktop" ? "🖥" : d.key === "tablet" ? "▭" : "📱"}</span>
              <span className="sr-only">{d.label}</span>
            </button>
          ))}
        </div>
        <span className="lc-ed-sep" />
        <button type="button" onClick={doUndo} disabled={!canUndo(history)} title="Undo (⌘Z)" aria-label="Undo" className="lc-ed-btn">↶</button>
        <button type="button" onClick={doRedo} disabled={!canRedo(history)} title="Redo (⇧⌘Z)" aria-label="Redo" className="lc-ed-btn">↷</button>
        <span className="lc-ed-sep" />
        {editing && (
          <button type="button" disabled={doc.sections.length >= SECTIONS_MAX} onClick={() => setAdding(doc.sections.length)} className="lc-ed-btn">+ Add section</button>
        )}
        <button type="button" aria-pressed={panel === "page"} onClick={() => setPanel(panel === "page" ? null : "page")} className="lc-ed-btn">Page</button>
        <button type="button" aria-pressed={panel === "theme"} onClick={() => setPanel(panel === "theme" ? null : "theme")} className="lc-ed-btn">🎨 Theme</button>
        <button type="button" aria-pressed={previewing} onClick={() => { setPreviewing(!previewing); setSelection(null); setPanel(null); }} className="lc-ed-btn">
          {previewing ? "✎ Edit" : "👁 Preview"}
        </button>
        <span className="lc-ed-sep" />
        {draftSavedAt && !isNew && (
          <button
            type="button"
            onClick={() => confirm("Throw away every change since the page was last published? This can't be undone.") && submit({ intent: "discard-draft" }, { method: "post" })}
            className="lc-ed-btn"
          >
            Discard
          </button>
        )}
        <button type="button" disabled={busy} onClick={publish} className="lc-ed-btn lc-ed-primary">{busy ? "Publishing…" : "Publish"}</button>
        <Link to={cancelHref} className="lc-ed-btn" title="Close the editor">✕<span className="sr-only">Close</span></Link>
      </div>
      {draft && !isNew && history.past.length === 0 && (
        <p data-chrome className="fixed bottom-20 left-1/2 z-[95] -translate-x-1/2 rounded-full bg-[#0f2328]/90 px-4 py-1.5 font-sans text-sm text-white shadow-lg">
          This opened on unpublished changes{draft.savedBy ? ` ${draft.savedBy} made` : ""}. Publish them, keep working, or discard them.
        </p>
      )}

      {panel === "theme" && (
        <ThemePanel
          theme={theme}
          saved={savedTheme}
          onChange={setTheme}
          saving={themeSaver.state !== "idle"}
          onSave={() => void themeSaver.submit({ intent: "save-theme", theme: JSON.stringify(theme) }, { method: "post" })}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "page" && (
        <PageSettings meta={doc.meta} isHome={isHome} isNew={isNew} errors={errors} slugTouched={slugTouched} onSlugTouched={() => setSlugTouched(true)} onChange={setMeta} onClose={() => setPanel(null)} />
      )}
      {panel === "section" && selectedSection && !selectedElement && (
        <SectionPanel
          key={`${selectedSection.id}-${revision}`}
          section={selectedSection}
          canJoin={canJoinAbove(doc.sections, selectedIndex)}
          onChange={(next, mode) => setSection(selectedSection.id, next, mode)}
          onTyped={(next) => typeSection(selectedSection.id, next)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel !== "theme" && panel !== "page" && editing && selectedSection?.type === "canvas" && selectedElement && (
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
      {adding !== null && <AddSection onAdd={(type) => add(adding, type)} onClose={() => setAdding(null)} />}
    </div>
  );
}

/**
 * The editor's hold on one section: an outline when the pointer is over it or it's selected, a
 * small toolbar in its corner and "+ Add section" on its lower edge, all floating over the page.
 */
function SectionFrame({ section, index, count, selected, error, full, onSelect, onSettings, onMove, onCopy, onRemove, onAdd, children }: {
  section: Section;
  index: number;
  count: number;
  selected: boolean;
  error?: string;
  full: boolean;
  onSelect: () => void;
  onSettings: () => void;
  onMove: (by: -1 | 1) => void;
  onCopy: () => void;
  onRemove: () => void;
  onAdd: (at: number) => void;
  children: ReactNode;
}) {
  const kind = SECTION_KINDS.find((k) => k.type === section.type)!;
  // The dock fills the screen under the site's menu, so its toolbar sits below the menu.
  const toolsTop = section.type === "dock" ? 84 : 8;
  return (
    <div data-section className={`lc-sec-frame ${selected ? "is-selected" : ""} ${error ? "has-error" : ""}`} onPointerDown={onSelect}>
      {children}
      <div data-keep-selection data-chrome className="lc-sec-tools" style={{ top: toolsTop }} onPointerDown={(e) => e.stopPropagation()}>
        <span className="px-1.5 font-semibold">{kind.label}</span>
        <button type="button" onClick={onSettings} className="lc-ed-btn" title="Background, effect and this section's settings">⚙ Design</button>
        <button type="button" onClick={() => onMove(-1)} disabled={index === 0} className="lc-ed-btn" aria-label={`Move this ${kind.label.toLowerCase()} section up`}>↑</button>
        <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} className="lc-ed-btn" aria-label={`Move this ${kind.label.toLowerCase()} section down`}>↓</button>
        <button type="button" onClick={onCopy} className="lc-ed-btn" title="Copy this section">⧉<span className="sr-only">Copy</span></button>
        <button type="button" onClick={() => confirm(`Remove this ${kind.label.toLowerCase()} section? Undo brings it back.`) && onRemove()} className="lc-ed-btn" title="Remove this section">🗑<span className="sr-only">Remove</span></button>
      </div>
      {error && <p role="alert" data-chrome className="lc-sec-error">{error}</p>}
      {/* Over the dock, the top of the section is under the site's menu. */}
      {index === 0 && section.type !== "dock" && (
        <button type="button" data-chrome disabled={full} onPointerDown={(e) => e.stopPropagation()} onClick={() => onAdd(0)} className="lc-ed-pill lc-sec-add lc-sec-add-top">+ Add section</button>
      )}
      <button type="button" data-chrome disabled={full} onPointerDown={(e) => e.stopPropagation()} onClick={() => onAdd(index + 1)} className="lc-ed-pill lc-sec-add">+ Add section</button>
    </div>
  );
}

/** The rich text of a section, editable where it's drawn, in the classes RichText draws it with. */
function InPlaceText({ doc, label, className = "", onTyped }: { doc: RichDoc | null; label: string; className?: string; onTyped: (doc: RichDoc) => void }) {
  return (
    <RichTextEditor
      inline
      toolbarOnFocus
      initial={doc}
      label={label}
      contentClass={`rich-text rich-live grid gap-3 leading-relaxed ${className}`}
      fallback={doc ? <RichText doc={doc} className={className} /> : <div className={`rich-text grid gap-3 leading-relaxed ${className}`}><p className="lc-edit-empty">{label}</p></div>}
      onChange={onTyped}
    />
  );
}

/** A section's content drawn as visitors see it, its words editable in place. */
function EditBody({ section, event, device, selection, onSelect, onChange, onTyped, onGestureEnd, onOpenSettings }: {
  section: Section;
  event: EventDetails | null;
  device: Device;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  onChange: SectionChange;
  onTyped: (next: (s: Section) => Section) => void;
  onGestureEnd: () => void;
  onOpenSettings: () => void;
}) {
  switch (section.type) {
    case "dock":
      return (
        <DockScene
          section={section}
          editing={{
            onSign: (sign) => onTyped((s) => (s.type === "dock" ? { ...s, sign } : s)),
            onBottle: (i, patch) => onTyped((s) => (s.type === "dock" ? { ...s, bottles: s.bottles.map((b, j) => (j === i ? { ...b, ...patch } : b)) } : s)),
          }}
        />
      );
    case "text":
      return <InPlaceText doc={section.doc} label="Write here" className="max-w-3xl" onTyped={(doc) => onTyped((s) => ({ ...s, doc }))} />;
    case "image":
      return (
        <figure className={section.size === "full" ? "" : "mx-auto max-w-3xl"}>
          <PickImage imageKey={section.imageKey} alt={section.alt} className="w-full rounded-lg" onPick={onOpenSettings} />
          {(section.caption || selection) && (
            <EditableLine as="figcaption" className="mt-2 block text-sm opacity-80" value={section.caption} onChange={(caption) => onTyped((s) => ({ ...s, caption }))} label="Caption (optional)" />
          )}
        </figure>
      );
    case "imageText":
      return (
        <div className={`grid items-center gap-8 md:grid-cols-2 ${section.imageSide === "right" ? "md:[&>*:first-child]:order-2" : ""}`}>
          <div><PickImage imageKey={section.imageKey} alt={section.alt} className="w-full rounded-lg" onPick={onOpenSettings} /></div>
          <div><InPlaceText doc={section.doc} label="Write here" onTyped={(doc) => onTyped((s) => ({ ...s, doc }))} /></div>
        </div>
      );
    case "columns":
      return (
        <div className={`grid gap-8 ${section.columns.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          {section.columns.map((column, i) => (
            <div key={i}>
              <InPlaceText doc={column} label={`Column ${i + 1}`} onTyped={(doc) => onTyped((s) => (s.type === "columns" ? { ...s, columns: s.columns.map((c, j) => (j === i ? doc : c)) } : s))} />
            </div>
          ))}
        </div>
      );
    case "buttons":
      return (
        <div className={`flex flex-wrap gap-3 ${section.align === "center" ? "justify-center" : ""}`}>
          {section.buttons.map((b, i) => (
            <EditableLine
              key={i}
              as="span"
              className={siteButtonClass(b.style)}
              value={b.label}
              label={`Button ${i + 1}'s words`}
              onChange={(label) => onTyped((s) => (s.type === "buttons" ? { ...s, buttons: s.buttons.map((x, j) => (j === i ? { ...x, label } : x)) } : s))}
            />
          ))}
          {section.buttons.length === 0 && <button type="button" data-chrome onClick={onOpenSettings} className="lc-ed-pill">+ Add a button</button>}
        </div>
      );
    case "steps": {
      const setStep = (i: number, patch: Partial<{ title: string; text: string }>) =>
        onTyped((s) => (s.type === "steps" ? { ...s, steps: s.steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : s));
      const title = (i: number, value: string) => (
        <EditableLine as="h3" value={value} onChange={(t) => setStep(i, { title: t })} label={`Step ${i + 1}'s title`} maxLength={STEP_TITLE_MAX} />
      );
      const words = (i: number, value: string) => (
        <EditablePlain value={value} onChange={(text) => setStep(i, { text })} label={`Step ${i + 1}'s words`} maxLength={STEP_TEXT_MAX}>
          <PlainText text={value} />
        </EditablePlain>
      );
      return (
        <>
          <EditableLine as="h2" value={section.heading} onChange={(heading) => onTyped((s) => (s.type === "steps" ? { ...s, heading } : s))} label="Heading" maxLength={TITLE_MAX} />
          {section.layout === "columns" ? (
            <ol className="lc-steps" data-count={Math.min(section.steps.length, 4)}>
              {section.steps.map((step, i) => (
                <li key={i}>
                  <span className="lc-num" aria-hidden>{i + 1}</span>
                  {title(i, step.title)}
                  {words(i, step.text)}
                </li>
              ))}
            </ol>
          ) : (
            <ol className="lc-list">
              {section.steps.map((step, i) => (
                <li key={i}>
                  {title(i, step.title)}
                  <div>{words(i, step.text)}</div>
                </li>
              ))}
            </ol>
          )}
        </>
      );
    }
    case "canvas":
      return (
        <CanvasEditor
          section={section}
          device={device}
          selection={selection}
          onSelect={onSelect}
          onChange={(next, mode) => onChange((s) => (s.type === "canvas" ? next(s) : s), mode)}
          onTyped={(next) => onTyped((s) => (s.type === "canvas" ? next(s) : s))}
          onGestureEnd={onGestureEnd}
        />
      );
    case "event":
      // The event's words come from the console's Limicon page; the section's toolbar says so.
      return (
        <div className="pointer-events-none">
          <SectionBody section={section} event={event} signedIn />
        </div>
      );
  }
}

/** A section's picture, which opens the section's settings to change it; an empty spot asks for one. */
function PickImage({ imageKey, alt, className, onPick }: { imageKey: string | null; alt: string; className: string; onPick: () => void }) {
  return imageKey ? (
    <button type="button" data-chrome onClick={onPick} className="lc-ed-image block w-full" title="Change the image">
      <img src={mediaUrl(imageKey)} alt={alt} className={className} />
    </button>
  ) : (
    <button type="button" data-chrome onClick={onPick} className="grid aspect-[16/9] w-full place-items-center rounded-lg border-2 border-dashed border-current/40 font-sans opacity-80">
      + Add an image
    </button>
  );
}

/** A side panel of the editor's, floating over the page at the right. */
function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside aria-label={title} data-chrome className="fixed top-0 right-0 bottom-0 z-[96] flex w-80 flex-col border-l border-brand-9db5b9 bg-white font-sans text-brand-15383f shadow-2xl">
      <div className="flex items-center justify-between border-b border-brand-c9dadc px-4 py-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-sm underline">Done</button>
      </div>
      <div className="grid flex-1 content-start gap-5 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="border-b border-brand-e2e8e9 pb-1 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** A section's settings: its background and effect, and what its kind needs beyond its words. */
function SectionPanel({ section, canJoin, onChange, onTyped, onClose }: {
  section: Section;
  canJoin: boolean;
  onChange: SectionChange;
  onTyped: (next: (s: Section) => Section) => void;
  onClose: () => void;
}) {
  const kind = SECTION_KINDS.find((k) => k.type === section.type)!;
  const id = section.id;
  return (
    <SidePanel title={`${kind.label} section`} onClose={onClose}>
      {section.type === "dock" && <p className="text-sm">Click the sign to change its words, or a bottle to change its message, right on the page. A blank line starts a new paragraph; start a line with “- ” for a bullet.</p>}
      {(section.type === "text" || section.type === "columns" || section.type === "imageText") && (
        <p className="text-sm">Click the words on the page to change them. Select words for bold, links, headings, colors and lists.</p>
      )}
      {section.type === "event" && (
        <p className="text-sm">
          The event's image, name, teaser, dates and About come from the <a href="/admin/limicon/event" className="underline">Limicon Events page</a> in the admin console.
        </p>
      )}
      {section.type === "canvas" && (
        <p className="text-sm">Use <b>+ Add</b> at the section's top right to put in text, images, buttons and shapes, then drag them anywhere. Double-click text to write in it.</p>
      )}

      {(section.type === "image" || section.type === "imageText") && (
        <Group title="Image">
          <ImageUploadField
            key={section.imageKey ?? "none"}
            name={`imageKey-${id}`}
            initialKey={section.imageKey}
            label={section.alt || "The image"}
            previewClassName="max-h-36 w-full object-cover"
            onUploaded={(imageKey) => onChange((s) => ({ ...s, imageKey }))}
          />
          <TextField label="Describe it, for people who can't see it" value={section.alt} onChange={(alt) => onTyped((s) => ({ ...s, alt }))} />
          {section.type === "image" && (
            <SelectField label="Width" value={section.size} options={[{ value: "medium", label: "Medium" }, { value: "full", label: "Full width" }] as const} onChange={(size) => onChange((s) => (s.type === "image" ? { ...s, size } : s))} />
          )}
          {section.type === "imageText" && (
            <SelectField label="Image on the" value={section.imageSide} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }] as const} onChange={(imageSide) => onChange((s) => (s.type === "imageText" ? { ...s, imageSide } : s))} />
          )}
        </Group>
      )}

      {section.type === "columns" && (
        <Group title="Columns">
          <SelectField
            label="How many"
            value={String(section.columns.length) as "2" | "3"}
            options={[{ value: "2", label: "Two" }, { value: "3", label: "Three" }] as const}
            onChange={(n) => onChange((s) => (s.type === "columns" ? { ...s, columns: Array.from({ length: Number(n) }, (_, i) => s.columns[i] ?? null) } : s))}
          />
        </Group>
      )}

      {section.type === "steps" && (
        <Group title="Steps">
          <SelectField label="Steps" value={section.layout} options={[{ value: "columns", label: "Side by side" }, { value: "list", label: "One under another" }] as const} onChange={(layout) => onChange((s) => (s.type === "steps" ? { ...s, layout } : s))} />
          <ul className="grid gap-1 text-sm">
            {section.steps.map((step, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{i + 1}. {step.title || "Untitled step"}</span>
                <button type="button" onClick={() => onChange((s) => (s.type === "steps" ? { ...s, steps: s.steps.filter((_, j) => j !== i) } : s))} className="text-[#B3261E] underline">Remove</button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={section.steps.length >= STEPS_MAX} onClick={() => onChange((s) => (s.type === "steps" ? { ...s, steps: [...s.steps, { title: "", text: "" }] } : s))} className="justify-self-start rounded-lg border border-brand-9db5b9 px-2 py-1 text-sm disabled:opacity-50">+ Add step</button>
          <p className="text-xs">Click a step's title or words on the page to change them.</p>
        </Group>
      )}

      {section.type === "buttons" && (
        <Group title="Buttons">
          <p className="text-xs">Click a button's words on the page to change them. Their look is the theme's (🎨 Theme → Buttons).</p>
          {section.buttons.map((b, i) => {
            const set = (patch: Partial<typeof b>, gradual = false) =>
              (gradual ? onTyped : onChange)((s) => (s.type === "buttons" ? { ...s, buttons: s.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : s));
            return (
              <div key={i} className="grid gap-2 rounded-lg border border-brand-e2e8e9 p-2">
                <p className="text-sm font-semibold">{b.label || `Button ${i + 1}`}</p>
                <TextField label="Links to" value={b.href} placeholder="/tickets or https://…" onChange={(href) => set({ href }, true)} />
                <SelectField label="Style" value={b.style} options={[{ value: "primary", label: "Main button" }, { value: "secondary", label: "Second button" }] as const} onChange={(style) => set({ style })} />
                <button type="button" onClick={() => onChange((s) => (s.type === "buttons" ? { ...s, buttons: s.buttons.filter((_, j) => j !== i) } : s))} className="justify-self-start text-sm text-[#B3261E] underline">Remove</button>
              </div>
            );
          })}
          <button
            type="button"
            disabled={section.buttons.length >= BUTTONS_MAX}
            onClick={() => onChange((s) => (s.type === "buttons" ? { ...s, buttons: [...s.buttons, { label: "Button", href: "", style: "primary" }] } : s))}
            className="justify-self-start rounded-lg border border-brand-9db5b9 px-2 py-1 text-sm disabled:opacity-50"
          >
            + Add button
          </button>
          <SelectField label="Line up" value={section.align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }] as const} onChange={(align) => onChange((s) => (s.type === "buttons" ? { ...s, align } : s))} />
        </Group>
      )}

      {section.type !== "dock" && (
        <Group title="Background and effect">
          <BackgroundFields idPrefix={id} value={section.background} onChange={(background) => onChange((s) => ({ ...s, background }))} />
          <EffectField label="As it scrolls into view" value={section.effect} onChange={(effect) => onChange((s) => ({ ...s, effect }))} />
          {canJoin && (
            <Toggle
              label="On the same paper as the section above"
              checked={!!section.joinAbove}
              onChange={(join) => onChange(({ joinAbove: _, ...s }) => (join ? { ...s, joinAbove: true } : s) as Section)}
            />
          )}
        </Group>
      )}
    </SidePanel>
  );
}

function PageSettings({ meta, isHome, isNew, errors, slugTouched, onSlugTouched, onChange, onClose }: {
  meta: PageMeta;
  isHome: boolean;
  isNew: boolean;
  errors: PageErrors;
  slugTouched: boolean;
  onSlugTouched: () => void;
  onChange: (patch: Partial<PageMeta>) => void;
  onClose: () => void;
}) {
  return (
    <SidePanel title="Page settings" onClose={onClose}>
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
        <>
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
          <div>
            <label htmlFor="page-menu" className="block text-sm font-medium">Name in the menu <span className="font-normal">(optional)</span></label>
            <input id="page-menu" maxLength={MENU_LABEL_MAX} value={meta.menuLabel} onChange={(event) => onChange({ menuLabel: event.target.value })} placeholder="The title" className={`${inputClass} mt-1`} />
            <FieldError id="page-menu-error" message={errors.menuLabel} />
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={meta.inMenu} onChange={(event) => onChange({ inMenu: event.target.checked })} className="size-4" />
            Show in the site menu
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={meta.published} onChange={(event) => onChange({ published: event.target.checked })} className="size-4" />
            Published: anyone can see this page once you publish
          </label>
        </>
      )}
      {isHome && <p className="text-sm opacity-80">The front page is always published, at the site's main address.</p>}
      {isNew && <p className="text-sm opacity-80">Give the page a title, then build it on the page and Publish.</p>}
    </SidePanel>
  );
}

/** Choosing what kind of section to add. */
function AddSection({ onAdd, onClose }: { onAdd: (type: SectionType) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div data-keep-selection data-chrome className="fixed inset-0 z-[97] grid place-items-center bg-black/50 p-4 font-sans" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-section-title" className="w-[min(46rem,100%)] rounded-xl bg-white p-5 text-brand-15383f shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="add-section-title" className="text-lg font-semibold">Add a section</h2>
          <button type="button" onClick={onClose} className="text-sm underline">Cancel</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SECTION_KINDS.map((k) => (
            <button key={k.type} type="button" onClick={() => onAdd(k.type)} className="rounded-lg border border-brand-c9dadc p-3 text-left hover:border-brand-15383f">
              <span className="block font-semibold">{k.label}</span>
              <span className="block text-sm opacity-80">{k.help}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
