import { servicesContext } from "~/context";
import { toCsv } from "~/lib/admin-forms";
import { SOURCE_LABELS } from "~/lib/mailing-list";
import { listContacts } from "~/lib/mailing-list.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/mailing-list-csv";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("admin", "email")];

/** The whole mailing list as a spreadsheet (PUB-3), newest first. */
export async function loader({ context }: Route.LoaderArgs) {
  const contacts = await listContacts(context.get(servicesContext).db());
  const csv = toCsv(
    ["Email", "Name", "How", "Joined (UTC)"],
    contacts.map((c) => [c.email, c.name, SOURCE_LABELS[c.source], c.createdAt]),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="limicon-mailing-list.csv"',
      "Cache-Control": "no-store",
    },
  });
}
