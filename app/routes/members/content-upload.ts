import { data } from "react-router";

import { servicesContext } from "~/context";
import { CONTENT_KEY, CONTENT_MAX_BYTES, CONTENT_TYPES, cleanFileName, contentExtension, fileSize, PART_BYTES } from "~/lib/session-content";
import { hostsEndedSession } from "~/lib/session-content.server";
import type { Route } from "./+types/content-upload";

/**
 * Uploads a file for Submit your session content, in parts, so a long recording never meets a
 * request's size limit (app/components/session-content-questions.tsx):
 * `start` with its name and size answers with a key and an upload id, each `part` stores up to
 * PART_BYTES, `complete` joins them, and `abort` throws them away. Only hosts of a session that
 * has ended may upload. Attaching a file to the form is the form's own save, which checks the
 * uploader; the upload id, which only the uploader was given, stands for them until then.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Post a file." }, { status: 405 });
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const userId = services.viewer!.userId;
  if (!edition || !(await hostsEndedSession(services.db(), userId, edition.id))) {
    return data({ error: "Only hosts can add files, once their session has ended." }, { status: 403 });
  }

  const query = new URL(request.url).searchParams;
  const step = query.get("step");

  if (step === "start") {
    const body = (await request.json().catch(() => null)) as { name?: unknown; size?: unknown } | null;
    const name = cleanFileName(String(body?.name ?? ""));
    const size = Number(body?.size);
    const ext = contentExtension(name);
    if (!ext) return data({ error: "That type of file can't be added." }, { status: 400 });
    if (!Number.isFinite(size) || size <= 0) return data({ error: "That file is empty." }, { status: 400 });
    if (size > CONTENT_MAX_BYTES) return data({ error: `Files can be up to ${fileSize(CONTENT_MAX_BYTES)}.` }, { status: 413 });
    const key = `content/${crypto.randomUUID()}.${ext}`;
    const upload = await services.media.createMultipartUpload(key, {
      httpMetadata: { contentType: CONTENT_TYPES[ext]!.type },
      customMetadata: { uploadedBy: userId, filename: name },
    });
    return { key, uploadId: upload.uploadId };
  }

  const key = query.get("key") ?? "";
  const uploadId = query.get("uploadId") ?? "";
  if (!CONTENT_KEY.test(key) || !uploadId || uploadId.length > 1024) return data({ error: "That upload isn't going on." }, { status: 400 });
  const upload = services.media.resumeMultipartUpload(key, uploadId);

  try {
    if (step === "part") {
      const part = Number(query.get("part"));
      if (!Number.isInteger(part) || part < 1 || part > 10000) return data({ error: "That part isn't right." }, { status: 400 });
      const length = Number(request.headers.get("Content-Length") ?? 0);
      if (length > PART_BYTES) return data({ error: "That part is too large." }, { status: 413 });
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > PART_BYTES) return data({ error: "That part is the wrong size." }, { status: 400 });
      const stored = await upload.uploadPart(part, bytes);
      return { etag: stored.etag };
    }
    if (step === "complete") {
      const body = (await request.json().catch(() => null)) as { parts?: { partNumber?: unknown; etag?: unknown }[] } | null;
      const parts = (body?.parts ?? []).map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag ?? "") }));
      if (!parts.length || parts.some((p) => !Number.isInteger(p.partNumber) || !p.etag)) return data({ error: "That upload isn't complete." }, { status: 400 });
      const object = await upload.complete(parts);
      if (object.size > CONTENT_MAX_BYTES) {
        await services.media.delete(key);
        return data({ error: `Files can be up to ${fileSize(CONTENT_MAX_BYTES)}.` }, { status: 413 });
      }
      return { key };
    }
    if (step === "abort") {
      await upload.abort();
      return { ok: true };
    }
  } catch {
    // A wrong or finished upload id, or storage turning the part away.
    return data({ error: "That file didn't upload. Try again." }, { status: 400 });
  }
  return data({ error: "Choose a step." }, { status: 400 });
}
