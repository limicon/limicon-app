import { useEffect, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";

import { DockScene } from "~/components/dock-scene";
import { EventWhen } from "~/components/event-when";
import { PlainText } from "~/components/plain-text";
import { RichText } from "~/components/rich-text";
import { StarLight } from "~/components/star-light";
import { boxFor, flowOrder, fontSizeFor, heightFor, isFlow } from "~/lib/canvas";
import type { EventDetails } from "~/lib/event.server";
import { mediaUrl } from "~/lib/media";
import { ON_PAPER, paperRuns, type Background, type CanvasElement, type CanvasSection, type Device, type Effect, type FontChoice, type Section } from "~/lib/site-pages";
import { colorCss, fontStack } from "~/lib/site-theme";

const presetClass = {
  plain: "",
  tint: "bg-brand-eef3f3 dark:bg-brand-12201f",
  dark: "bg-brand-15383f text-warm-f3e6d7 [&_a]:text-warm-f3e6d7",
} as const;

const inkClass = { dark: "text-brand-15383f [&_a]:text-brand-15383f", light: "text-warm-f3e6d7 [&_a]:text-warm-f3e6d7" } as const;

/** A section background's classes and style. Free layouts keep a white page in dark mode too. */
export function backgroundLook(background: Background, canvas = false): { className: string; style: CSSProperties } {
  switch (background.kind) {
    case "plain":
      return { className: canvas ? "bg-white" : "", style: {} };
    case "night":
      return { className: "lc-night", style: {} };
    case "tint":
    case "dark":
      return { className: presetClass[background.kind], style: {} };
    case "color":
      return { className: inkClass[background.ink], style: { background: colorCss(background.color) } };
    case "gradient":
      return {
        className: inkClass[background.ink],
        style: { background: `linear-gradient(${background.angle}deg, ${colorCss(background.from)}, ${colorCss(background.to)})` },
      };
    case "image":
      return {
        className: `${inkClass[background.ink]} bg-cover bg-center`,
        style: {
          backgroundColor: colorCss(background.overlay),
          ...(background.imageKey ? { backgroundImage: `url(${mediaUrl(background.imageKey)})` } : {}),
          // A photo that stays put while the page scrolls over it.
          ...(background.fixed ? { backgroundAttachment: "fixed" } : {}),
        },
      };
  }
}

/** Whether a page carries the visitor's light: only the dock does; night pages are lit evenly. */
export function hasStarLight(sections: Section[]) {
  return sections.some((s) => s.type === "dock");
}

/** Whether the page's title can open its first section's paper scroll (see SiteSections). */
export function titleOnPaper(sections: Section[]) {
  const first = sections[0];
  return !!first && first.background.kind === "night" && ON_PAPER.has(first.type);
}

export { ON_PAPER };

/**
 * How the page editor draws a page with this same code, so editing looks exactly like the page:
 * `body` draws a section's content with its words editable, and `frame` puts the editor's
 * outline and controls around it, floating over the page so nothing moves.
 */
export type SectionsEditing = {
  body: (section: Section, index: number) => ReactNode;
  frame: (section: Section, index: number, content: ReactNode) => ReactNode;
};

/** A page's sections, each across the full width with its background and centered content. */
export function SiteSections({ sections, event, signedIn, title, editing }: {
  sections: Section[];
  event: EventDetails | null;
  signedIn: boolean;
  /** The page's title, written at the top of the first paper scroll when titleOnPaper says it can be. */
  title?: ReactNode;
  editing?: SectionsEditing;
}) {
  const body = (section: Section) => {
    const index = sections.indexOf(section);
    return editing ? editing.frame(section, index, editing.body(section, index)) : <SectionBody section={section} event={event} signedIn={signedIn} />;
  };
  return (
    <>
      {paperRuns(sections).map(([section, ...joined], i) =>
        section.type === "dock" ? (
          editing ? <div key={section.id}>{body(section)}</div> : <DockScene key={section.id} section={section} />
        ) : (
          <SectionShell key={section.id} background={section.background} effect={editing ? "none" : section.effect} canvas={section.type === "canvas"} paper={ON_PAPER.has(section.type)} title={i === 0 && title && titleOnPaper(sections) ? title : undefined}>
            {body(section)}
            {joined.map((next) => (
              <div key={next.id} className="lc-paper-next">
                {body(next)}
              </div>
            ))}
          </SectionShell>
        ),
      )}
      {!editing && <RevealEffects />}
      {hasStarLight(sections) && <StarLight />}
    </>
  );
}

export function SectionShell({ background, effect = "none", canvas = false, paper = false, title, children }: {
  background: Background;
  effect?: Effect;
  /** Free layouts reach the section's edges; other kinds sit in the page's column. */
  canvas?: boolean;
  /** On the night background, the content goes on a paper scroll. */
  paper?: boolean;
  /** The page's title, at the top of the paper: words, or the editor's own heading. */
  title?: ReactNode;
  children: ReactNode;
}) {
  const look = backgroundLook(background, canvas);
  const overlay = background.kind === "image" && background.imageKey && background.overlayOpacity > 0;
  if (background.kind === "night") {
    return (
      <section className={`${look.className} ${canvas ? "" : "lc-night-pad"}`}>
        <div className={canvas ? "" : "lc-wide mx-auto"} data-fx={effect !== "none" ? effect : undefined}>
          {paper && !canvas ? (
            <PaperScroll>
              {typeof title === "string" ? <h1>{title}</h1> : title}
              {children}
            </PaperScroll>
          ) : (
            children
          )}
        </div>
      </section>
    );
  }
  return (
    <section className={`site-sec relative ${canvas ? "site-sec-canvas" : "px-4 py-10"} ${look.className}`} style={look.style}>
      {overlay && <div aria-hidden className="absolute inset-0" style={{ background: colorCss(background.overlay), opacity: background.overlayOpacity / 100 }} />}
      <div className={`relative ${canvas ? "" : "mx-auto max-w-5xl"}`} data-fx={effect !== "none" ? effect : undefined}>
        {children}
      </div>
    </section>
  );
}

export function SectionBody({ section, event, signedIn }: { section: Section; event: EventDetails | null; signedIn: boolean }) {
  switch (section.type) {
    case "event":
      return <EventSection event={event} signedIn={signedIn} />;
    case "text":
      return section.doc ? <RichText doc={section.doc} className="max-w-3xl" /> : null;
    case "image":
      return section.imageKey ? (
        <figure className={section.size === "full" ? "" : "mx-auto max-w-3xl"}>
          <img src={mediaUrl(section.imageKey)} alt={section.alt} className="w-full rounded-lg" loading="lazy" />
          {section.caption && <figcaption className="mt-2 text-sm opacity-80">{section.caption}</figcaption>}
        </figure>
      ) : null;
    case "imageText":
      return (
        <div className={`grid items-center gap-8 md:grid-cols-2 ${section.imageSide === "right" ? "md:[&>*:first-child]:order-2" : ""}`}>
          <div>{section.imageKey && <img src={mediaUrl(section.imageKey)} alt={section.alt} className="w-full rounded-lg" loading="lazy" />}</div>
          <div>{section.doc && <RichText doc={section.doc} />}</div>
        </div>
      );
    case "columns":
      return (
        <div className={`grid gap-8 ${section.columns.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          {section.columns.map((doc, i) => (
            <div key={i}>{doc && <RichText doc={doc} />}</div>
          ))}
        </div>
      );
    case "buttons":
      return (
        <div className={`flex flex-wrap gap-3 ${section.align === "center" ? "justify-center" : ""}`}>
          {section.buttons.map((b, i) => (
            <SiteButtonLink key={i} {...b} />
          ))}
        </div>
      );
    case "canvas":
      return <CanvasStage section={section} />;
    case "dock":
      return <DockScene section={section} />;
    case "steps":
      return <StepsBody section={section} />;
  }
}

/** A heading over numbered steps: side by side, or one under another with their numbers beside them. */
export function StepsBody({ section }: { section: Extract<Section, { type: "steps" }> }) {
  return (
    <>
      {section.heading && <h2>{section.heading}</h2>}
      {section.layout === "columns" ? (
        <ol className="lc-steps" data-count={Math.min(section.steps.length, 4)}>
          {section.steps.map((step, i) => (
            <li key={i}>
              <span className="lc-num" aria-hidden>{i + 1}</span>
              {step.title && <h3>{step.title}</h3>}
              <PlainText text={step.text} />
            </li>
          ))}
        </ol>
      ) : (
        <ol className="lc-list">
          {section.steps.map((step, i) => (
            <li key={i}>
              {step.title && <h3>{step.title}</h3>}
              <div>
                <PlainText text={step.text} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/**
 * A buttons section's button, in the theme's button style (app.css → .site-btn). The marker
 * classes turn them gold and glass on the night background.
 */
export const siteButtonClass = (style: "primary" | "secondary") =>
  style === "primary" ? "site-btn site-btn-1 lc-site-btn-primary" : "site-btn site-btn-2 lc-site-btn-secondary";

function SiteButtonLink({ label, href, style }: { label: string; href: string; style: "primary" | "secondary" }) {
  return <SmartLink href={href} className={siteButtonClass(style)}>{label}</SmartLink>;
}

/** A link within the site, or one that opens another site in a new tab. */
function SmartLink({ href, className, style, children }: { href: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  return href.startsWith("/") ? (
    <Link to={href} className={className} style={style}>{children}</Link>
  ) : (
    <a href={href} className={className} style={style} {...(/^https?:/.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
  );
}

/** The event as admins describe it on the console's Settings page. */
function EventSection({ event, signedIn }: { event: EventDetails | null; signedIn: boolean }) {
  return (
    <div className="mx-auto max-w-3xl">
      {event?.imageKey && <img src={mediaUrl(event.imageKey)} alt="" className="mb-8 aspect-[16/9] w-full rounded-lg object-cover" />}
      <h1 className="site-title text-4xl font-semibold">{event?.name ?? "Limicon"}</h1>
      {event?.teaser && <p className="mt-3 text-lg">{event.teaser}</p>}
      {event?.startsAt && event.startTimeZone && (
        <EventWhen startsAt={event.startsAt} endsAt={event.endsAt} zone={event.startTimeZone} className="mt-3 font-medium" />
      )}
      <p className="mt-6 flex flex-wrap items-center gap-4">
        <Link className={siteButtonClass("primary")} to="/tickets">
          Register
        </Link>
        {!signedIn && (
          <Link className="underline" to="/sign-in">
            Sign in or create an account
          </Link>
        )}
      </p>
      {event?.about && (
        <div className="mt-10">
          <RichText doc={event.about} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Free layouts. The stage holds each device's layout in CSS variables, and the `.cv` rules in
// app/app.css pick the one that fits the section's width: desktop from 1024 pixels, tablet from
// 640, phone below. See app/lib/canvas.ts for how the tablet and phone layouts are worked out.

const DEVICE_CODES = { desktop: "d", tablet: "t", mobile: "m" } as const;

export function fontFamily(font: FontChoice) {
  return font === "heading" ? "var(--font-heading), var(--font-body)" : font === "body" ? "var(--font-body)" : fontStack(font);
}

/** The CSS variables placing one element on every device. */
function elementVars(element: CanvasElement, section: CanvasSection): Record<string, string | number> {
  const vars: Record<string, string | number> = {};
  for (const device of ["desktop", "tablet", "mobile"] as const) {
    const box = boxFor(element, section, device);
    const c = DEVICE_CODES[device];
    if (box) Object.assign(vars, { [`--x${c}`]: box.x, [`--y${c}`]: box.y, [`--w${c}`]: box.w, [`--h${c}`]: box.h });
    if (element.kind === "text") vars[`--fs${c}`] = fontSizeFor(element, device);
    if (element.kind === "button") vars[`--fs${c}`] = device === "tablet" ? element.size * 0.768 : element.size;
  }
  const d = element.at.desktop;
  // Pictures and shapes keep their desktop proportions when phones stack them.
  vars["--ar"] = `${Math.max(d.w, 1)} / ${Math.max(d.h, 1)}`;
  vars["--wdpx"] = `${d.w}px`;
  vars["--hdpx"] = `${d.h}px`;
  return vars;
}

/**
 * A free-layout section's elements. `editing` lets the editor wrap each element in its own
 * controls and say which device is showing; visitors get every device's layout at once.
 */
export function CanvasStage({
  section,
  editing,
}: {
  section: CanvasSection;
  editing?: {
    device: Device;
    wrap: (element: CanvasElement, content: ReactNode) => ReactNode;
    stageRef?: React.Ref<HTMLDivElement>;
    children?: ReactNode;
  };
}) {
  const heights: Record<string, number> = {};
  for (const device of ["desktop", "tablet", "mobile"] as const) {
    const h = heightFor(section, device);
    if (h !== null) heights[`--h${DEVICE_CODES[device]}`] = h;
  }
  const flow = isFlow(section, "mobile");
  // Phones that stack the elements read them in order, so they're written in that order.
  const elements = flow && !editing ? flowOrder(section.elements) : section.elements;
  const ordered = flow ? flowOrder(section.elements).map((e) => e.id) : [];
  return (
    <div className="cv">
      <div ref={editing?.stageRef} className="cv-stage" data-flow={flow ? "" : undefined} style={heights as CSSProperties}>
        {elements.map((element) => {
          const hidden = (Object.keys(DEVICE_CODES) as Device[]).filter((d) => element.hide[d]).map((d) => DEVICE_CODES[d]);
          const style = { ...elementVars(element, section), ...(flow ? { order: ordered.indexOf(element.id) } : {}) } as CSSProperties;
          const content = <ElementContent element={element} />;
          return (
            <div
              key={element.id}
              className={`cv-el cv-${element.kind} ${element.kind === "shape" ? `cv-shape-${element.shape}` : ""}`}
              data-hide={!editing && hidden.length ? hidden.join(" ") : undefined}
              data-ghost={editing && element.hide[editing.device] ? "" : undefined}
              data-fx={!editing && element.effect !== "none" ? element.effect : undefined}
              data-id={element.id}
              style={style}
            >
              {editing ? editing.wrap(element, content) : content}
            </div>
          );
        })}
        {editing?.children}
      </div>
    </div>
  );
}

/** One element's look, filling its box. */
export function ElementContent({ element, children }: { element: CanvasElement; children?: ReactNode }) {
  const common: CSSProperties = {
    opacity: element.opacity / 100,
    transform: element.rotate ? `rotate(${element.rotate}deg)` : undefined,
    boxShadow: element.shadow ? "0 12px 32px rgb(0 0 0 / 0.18)" : undefined,
  };
  let inner: ReactNode;
  switch (element.kind) {
    case "text":
      inner = (
        <div
          className="cv-fill cv-text-body"
          style={{
            ...common,
            color: colorCss(element.color),
            fontFamily: fontFamily(element.font),
            fontWeight: element.weight,
            lineHeight: element.lineHeight,
            letterSpacing: element.letterSpacing ? `${element.letterSpacing / 100}em` : undefined,
            background: colorCss(element.fill),
            padding: element.padding ? `calc(${element.padding} * var(--u))` : undefined,
            borderRadius: element.radius ? `calc(${element.radius} * var(--u))` : undefined,
          }}
        >
          {children ?? (element.doc && <RichText doc={element.doc} compact inherit className="cv-rich" />)}
        </div>
      );
      break;
    case "image":
      inner = element.imageKey ? (
        <img
          src={mediaUrl(element.imageKey)}
          alt={element.alt}
          loading="lazy"
          draggable={false}
          className="cv-fill"
          style={{
            ...common,
            objectFit: element.fit,
            borderRadius: element.radius ? `calc(${element.radius} * var(--u))` : undefined,
            border: element.border && element.borderWidth ? `${element.borderWidth}px solid ${colorCss(element.border)}` : undefined,
          }}
        />
      ) : (
        <div className="cv-fill grid place-items-center bg-brand-e2e8e9 text-sm text-brand-3a5359" style={common}>Image</div>
      );
      break;
    case "button": {
      const filled = element.variant === "filled";
      const style: CSSProperties = {
        ...common,
        fontFamily: fontFamily(element.font),
        background: filled ? colorCss(element.color) : "transparent",
        color: filled ? colorCss(element.textColor) : colorCss(element.color),
        border: element.variant === "outline" ? `2px solid ${colorCss(element.color)}` : undefined,
        borderRadius: element.radius === null ? "var(--site-radius)" : `${element.radius}px`,
        textDecoration: element.variant === "text" ? "underline" : undefined,
      };
      inner = children ? (
        <span className="cv-fill cv-button-face" style={style}>{element.label || "Button"}</span>
      ) : element.href ? (
        <SmartLink href={element.href} className="cv-fill cv-button-face" style={style}>{element.label}</SmartLink>
      ) : (
        <span className="cv-fill cv-button-face" style={style}>{element.label}</span>
      );
      break;
    }
    case "shape": {
      const fill = element.fill && element.fillTo ? `linear-gradient(180deg, ${colorCss(element.fill)}, ${colorCss(element.fillTo)})` : colorCss(element.fill);
      inner =
        element.shape === "line" ? (
          <div className="cv-fill flex items-center" style={common}>
            <div className="w-full" style={{ height: Math.max(1, element.strokeWidth), background: colorCss(element.stroke ?? element.fill ?? "theme:deep") }} />
          </div>
        ) : (
          <div
            className="cv-fill"
            style={{
              ...common,
              background: fill,
              border: element.stroke && element.strokeWidth ? `${element.strokeWidth}px solid ${colorCss(element.stroke)}` : undefined,
              borderRadius: element.shape === "ellipse" ? "50%" : element.radius ? `calc(${element.radius} * var(--u))` : undefined,
            }}
          />
        );
      break;
    }
  }
  // Buttons link through their own face; anything else with a link becomes one.
  if (!children && element.kind !== "button" && element.link) {
    return <SmartLink href={element.link} className="cv-fill block">{inner}</SmartLink>;
  }
  return inner;
}

/**
 * Plays each section's and element's entrance effect as it scrolls into view. Before this runs,
 * and for anyone who asks their device for less motion, everything simply shows.
 */
export function RevealEffects() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.remove("fx-wait");
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.15 },
    );
    for (const el of document.querySelectorAll<HTMLElement>("[data-fx]")) {
      const r = el.getBoundingClientRect();
      // What's already on screen shows at once rather than blinking out and in.
      if (r.top < window.innerHeight && r.bottom > 0) continue;
      el.classList.add("fx-wait");
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);
  return null;
}

/** Words on paper that unrolls top to bottom, over the dock at night: the About page's and the FAQ's look. */
export function PaperScroll({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`lc-scroll ${className}`}>
      <i className="lc-roll lc-roll-up" aria-hidden="true" />
      {children}
      <i className="lc-roll lc-roll-down" aria-hidden="true" />
    </div>
  );
}
