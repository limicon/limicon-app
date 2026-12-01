import { servicesContext } from "~/context";
import { findChatPeople } from "~/lib/chats.server";
import type { Route } from "./+types/chat-people";

/** Members whose names match what's typed in the New chat pop-up and who allow messages. Names and pictures only. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const people = await findChatPeople(services.db(), services.viewer!.userId, query);
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
