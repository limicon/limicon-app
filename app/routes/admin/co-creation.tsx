import { data, Link, useFetcher } from "react-router";

import { card, formatWhen, PageHeading } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { servicesContext } from "~/context";
import { listSuggestions, setDiscussed, type CoCreationSuggestion } from "~/lib/co-creation.server";
import { isUuid } from "~/lib/uuid";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/co-creation";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Co-Creation Requests · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  return { submissions: edition ? await listSuggestions(services.db(), edition.id) : [] };
}

/** Checks a suggestion off as talked about at a meeting, or takes the check back. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const id = form.get("id");
  if (!isUuid(id)) throw data("Not found", { status: 404 });
  await setDiscussed(services.db(), { id, adminId: services.viewer!.userId, discussed: form.get("discussed") === "yes" });
  return { ok: true as const };
}

/** What members sent with Co-Creation Meeting Input: the ones to bring up at a meeting, then the ones talked about. */
export default function CoCreationSuggestions({ loaderData }: Route.ComponentProps) {
  const { submissions } = loaderData;
  const waiting = submissions.filter((item) => !item.discussedAt);
  const discussed = submissions.filter((item) => item.discussedAt);
  return (
    <>
      <p className="mb-4">
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <PageHeading title="Co-Creation Requests">
        <p>
          Suggestions from members who can't make it to a co-creation meeting. Members are told you'll read them at the
          meeting, so check each one off once it's been talked about.
        </p>
      </PageHeading>
      <p role="status" className="sr-only">{waiting.length} to bring up, {discussed.length} talked about</p>

      <section aria-labelledby="waiting-heading">
        <h2 id="waiting-heading" className="text-xl font-semibold">To bring up ({waiting.length})</h2>
        {waiting.length === 0 ? (
          <p className="mt-3">
            {submissions.length === 0
              ? "No suggestions yet. Members send them from Help Shape Limicon on their dashboard."
              : "Every suggestion has been talked about."}
          </p>
        ) : (
          <ul className="mt-3 grid gap-4">{waiting.map((item) => <Suggestion key={item.id} item={item} />)}</ul>
        )}
      </section>

      {discussed.length > 0 && (
        <section aria-labelledby="discussed-heading" className="mt-10">
          <h2 id="discussed-heading" className="text-xl font-semibold">Talked about ({discussed.length})</h2>
          <ul className="mt-3 grid gap-4">{discussed.map((item) => <Suggestion key={item.id} item={item} />)}</ul>
        </section>
      )}
    </>
  );
}

function Suggestion({ item }: { item: CoCreationSuggestion }) {
  const fetcher = useFetcher<typeof action>();
  const checked = fetcher.formData ? fetcher.formData.get("discussed") === "yes" : item.discussedAt !== null;
  return (
    <li className={card}>
      <p>
        {item.hasProfile ? (
          <Link to={`/members/people/${item.profileId}`} className="font-semibold underline">{item.name}</Link>
        ) : (
          <span className="font-semibold">{item.name ?? "Someone whose account was deleted"}</span>
        )}{" "}
        <span className="text-sm opacity-80">{formatWhen(item.createdAt)}</span>
      </p>
      <p id={`suggestion-${item.id}`} className="mt-2 scroll-mt-24 rounded-lg wrap-anywhere target:ring-2 target:ring-[#B3261E] target:ring-offset-8 dark:target:ring-offset-brand-12201f whitespace-pre-line"><LinkedText text={item.body} /></p>
      {item.added.length > 0 && (
        <dl className="mt-3 grid gap-2">
          {item.added.map((answer) => (
            <div key={answer.id}>
              <dt className="font-medium whitespace-pre-line">{answer.question}</dt>
              <dd className="whitespace-pre-line wrap-anywhere"><LinkedText text={Array.isArray(answer.answer) ? answer.answer.join(", ") : answer.answer} /></dd>
            </div>
          ))}
        </dl>
      )}
      <label className="mt-4 flex w-fit items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={checked}
          disabled={fetcher.state !== "idle"}
          aria-describedby={`suggestion-${item.id}`}
          onChange={(event) => void fetcher.submit({ id: item.id, discussed: event.currentTarget.checked ? "yes" : "no" }, { method: "post" })}
          className="size-4"
        />
        Talked about at a co-creation meeting
      </label>
      {item.discussedAt && (
        <p className="mt-1 text-sm opacity-80">
          Checked off{item.discussedByName ? ` by ${item.discussedByName}` : ""} on {formatWhen(item.discussedAt)}
        </p>
      )}
    </li>
  );
}
