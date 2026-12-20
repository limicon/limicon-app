import { data } from "react-router";

import { servicesContext } from "~/context";
import { readMessageId } from "~/lib/chats";
import { listMessageReactors } from "~/lib/chats.server";
import type { Route } from "./+types/chat-reactions";

/**
 * Who reacted to a chat message, and how, for the pop-up that lists them. It's empty for a message
 * the member can't see, admins included, the same as for one with no reactions.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const messageId = readMessageId(new URL(request.url).searchParams.get("message"));
  if (messageId === null) throw data("Not found", { status: 404 });
  const people = await listMessageReactors(services.db(), services.viewer!.userId, messageId);
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
