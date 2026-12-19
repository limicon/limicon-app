import { data } from "react-router";

import { servicesContext } from "~/context";
import { DISCUSSION_IMAGE_KEY, discussionImageUrl } from "~/lib/discussions";
import { readImageUpload } from "~/lib/image-upload.server";
import { extensionOf, MEDIA_TYPES } from "~/lib/media";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/discussions-pictures";

/** Only the Organizing Team is shown these, so a picture's address alone never opens it. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

export async function loader({ params, context }: Route.LoaderArgs) {
  const key = `discuss/${params.key}`;
  const object = DISCUSSION_IMAGE_KEY.test(key) ? await context.get(servicesContext).media.get(key) : null;
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      // The type comes from our own list, never from what the uploader claimed.
      "Content-Type": MEDIA_TYPES[extensionOf(key)]!.type,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ETag: object.httpEtag,
    },
  });
}

/** Stores a picture and answers with its key, for the post or comment it's sent with. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const upload = await readImageUpload(request);
  if (!upload.ok) return data({ error: upload.error }, { status: upload.status });
  const key = `discuss/${crypto.randomUUID()}.${upload.ext}`;
  await services.media.put(key, upload.file.stream(), {
    httpMetadata: { contentType: upload.contentType },
    customMetadata: { uploadedBy: services.viewer!.userId },
  });
  return { key, url: discussionImageUrl(key) };
}
