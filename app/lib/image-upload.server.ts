/**
 * Reads the picture a member uploads, for the routes that store one. Images only, up to 5 MB,
 * whose first bytes match the type their name says. Callers check who may upload.
 */
import { extensionOf, looksLikeImage, MEDIA_TYPES, PHOTO_MAX_BYTES } from "~/lib/media";

export type ImageUpload =
  | { ok: true; file: File; ext: string; contentType: string }
  | { ok: false; error: string; status: number };

export async function readImageUpload(request: Request): Promise<ImageUpload> {
  if (request.method !== "POST") return { ok: false, error: "Post a picture.", status: 405 };
  // Refuse oversized bodies before reading them.
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > PHOTO_MAX_BYTES + 64 * 1024) return { ok: false, error: "Pictures can be up to 5 MB.", status: 413 };

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a picture.", status: 400 };
  const ext = extensionOf(file.name);
  const kind = MEDIA_TYPES[ext];
  if (!kind?.image) return { ok: false, error: "Use a PNG, JPEG, GIF or WebP image.", status: 400 };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: "Pictures can be up to 5 MB.", status: 413 };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!looksLikeImage(ext, head)) return { ok: false, error: "That file isn't the image its name says. Try another.", status: 400 };
  return { ok: true, file, ext, contentType: kind.type };
}
