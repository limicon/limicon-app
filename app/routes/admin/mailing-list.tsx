import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, formatWhen, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { servicesContext } from "~/context";
import { CONTACT_NAME_MAX, parseSignup, SOURCE_LABELS } from "~/lib/mailing-list";
import { addContact, countContacts, listContacts, removeContact } from "~/lib/mailing-list.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/mailing-list";

/** Admins, and roles that send email from team@ (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Mailing list · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const db = context.get(servicesContext).db();
  const params = new URL(request.url).searchParams;
  const search = (params.get("q") ?? "").trim().slice(0, 200);
  const [contacts, total] = await Promise.all([listContacts(db, search), countContacts(db)]);
  return { contacts, total, search, done: params.get("done") };
}

type ActionData = { input: { email: string; name: string }; errors: { email?: string; name?: string } };

export async function action({ context, request }: Route.ActionArgs) {
  const db = context.get(servicesContext).db();
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "add") {
    const parsed = parseSignup(form);
    if (!parsed.ok) {
      const input = { email: String(form.get("email") ?? ""), name: String(form.get("name") ?? "") };
      return data<ActionData>({ input, errors: parsed.errors }, { status: 400 });
    }
    const added = await addContact(db, parsed.value, "admin");
    throw redirect(`/admin/mailing-list?done=${added ? "added" : "already"}`);
  }
  if (intent === "remove") {
    const id = Number(form.get("contactId"));
    if (!Number.isSafeInteger(id)) throw data("Unknown contact", { status: 400 });
    await removeContact(db, id);
    throw redirect("/admin/mailing-list?done=removed");
  }
  throw data("Unknown action", { status: 400 });
}

const doneMessages: Record<string, string> = {
  added: "Added to the mailing list.",
  already: "That address is already on the list.",
  removed: "Removed from the mailing list. The Archive keeps it, if you need it back.",
};

/** Everyone on the mailing list (PUB-3): who joined from the home page and who admins added. */
export default function MailingListPage({ loaderData, actionData }: Route.ComponentProps) {
  const { contacts, total, search, done } = loaderData;
  const busy = useNavigation().state !== "idle";
  const errors = actionData?.errors ?? {};

  return (
    <>
      <PageHeading title="Mailing list">
        <p>
          The mailing list: people who joined from the home page's box between Limicons, and anyone you add here. Ticket holders aren't listed: they get the team's email anyway. Newsletters go to ticket
          holders only, not to this list. {total === 1 ? "1 address" : `${total} addresses`} in all.
        </p>
      </PageHeading>

      {done && doneMessages[done] && <Notice>{doneMessages[done]}</Notice>}

      <section className={`${card} mb-6`} aria-labelledby="add-contact">
        <h2 id="add-contact" className="mb-3 text-lg font-semibold">Add someone</h2>
        <p className="mb-4 text-sm">Only add people who've asked to hear from Limicon.</p>
        <Form method="post" noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
          <div>
            <label htmlFor="contact-email" className="font-medium">Email address</label>
            <input id="contact-email" name="email" type="email" required defaultValue={actionData?.input.email}
              aria-invalid={!!errors.email} aria-describedby={errors.email ? "contact-email-error" : undefined} className={`${inputClass} mt-1`} />
            <FieldError id="contact-email-error" message={errors.email} />
          </div>
          <div>
            <label htmlFor="contact-name" className="font-medium">Name <span className="font-normal opacity-70">(optional)</span></label>
            <input id="contact-name" name="name" maxLength={CONTACT_NAME_MAX} defaultValue={actionData?.input.name}
              aria-invalid={!!errors.name} aria-describedby={errors.name ? "contact-name-error" : undefined} className={`${inputClass} mt-1`} />
            <FieldError id="contact-name-error" message={errors.name} />
          </div>
          <button type="submit" name="intent" value="add" disabled={busy} className={`${primaryButton} sm:mt-7`}>Add</button>
        </Form>
      </section>

      <section className={card} aria-labelledby="list-heading">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <h2 id="list-heading" className="mr-auto text-lg font-semibold">On the list</h2>
          <Form method="get" role="search" className="flex gap-2">
            <label htmlFor="contact-search" className="sr-only">Search addresses and names</label>
            <input id="contact-search" name="q" type="search" defaultValue={search} placeholder="Search" className={inputClass} />
            <button type="submit" className={secondaryButton}>Search</button>
          </Form>
          <a href="/admin/mailing-list.csv" className={secondaryButton} download>Download spreadsheet</a>
        </div>

        {contacts.length === 0 ? (
          <p>
            {search ? (
              <>Nobody matches "{search}". <Link to="/admin/mailing-list" className="underline">Show everyone</Link></>
            ) : (
              "Nobody has joined yet."
            )}
          </p>
        ) : (
          // Relative, so the table's words for screen readers scroll with it instead of widening the page.
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-brand-c9dadc dark:border-brand-24363b">
                  <th scope="col" className="py-2 pr-4">Email address</th>
                  <th scope="col" className="py-2 pr-4">Name</th>
                  <th scope="col" className="py-2 pr-4">How</th>
                  <th scope="col" className="py-2 pr-4">Joined</th>
                  <th scope="col" className="py-2"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id} className="border-b border-brand-e2e8e9 last:border-0 dark:border-brand-1c3238">
                    <td className="py-2 pr-4 min-w-52 break-all">{c.email}</td>
                    <td className="py-2 pr-4">{c.name ?? ""}</td>
                    <td className="py-2 pr-4">{SOURCE_LABELS[c.source]}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{formatWhen(c.createdAt)}</td>
                    <td className="py-2 text-right">
                      <Form method="post">
                        <input type="hidden" name="contactId" value={c.id} />
                        <ConfirmButton name="intent" value="remove" disabled={busy} className={dangerButton}
                          message={`Take ${c.email} off the mailing list?`} aria-label={`Remove ${c.email}`}>
                          Remove
                        </ConfirmButton>
                      </Form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
