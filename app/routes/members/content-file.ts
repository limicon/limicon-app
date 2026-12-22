import { servicesContext } from "~/context";
import { contentType } from "~/lib/session-content";
import { contentFileShared, recordingWithheld } from "~/lib/session-content.server";
import type { Route } from "./+types/content-file";

/**
 * Serves a file from Submit your session content to members (the Members layout lets only them
 * in): one a submitted form shares with them, or one they uploaded themselves, and any to an
 * admin except a "Session participants only" recording they didn't come to. Anyone else gets
 * "Not found", so a key alone reveals nothing. Answers byte ranges, so
 * long recordings can be skipped through.
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const key = `content/${params.key}`;
  const type = contentType(key);
  if (!type) return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  const isAdmin = (await services.privileges()).has("admin");
  const userId = services.viewer!.userId;

  const head = await services.media.head(key);
  if (!head) return new Response("Not found", { status: 404 });
  const db = services.db();
  const allowed =
    head.customMetadata?.uploadedBy === userId ||
    (await contentFileShared(db, key, userId)) ||
    (isAdmin && !(await recordingWithheld(db, key, userId)));
  if (!allowed) return new Response("Not found", { status: 404 });

  const wantsRange = request.headers.has("Range");
  const object = await services.media.get(key, wantsRange ? { range: request.headers } : undefined);
  if (!object) return new Response("Not found", { status: 404 });

  const filename = (object.customMetadata?.filename ?? params.key).replace(/["\\\r\n]/g, "");
  const headers = new Headers({
    // The type comes from our own list, never from what the uploader claimed.
    "Content-Type": type.type,
    // Headers carry only plain ASCII; filename* keeps the name as it was.
    "Content-Disposition": `${type.inline ? "inline" : "attachment"}; filename="${filename.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    ETag: object.httpEtag,
  });

  const range = wantsRange ? (object.range as { offset?: number; length?: number; suffix?: number } | undefined) : undefined;
  if (range) {
    const size = object.size;
    const offset = range.suffix !== undefined ? Math.max(0, size - range.suffix) : (range.offset ?? 0);
    const length = range.suffix !== undefined ? size - offset : (range.length ?? size - offset);
    headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${size}`);
    headers.set("Content-Length", String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("Content-Length", String(object.size));
  return new Response(object.body, { headers });
}
