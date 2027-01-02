import { RichText } from "~/components/rich-text";
import { HostGuidelines } from "~/content/host-guidelines";
import type { EditedText } from "~/lib/site-documents.server";

/** The host guidelines as admins last edited them, or the text that ships with the app until they do. */
export function HostGuidelinesText({ edited, year }: { edited: EditedText | null; year: number | null }) {
  if (!edited) return <HostGuidelines year={year} />;
  return (
    <>
      <RichText doc={edited.body} className="max-w-[68ch]" />
      <p className="mt-4 text-sm opacity-80">{edited.updated}</p>
    </>
  );
}
