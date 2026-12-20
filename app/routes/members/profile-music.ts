import { data } from "react-router";

import { servicesContext } from "~/context";
import { MUSIC_KEY, MUSIC_MAX_BYTES, MUSIC_TYPES, parseRange } from "~/lib/profile-music";
import { isProfileMusic } from "~/lib/profiles.server";
import { audioExtension } from "~/lib/voice-notes";
import type { Route } from "./+types/profile-music";

/**
 * Plays a song to members while it's on a current member's profile. Its uploader can also play it
 * before saving. Anyone else gets "Not found", so a song taken off a profile stops playing.
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const key = `music/${params.key}`;
  const match = MUSIC_KEY.exec(key);
  if (!match) return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  const info = await services.media.head(key);
  if (!info) return new Response("Not found", { status: 404 });
  if (info.customMetadata?.uploadedBy !== services.viewer!.userId && !(await isProfileMusic(services.db(), key))) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers({
    // The type comes from our own list, never from what the uploader claimed.
    "Content-Type": MUSIC_TYPES[match[1]!]!,
    "Accept-Ranges": "bytes",
    // Checked again on every visit, so a removed song stops playing.
    "Cache-Control": "private, no-cache",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    ETag: info.httpEtag,
  });
  const range = parseRange(request.headers.get("Range"), info.size);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${info.size}`);
    return new Response(null, { status: 416, headers });
  }
  const object = await services.media.get(key, range ? { range } : undefined);
  if (!object) return new Response("Not found", { status: 404 });
  headers.set("Content-Length", String(range ? range.length : info.size));
  if (!range) return new Response(object.body, { headers });
  headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${info.size}`);
  return new Response(object.body, { status: 206, headers });
}

/**
 * Stores a song and answers with its key. Only MP3, M4A or WAV, up to 10 MB, going by the file's
 * first bytes. Adding it to a profile is the editor's own save, which checks the uploader.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Post a song." }, { status: 405 });
  const services = context.get(servicesContext);
  const tooBig = "Songs can be up to 10 MB. Try a shorter or smaller file, such as an MP3.";
  // Refuse oversized bodies before reading them.
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > MUSIC_MAX_BYTES + 64 * 1024) return data({ error: tooBig }, { status: 413 });

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return data({ error: "Choose a song." }, { status: 400 });
  if (file.size > MUSIC_MAX_BYTES) return data({ error: tooBig }, { status: 413 });
  const ext = audioExtension(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!ext || !MUSIC_TYPES[ext]) return data({ error: "That file isn't a song we can play. Use an MP3, M4A or WAV file." }, { status: 400 });

  const key = `music/${crypto.randomUUID()}.${ext}`;
  await services.media.put(key, file.stream(), {
    httpMetadata: { contentType: MUSIC_TYPES[ext] },
    customMetadata: { uploadedBy: services.viewer!.userId },
  });
  return { key };
}
