import { servicesContext } from "~/context";
import { contentDisposition, MEDIA_KEY, MEDIA_TYPES } from "~/lib/media";
import { REMOVED } from "~/lib/removed-media.server";
import type { Route } from "./+types/media";

/**
 * Serves an uploaded image or file by its key. Keys are random, and files never change once
 * stored, so browsers may cache them for a year. One that's been removed from the site
 * (app/lib/removed-media.server.ts) opens only for admins, who can still see it in the Archive and in
 * reports.
 */
export async function loader({ params, context }: Route.LoaderArgs) {
  const match = MEDIA_KEY.exec(params.key);
  const kind = match && MEDIA_TYPES[match[1]!];
  if (!kind) return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  let object = await services.media.get(params.key);
  const removed = !object && services.viewer !== null && (await services.privileges()).has("admin");
  if (removed) object = await services.media.get(REMOVED + params.key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      // The type comes from our own list, never from what the uploader claimed.
      "Content-Type": kind.type,
      "Content-Disposition": contentDisposition(kind.image || kind.type === "application/pdf" ? "inline" : "attachment", object.customMetadata?.filename ?? params.key),
      "Cache-Control": removed ? "private, no-store" : "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      ETag: object.httpEtag,
    },
  });
}
