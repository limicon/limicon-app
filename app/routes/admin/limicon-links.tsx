import { useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { checkLinksForm, LINK_LABEL_MAX, LINKS_MAX, type LinkErrors, type MemberLink } from "~/lib/admin-forms";
import { listMemberLinks, saveMemberLinks } from "~/lib/admin.server";
import { editionFor } from "~/lib/current-edition.server";
import type { Route } from "./+types/limicon-links";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Member Links · Limicon · Admin · Limicon" }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  return {
    links: await listMemberLinks(services.db(), edition.id),
    saved: new URL(request.url).searchParams.has("saved"),
  };
}

type ActionData = { input: MemberLink[]; errors: LinkErrors; message?: string };

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const form = await request.formData();
  if (form.get("intent") !== "links") throw data("Unknown action", { status: 400 });
  const result = checkLinksForm(form);
  if (!result.ok) return data<ActionData>({ input: result.input, errors: result.errors, message: result.message }, { status: 400 });
  await saveMemberLinks(services.db(), edition.id, result.links);
  throw redirect(`${path}/links?saved=links`);
}

/** Limicon Events → Member Links (MEM-2). */
export default function LimiconLinks({ loaderData, actionData }: Route.ComponentProps) {
  const { links, saved } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {saved && !actionData && <Notice>Links saved.</Notice>}
      <LinksForm key={JSON.stringify(links)} initial={actionData?.input ?? links} errors={actionData?.errors ?? {}} message={actionData?.message} busy={busy} />
    </>
  );
}

type LinkRow = MemberLink & { key: number };

/**
 * The links members see (MEM-2), such as the Miro board and Castalia. "Add new link" adds a blank
 * row; saving replaces the edition's links with the rows in order, dropping wholly blank ones.
 */
function LinksForm({ initial, errors, message, busy }: { initial: MemberLink[]; errors: LinkErrors; message?: string; busy: boolean }) {
  const [rows, setRows] = useState<LinkRow[]>(() => initial.map((link, key) => ({ ...link, key })));
  const [nextKey, setNextKey] = useState(initial.length);
  const update = (key: number, change: Partial<MemberLink>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const move = (index: number, by: -1 | 1) =>
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row!);
      return next;
    });

  return (
    <Form method="post" className={`${card} grid gap-4`} aria-labelledby="links-heading">
      <input type="hidden" name="intent" value="links" />
      <div>
        <h2 id="links-heading" className="text-lg font-semibold">Member links</h2>
        <p className="mt-1 text-sm">External links for members, such as the Miro board and Castalia, in the order they'll appear.</p>
      </div>
      {message && <p role="alert" className="font-medium text-[#B3261E] dark:text-[#F2B8B5]">{message}</p>}
      {rows.length === 0 && <p className="text-sm opacity-80">No links yet.</p>}
      <ol className="grid gap-3">
        {rows.map((row, index) => {
          const rowErrors = errors[index] ?? {};
          return (
            <li key={row.key} className="grid items-start gap-2 rounded-lg border border-brand-e2e8e9 p-3 lg:grid-cols-[12rem_minmax(0,1fr)_auto] dark:border-brand-24363b">
              <div>
                <label htmlFor={`label-${row.key}`} className="block text-sm font-medium">Name</label>
                <input
                  id={`label-${row.key}`}
                  name="label"
                  maxLength={LINK_LABEL_MAX}
                  value={row.label}
                  onChange={(event) => update(row.key, { label: event.target.value })}
                  className={`${inputClass} mt-1`}
                  {...(rowErrors.label ? { "aria-invalid": true, "aria-describedby": `label-${row.key}-error` } : {})}
                />
                <FieldError id={`label-${row.key}-error`} message={rowErrors.label} />
              </div>
              <div>
                <label htmlFor={`url-${row.key}`} className="block text-sm font-medium">Web address</label>
                <input
                  id={`url-${row.key}`}
                  name="url"
                  type="url"
                  placeholder="https://…"
                  value={row.url}
                  onChange={(event) => update(row.key, { url: event.target.value })}
                  className={`${inputClass} mt-1`}
                  {...(rowErrors.url ? { "aria-invalid": true, "aria-describedby": `url-${row.key}-error` } : {})}
                />
                <FieldError id={`url-${row.key}-error`} message={rowErrors.url} />
              </div>
              <div className="flex gap-1 lg:mt-6">
                <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${row.label || "link"} up`} className={`${secondaryButton} disabled:opacity-40`}>↑</button>
                <button type="button" onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label={`Move ${row.label || "link"} down`} className={`${secondaryButton} disabled:opacity-40`}>↓</button>
                <button type="button" onClick={() => confirm(`Remove ${row.label ? `“${row.label}”` : "this link"}?`) && setRows((current) => current.filter((r) => r.key !== row.key))} className={dangerButton}>Remove</button>
              </div>
            </li>
          );
        })}
      </ol>
      <div>
        <button
          type="button"
          disabled={rows.length >= LINKS_MAX}
          onClick={() => {
            setRows((current) => [...current, { label: "", url: "", key: nextKey }]);
            setNextKey((key) => key + 1);
          }}
          className={`${secondaryButton} disabled:opacity-40`}
        >
          Add new link
        </button>
      </div>
      <div>
        <button type="submit" disabled={busy} className={primaryButton}>Save links</button>
      </div>
    </Form>
  );
}
