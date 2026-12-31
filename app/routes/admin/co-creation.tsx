import { Link } from "react-router";

import { card, formatWhen, PageHeading } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { servicesContext } from "~/context";
import { listSuggestions } from "~/lib/co-creation.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/co-creation";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Co-Creation Submissions · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  return { submissions: edition ? await listSuggestions(services.db(), edition.id) : [] };
}

/** What members sent with Co-Creation Meeting Input, to read out at the next meeting. */
export default function CoCreationSubmissions({ loaderData }: Route.ComponentProps) {
  const { submissions } = loaderData;
  return (
    <>
      <PageHeading title="Co-Creation Submissions">
        <p>Suggestions from members who can't make it to a co-creation meeting, newest first. Members are told you'll read them at the meeting.</p>
      </PageHeading>
      {submissions.length === 0 ? (
        <p>No suggestions yet. Members send them from Help Shape Limicon on their dashboard.</p>
      ) : (
        <ul className="grid gap-4">
          {submissions.map((item) => (
            <li key={item.id} className={card}>
              <p>
                {item.hasProfile ? (
                  <Link to={`/members/people/${item.profileId}`} className="font-semibold underline">{item.name}</Link>
                ) : (
                  <span className="font-semibold">{item.name ?? "Someone whose account was deleted"}</span>
                )}{" "}
                <span className="text-sm opacity-80">{formatWhen(item.createdAt)}</span>
              </p>
              <p className="mt-2 wrap-anywhere whitespace-pre-line"><LinkedText text={item.body} /></p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
