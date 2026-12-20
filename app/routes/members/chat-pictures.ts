import { data } from "react-router";

import { servicesContext } from "~/context";
import { CHAT_IMAGE_KEY, chatImageUrl } from "~/lib/chats";
import { canSeeChatImage } from "~/lib/chats.server";
import { readImageUpload } from "~/lib/image-upload.server";
import { extensionOf, MEDIA_TYPES } from "~/lib/media";
import type { Route } from "./+types/chat-pictures";

/**
 * Shows a chat picture to the people who can see its message, and to its uploader before it's
 * sent. Anyone else gets "Not found", admins included, so its address alone never shows it.
 */
export async function loader({ params, context }: Route.LoaderArgs) {
  const key = `chat/${params.key}`;
  if (!CHAT_IMAGE_KEY.test(key)) return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  const object = await services.media.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const userId = services.viewer!.userId;
  if (object.customMetadata?.uploadedBy !== userId && !(await canSeeChatImage(services.db(), userId, key))) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(object.body, {
    headers: {
      // The type comes from our own list, never from what the uploader claimed.
      "Content-Type": MEDIA_TYPES[extensionOf(key)]!.type,
      // Kept only briefly, so someone who leaves a group soon stops seeing its pictures.
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ETag: object.httpEtag,
    },
  });
}

/** Stores a chat picture and answers with its key. Sending it is the message's own form, which checks the uploader. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const upload = await readImageUpload(request);
  if (!upload.ok) return data({ error: upload.error }, { status: upload.status });

  const key = `chat/${crypto.randomUUID()}.${upload.ext}`;
  await services.media.put(key, upload.file.stream(), {
    httpMetadata: { contentType: upload.contentType },
    customMetadata: { uploadedBy: services.viewer!.userId },
  });
  return { key, url: chatImageUrl(key) };
}
