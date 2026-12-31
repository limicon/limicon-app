import { data, Form, Link, redirect, useNavigation, useSearchParams } from "react-router";

import { card, formatWhen, inputClass, Notice, PageHeading, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { LinkedText } from "~/components/linked-text";
import { RichText } from "~/components/rich-text";
import { servicesContext } from "~/context";
import { ARCHIVE_KINDS, listArchive, listArchiveActors, readArchiveFilters, restoreDeleted, restoreTemplateVersion } from "~/lib/change-log.server";
import { IMAGE_KEY, mediaUrl } from "~/lib/media";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/archive";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Archive · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const query = new URL(request.url).searchParams;
  const filters = readArchiveFilters(query);
  const [{ entries, more }, actors] = await Promise.all([listArchive(db, filters, services.viewer!.userId), listArchiveActors(db)]);
  return { filters, entries, more, actors, kinds: ARCHIVE_KINDS, restored: query.get("restored") };
}

/** Puts a deleted item back, with whatever was deleted along with it, or brings back a template's earlier version. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const changeId = Number(form.get("changeId"));
  if (!Number.isInteger(changeId) || changeId <= 0) throw data("Not found", { status: 404 });
  const restored =
    form.get("intent") === "version"
      ? await restoreTemplateVersion(services.db(), changeId)
      : await restoreDeleted(services.db(), changeId, services.viewer!.userId);
  const back = new URL(request.url).searchParams;
  back.set("restored", String(restored));
  throw redirect(`/admin/archive?${back}`);
}

/** Date and time in Toronto, where Limicon is run, with the zone shown. */
const stamp = (at: Date | string) =>
  formatWhen(at, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" });

/** A logged value. A picture's key becomes a link to it, and a voice note's one that plays it, for admins. */
function Value({ text }: { text: string }) {
  if (IMAGE_KEY.test(text)) return <a href={mediaUrl(text)} className="underline" target="_blank" rel="noopener">See the picture</a>;
  return /^voice\/[0-9a-f-]+\.[a-z0-9]+$/.test(text) ? (
    <a href={`/members/feedback/${text}`} className="underline" target="_blank" rel="noopener">Play the voice note</a>
  ) : (
    <LinkedText text={text} />
  );
}

/**
 * Every change to what the Organizing Team manages and to what members write, newest first: when,
 * who, and what changed. Restore puts a deleted item back; members' deleted posts, comments and
 * answers are a record to read.
 */
export default function AdminArchive({ loaderData }: Route.ComponentProps) {
  const { filters, entries, more, actors, kinds, restored } = loaderData;
  const [params] = useSearchParams();
  const busy = useNavigation().state !== "idle";
  const pageLink = (page: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    next.delete("restored");
    return `?${next}`;
  };

  return (
    <>
      <PageHeading title="Archive">
        <p>
          Every change to the event, tickets, sessions, the website, roles and accounts, with when and who made it.
          Deleting keeps a full copy here, and <strong>Restore</strong> puts it back with whatever went with it, such as
          a session's hosts. Each change to an Announcements template keeps the version before it, under{" "}
          <strong>See the earlier version</strong>, where you can bring it back.
        </p>
        <p className="mt-2">
          It also keeps what members change or delete: posts, comments, session feedback, registration answers and
          profiles. Members' deleted posts and comments are here to read, not restore. To see canceled RSVPs
          or changed or removed reactions, choose them under What. Only admins can see this page.
        </p>
      </PageHeading>
      {restored !== null && (
        <Notice tone={restored === "0" ? "problem" : undefined}>
          {restored === "0" ? "Nothing was restored. It may already be back, or another template may have its name. A deleted template has to be restored before you can bring back its earlier versions. A role comes back only to an active account, and only someone on the Organizing Team can put a person back on it." : "Restored. It's back where it was."}
        </Notice>
      )}

      <Form method="get" className="mb-5 flex flex-wrap items-end gap-3" key={params.toString()}>
        <div>
          <label htmlFor="show" className="block text-sm font-medium">Show</label>
          <select id="show" name="show" defaultValue={filters.show} className={`${inputClass} mt-1`}>
            <option value="all">All changes</option>
            <option value="deleted">Deleted items</option>
          </select>
        </div>
        <div>
          <label htmlFor="kind" className="block text-sm font-medium">What</label>
          <select id="kind" name="kind" defaultValue={filters.kind ?? ""} className={`${inputClass} mt-1`}>
            <option value="">Everything</option>
            {kinds.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="actor" className="block text-sm font-medium">Who</label>
          <select id="actor" name="actor" defaultValue={filters.actor ?? ""} className={`${inputClass} mt-1`}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className={secondaryButton}>Filter</button>
        <Link to="/admin/archive" className="py-1.5 text-sm underline">Clear</Link>
      </Form>

      {entries.length === 0 ? (
        <p>No changes match.</p>
      ) : (
        <ol className="grid grid-cols-1 gap-3 wrap-anywhere">
          {entries.map((entry) => (
            <li key={entry.txid} className={`${card} p-4`}>
              <p className="text-sm opacity-80">
                <time dateTime={new Date(entry.at).toISOString()}>{stamp(entry.at)}</time> ·{" "}
                {entry.actor ?? "The system (no one signed in)"}
              </p>
              <ul className="mt-2 grid grid-cols-1 gap-2">
                {entry.lines.map((line) => (
                  <li key={line.id}>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className={line.action === "delete" ? "font-semibold text-[#7A1C14] dark:text-[#F4B7B0]" : "font-semibold"}>
                        {line.what}
                      </span>
                      {line.label && <span>{line.label}</span>}
                      {line.on && <span className="text-sm opacity-80">on “{line.on}”</span>}
                      {line.alongWith && <span className="text-sm opacity-80">with {line.alongWith}</span>}
                      {line.restorable &&
                        (line.restoredAt ? (
                          <span className="text-sm opacity-80">
                            Restored {stamp(line.restoredAt)}
                            {line.restoredBy ? ` by ${line.restoredBy}` : ""}
                          </span>
                        ) : (
                          <Form method="post" className="ml-auto">
                            <input type="hidden" name="changeId" value={line.id} />
                            <button type="submit" disabled={busy} className={secondaryButton}>Restore</button>
                          </Form>
                        ))}
                    </div>
                    {line.changes.length > 0 && (
                      <ul className="mt-1 grid grid-cols-1 gap-0.5 text-sm">
                        {line.changes.map((c) => (
                          <li key={c.field} className="break-words whitespace-pre-wrap">
                            <span className="font-medium">{c.field}</span>: <span className="opacity-80 line-through"><Value text={c.from} /></span> → <Value text={c.to} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {line.earlierVersion && (
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer underline">See the earlier version</summary>
                        <div className="mt-2 border-l-4 border-brand-c9dadc pl-3 dark:border-brand-24363b">
                          <p className="font-semibold">{line.earlierVersion.title || "(no post title)"}</p>
                          <RichText doc={line.earlierVersion.body} className="mt-2" />
                          <Form method="post" className="mt-3">
                            <input type="hidden" name="intent" value="version" />
                            <input type="hidden" name="changeId" value={line.id} />
                            <ConfirmButton
                              message={`Bring back this version of ${line.label ?? "the template"}? It will replace the current version, which stays in the Archive.`}
                              disabled={busy}
                              className={secondaryButton}
                            >
                              Bring back this version
                            </ConfirmButton>
                          </Form>
                        </div>
                      </details>
                    )}
                    {line.records.map((r) => (
                      <div key={r.id} className="mt-2 border-l-4 border-brand-c9dadc pl-3 text-sm dark:border-brand-24363b">
                        <p className="break-words">
                          <span className="font-semibold">{r.by ?? "Unknown"}</span>
                          {r.writtenAt && ` wrote this ${stamp(r.writtenAt)}`}
                          {r.on && ` on “${r.on}”`}
                        </p>
                        <p className="mt-1 break-words whitespace-pre-wrap"><LinkedText text={r.text} /></p>
                        {r.imageKey && <p className="mt-1"><a href={`/media/${r.imageKey}`} className="underline" target="_blank" rel="noopener">See its photo</a></p>}
                        {r.voiceKey && <p className="mt-1"><Value text={r.voiceKey} /></p>}
                        {r.earlier.length > 0 && (
                          <details className="mt-1">
                            <summary className="cursor-pointer underline">
                              {r.earlier.length === 1 ? "What it said before it was edited" : `${r.earlier.length} earlier versions`}
                            </summary>
                            <ul className="mt-1 grid grid-cols-1 gap-2">
                              {r.earlier.map((e, i) => (
                                <li key={i}>
                                  <span className="block opacity-80">
                                    {e.until ? `Until ${stamp(e.until)}` : e.writtenAt ? `Written ${stamp(e.writtenAt)}` : "Earlier"}
                                  </span>
                                  <span className="break-words whitespace-pre-wrap"><LinkedText text={e.text} /></span>
                                  {e.imageKey && <a href={`/media/${e.imageKey}`} className="block underline" target="_blank" rel="noopener">See its picture</a>}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {(filters.page > 1 || more) && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {filters.page > 1 && <Link to={pageLink(filters.page - 1)} className="underline">Newer</Link>}
          {more && <Link to={pageLink(filters.page + 1)} className="underline">Older</Link>}
        </nav>
      )}
    </>
  );
}
