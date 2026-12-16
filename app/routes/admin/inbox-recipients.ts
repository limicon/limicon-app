import { servicesContext } from "~/context";
import { searchRecipients } from "~/lib/inbox.server";
import type { Route } from "./+types/inbox-recipients";

/** The To box's suggestions: members and mailing list addresses matching `q`. Inbox users only, through the inbox layout's middleware. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { recipients: await searchRecipients(context.get(servicesContext).db(), q) };
}
