import { Link } from "react-router";

import { Badge, card, formatWhen, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { EmailTabs, emailTabClass } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { AUTOMATION_CATEGORIES, AUTOMATIONS, automationsPath, categorySlug, findAutomation } from "~/lib/automations";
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
  const saved = findAutomation(params.get("saved"));
  const reset = findAutomation(params.get("reset"));
  // Saving an email comes back to the tab it's on.
  const category = (saved ?? reset)?.category ?? AUTOMATION_CATEGORIES.find((c) => categorySlug(c) === params.get("tab")) ?? AUTOMATION_CATEGORIES[0];
  return {
    privileges: [...privileges],
    category,
    automations: AUTOMATIONS.filter((a) => a.category === category).map((a) => {
      const text = texts.get(a.key)!;
      return { key: a.key, name: a.name, when: a.when, sending: a.sending, subject: text.subject, edited: text.edited, updatedAt: text.updatedAt, updatedBy: text.updatedBy, lastSent: sent.get(a.key) ?? null };
    }),
    saved: saved?.name ?? null,
    reset: reset?.name ?? null,
  };
}

/** Emails → Automations: the emails the app sends by itself, a tab for each category, each with Edit and Tracking. */
export default function Automations({ loaderData }: Route.ComponentProps) {
  const { automations, category, saved, reset } = loaderData;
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
      <nav
        aria-label="Automations"
        className="mb-6 grid grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:grid-cols-4 dark:border-brand-24363b dark:bg-brand-12201f"
      >
        {AUTOMATION_CATEGORIES.map((c) => (
          <Link key={c} to={automationsPath(c)} preventScrollReset aria-current={c === category ? "page" : undefined} className={emailTabClass(c === category)}>
            {c}
          </Link>
        ))}
      </nav>
      <ul className="grid gap-3">
        {automations.map((a) => (
          <li key={a.key} className={`${card} flex flex-wrap items-center gap-4`}>
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-semibold break-words">
                <Link to={`/admin/automations/${a.key}`} className="hover:underline">{a.name}</Link>
                {!a.sending && (
                  <span className="ml-2 align-middle">
                    <Badge tone="gray">Not sending yet</Badge>
                  </span>
                )}
              </h2>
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
    </>
  );
}
