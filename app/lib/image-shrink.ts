/**
 * Shrinks a picture in the browser before it uploads, so a phone's 12-megapixel photo goes up as a
 * few hundred kilobytes rather than several megabytes. Storage, the Photos tab and every page that
 * shows pictures stay light. Redrawing also drops the photo's hidden details (EXIF), such as where
 * it was taken, while keeping it the right way up.
 *
 * GIFs go up as they are, since redrawing one would stop it moving. So does any picture the browser
 * can't open or redraw, and any the redrawing wouldn't make smaller: the server's size limit still
 * applies to those.
 */

import { extensionOf, MEDIA_TYPES } from "~/lib/media";

/** The longest side of a shrunk picture, as on Facebook: sharp full-screen, small on disk. */
export const SHRINK_LONG_EDGE = 2048;
/** JPEG and WebP quality: indistinguishable on screen from the original. */
export const SHRINK_QUALITY = 0.85;

export type ShrinkPlan = { width: number; height: number; type: "image/jpeg" | "image/webp" };

/**
 * How to redraw a picture of this type and size, or null to send it as it is. Photos (JPEG) stay
 * JPEG; PNG and WebP become WebP, which keeps see-through parts.
 */
export function shrinkPlan(type: string, width: number, height: number): ShrinkPlan | null {
  const output = type === "image/jpeg" ? "image/jpeg" : type === "image/png" || type === "image/webp" ? "image/webp" : null;
  if (!output || width <= 0 || height <= 0) return null;
  const scale = Math.min(1, SHRINK_LONG_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), type: output };
}

/** The file's name with the extension its new type needs, which the server checks. */
export function renamedFor(name: string, type: ShrinkPlan["type"]) {
  const base = name.replace(/\.[^.]*$/, "") || "picture";
  return `${base}.${type === "image/jpeg" ? "jpg" : "webp"}`;
}

/** The picture shrunk as `shrinkPlan` says, or the file itself when that isn't possible or smaller. */
export async function shrinkImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    // Some pickers leave the type blank; the name says it, as it does for the server.
    const type = file.type || MEDIA_TYPES[extensionOf(file.name)]?.type || "";
    const plan = shrinkPlan(type, bitmap.width, bitmap.height);
    if (!plan) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = plan.width;
    canvas.height = plan.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, plan.width, plan.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, plan.type, SHRINK_QUALITY));
    // A browser that can't write WebP hands back a PNG instead, which is seldom smaller.
    if (!blob || blob.type !== plan.type || blob.size >= file.size) return file;
    return new File([blob], renamedFor(file.name, plan.type), { type: plan.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
