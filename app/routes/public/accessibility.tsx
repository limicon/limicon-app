import { CONTACT_EVENT } from "~/components/site-footer";
import { AccessibilityGuide } from "~/content/accessibility";
import type { Route } from "./+types/accessibility";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Accessibility · Limicon" },
    { name: "description", content: "Accessibility features of Limicon's website, and tips for Zoom, Google Meet, Miro, your computer and your phone." },
  ];
}

export function loader() {
  // On the dock at night, like the FAQ: the layout's menu turns white.
  return { look: "night" as const };
}

/** The public Accessibility page (PUB-5), at limicon.org's own address for it. */
export default function Accessibility() {
  return (
    <main className="lc-night lc-night-pad lc-night-top">
      <div className="lc-wide mx-auto">
        {/* The scroll's layout without its paper: a plain sheet, for people who find texture hard to read on. */}
        <div className="lc-scroll lc-guide">
          <h1>Accessibility</h1>
          <AccessibilityGuide onContact={() => dispatchEvent(new Event(CONTACT_EVENT))} />
        </div>
      </div>
    </main>
  );
}
