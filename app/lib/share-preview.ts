/**
 * The card apps such as iMessage, WhatsApp and Slack show for a link to the home page: the event's
 * teaser as its headline, the start of its About under it, and its image. They read it from the
 * page's Open Graph tags. The Share pop-ups draw the same card.
 */
import type { EventDetails } from "~/lib/event.server";
import { IMAGE_KEY, mediaUrl } from "~/lib/media";
import { LOGO_SRC } from "~/lib/photos";
import { richTextToPlain } from "~/lib/rich-text";

export type SharePreview = {
  /** The event's name, for the page's own title. */
  name: string;
  title: string;
  /** Null while About is empty. */
  description: string | null;
  image: string;
  /** Whether the image is the event's own, which shows large; the logo shows small. */
  wide: boolean;
};

/** Longer than any app shows, so each cuts it where it likes. */
export const DESCRIPTION_MAX = 300;

/** Only the event's own words: without a teaser its name is the headline, and without an About there's no text. Limicon's logo stands in for the image. */
export function sharePreview(event: Pick<EventDetails, "name" | "teaser" | "about" | "imageKey"> | null): SharePreview {
  const name = event?.name?.trim() || "Limicon";
  const own = event?.imageKey && IMAGE_KEY.test(event.imageKey) ? event.imageKey : null;
  return {
    name,
    title: event?.teaser?.trim() || name,
    description: shorten(richTextToPlain(event?.about ?? null).replace(/\s+/g, " ").trim(), DESCRIPTION_MAX) || null,
    image: own ? mediaUrl(own) : LOGO_SRC,
    wide: own !== null,
  };
}

/** The page's tags for the card. Apps need whole addresses, so they start with the site's `origin`. */
export function shareTags(preview: SharePreview, origin: string, path = "/") {
  const { description } = preview;
  return [
    ...(description ? [{ name: "description", content: description }, { property: "og:description", content: description }] : []),
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: preview.name },
    { property: "og:title", content: preview.title },
    { property: "og:url", content: new URL(path, origin).href },
    { property: "og:image", content: new URL(preview.image, origin).href },
    { property: "og:image:alt", content: preview.name },
    { name: "twitter:card", content: preview.wide ? "summary_large_image" : "summary" },
  ];
}

/** `text` cut at a word to at most `max` characters, with an ellipsis when it was cut. */
function shorten(text: string, max: number): string {
  const letters = [...text];
  if (letters.length <= max) return text;
  const cut = letters.slice(0, max - 1).join("");
  return `${cut.replace(/\s+\S*$/, "")}…`;
}
