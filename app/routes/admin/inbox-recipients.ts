import { servicesContext } from "~/context";
import type { GroupRecipient } from "~/lib/inbox";
import { listGroups } from "~/lib/inbox-groups.server";
import { searchRecipients } from "~/lib/inbox.server";
import type { Route } from "./+types/inbox-recipients";

/**
 * The To box's suggestions: groups (unless `groups=0`), then members and mailing list addresses
 * matching `q`. Inbox users only, through the inbox layout's middleware.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim();
  const db = context.get(servicesContext).db();
  const [groups, people] = await Promise.all([q && params.get("groups") !== "0" ? listGroups(db, q) : [], searchRecipients(db, q)]);
  const named: GroupRecipient[] = groups.slice(0, 5).map((g) => ({ name: g.name, people: g.people, source: "group" }));
  return { recipients: [...named, ...people] };
}
