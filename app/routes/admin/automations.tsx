import { Link } from "react-router";

import { Badge, card, formatWhen, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { EmailTabs } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { AUTOMATION_CATEGORIES, AUTOMATIONS, findAutomation } from "~/lib/automations";
import { lastSent, listAutomationTexts } from "~/lib/automations.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/automations";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Automations · Emails · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [texts, sent, privileges] = await Promise.all([listAutomationTexts(db), lastSent(db), services.privileges()]);
  const params = new URL(request.url).searchParams;
  return {
    privileges: [...privileges],
    automations: AUTOMATIONS.map((a) => {
      const text = texts.get(a.key)!;
      return { key: a.key, category: a.category, name: a.name, when: a.when, sending: a.sending, subject: text.subject, edited: text.edited, updatedAt: text.updatedAt, updatedBy: text.updatedBy, lastSent: sent.get(a.key) ?? null };
    }),
    saved: findAutomation(params.get("saved"))?.name ?? null,
    reset: findAutomation(params.get("reset"))?.name ?? null,
  };
}

/** Emails → Automations: the emails the app sends by itself, by category, each with Edit and Tracking, listed like Forms. */
export default function Automations({ loaderData }: Route.ComponentProps) {
  const { automations, saved, reset } = loaderData;
  return (
    <>
      <EmailTabs privileges={loaderData.privileges} />
      <p className="mb-6 max-w-[68ch]">
        The emails the app sends by itself when something happens. Edit changes an email's subject and exact wording; the next
        one sent uses it. Words in braces, such as {"{first name}"}, are filled in for each email. Tracking shows how many were
        sent, opened and clicked.
      </p>
      {saved && <Notice>{saved} saved. The next one sent uses the new wording.</Notice>}
      {reset && <Notice>{reset} is back to its original wording.</Notice>}
      {AUTOMATION_CATEGORIES.map((category) => {
        const list = automations.filter((a) => a.category === category);
        if (list.length === 0) return null;
        return (
          <section key={category} aria-labelledby={`cat-${category}`} className="mb-8">
            <h2 id={`cat-${category}`} className="mb-3 text-xl font-semibold">{category}</h2>
            <ul className="grid gap-3">
              {list.map((a) => (
                <li key={a.key} className={`${card} flex flex-wrap items-center gap-4`}>
                  <div className="min-w-0 flex-1 basis-64">
                    <h3 className="text-lg font-semibold break-words">
                      <Link to={`/admin/automations/${a.key}`} className="hover:underline">{a.name}</Link>
                      {!a.sending && (
                        <span className="ml-2 align-middle">
                          <Badge tone="gray">Not sending yet</Badge>
                        </span>
                      )}
                    </h3>
                    <p className="text-sm">{a.when}</p>
                    <p className="mt-1 text-sm break-words opacity-80">Subject: {a.subject}</p>
                    <p className="mt-1 text-sm opacity-80">
                      {a.edited && a.updatedAt
                        ? `Wording edited ${formatWhen(a.updatedAt)}${a.updatedBy ? ` by ${a.updatedBy}` : ""}.`
                        : "Original wording."}
                      {a.lastSent ? ` Last sent ${formatWhen(a.lastSent)}.` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/admin/automations/${a.key}`} className={primaryButton}>Edit</Link>
                    <Link to={`/admin/automations/${a.key}/tracking`} className={`${secondaryButton} py-2`}>Tracking</Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
