import { openContact } from "~/components/contact-letter";
import { AccessibilityGuide } from "~/content/accessibility";
import type { Route } from "./+types/accessibility";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Accessibility · Members · Limicon" }];
}

/** The public Accessibility page's guide, inside the Members area so members keep their menu and look. */
export default function MembersAccessibility() {
  return (
    <div className="mem-guide">
      <h1 className="mb-6 text-3xl font-semibold">Accessibility</h1>
      <AccessibilityGuide onContact={openContact} />
    </div>
  );
}
