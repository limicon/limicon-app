import { data } from "react-router";

import { servicesContext } from "~/context";
import { readImageUpload } from "~/lib/image-upload.server";
import { mediaUrl } from "~/lib/media";
import { requireViewer } from "~/middleware/services.server";
import type { Route } from "./+types/upload-photo";

export const middleware: Route.MiddlewareFunction[] = [requireViewer];

/**
 * Stores one picture in the media bucket and answers with its address: a session's photo, a
 * member's profile picture, or one on a Community post or comment. Members and admins may upload.
 * Saving it onto any of those is the form's own Save, which checks who may. Chat pictures are
 * private, so they go through routes/members/chat-pictures.ts instead.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { status } = await services.membership();
  if (status !== "member") return data({ error: "Only Limicon members can add photos." }, { status: 403 });
  const upload = await readImageUpload(request);
  if (!upload.ok) return data({ error: upload.error }, { status: upload.status });

  const key = `${crypto.randomUUID()}.${upload.ext}`;
  await services.media.put(key, upload.file.stream(), {
    httpMetadata: { contentType: upload.contentType },
    customMetadata: { filename: upload.file.name.slice(0, 200), uploadedBy: services.viewer!.userId },
  });
  return { key, url: mediaUrl(key), name: upload.file.name, image: true };
}
