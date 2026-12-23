import { data, Link } from "react-router";

import { formatWhen, primaryButton } from "~/components/admin-ui";
import { StatGrid } from "~/components/email-stats";
import { EmailTabs } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { automationsPath, findAutomation } from "~/lib/automations";
import { recentSends } from "~/lib/automations.server";
import { emailStats, linkClicks } from "~/lib/campaigns.server";
import { rate } from "~/lib/campaigns";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/automation-tracking";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Tracking: ${loaderData?.name ?? "Automation"} · Automations · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const automation = findAutomation(params.key);
  if (!automation) throw data("Not found", { status: 404 });
  const db = services.db();
  const [stats, links, recent, privileges] = await Promise.all([
    emailStats(db, db`s.automation = ${automation.key}`),
    linkClicks(db, db`s.automation = ${automation.key}`),
    recentSends(db, automation.key),
    services.privileges(),
  ]);
  return {
    key: automation.key,
    name: automation.name,
    category: automation.category,
    when: automation.when,
    sending: automation.sending,
    stats,
    links,
    recent,
    privileges: [...privileges],
    tracking: services.settings.postmarkWebhookSecret !== null,
  };
}

/**
 * One automation's tracking: totals of sent, delivered, opened, clicked and bounced, the links
 * clicked, and its latest emails with whether each arrived, for answering "did my email come?".
 */
export default function AutomationTracking({ loaderData }: Route.ComponentProps) {
  const { stats, links, recent } = loaderData;
  return (
    <>
      <EmailTabs privileges={loaderData.privileges} />
      <p className="mb-2">
        <Link to={automationsPath(loaderData.category)} className="underline">← Automations</Link>
      </p>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold">Tracking: {loaderData.name}</h2>
          <p className="mt-1 max-w-[68ch]">{loaderData.when}</p>
        </div>
        <Link to={`/admin/automations/${loaderData.key}`} className={primaryButton}>Edit</Link>
      </div>
      {!loaderData.sending && <p className="mt-3 text-sm opacity-80">The app doesn't send this one yet, so there's nothing to count.</p>}
      {loaderData.sending && !loaderData.tracking && (
        <p className="mt-3 text-sm">Postmark's tracking webhook isn't set up yet, so deliveries, opens and clicks aren't coming in.</p>
      )}
      <StatGrid stats={stats} />
      {links.length > 0 && (
        <section aria-labelledby="links" className="mt-8">
          <h3 id="links" className="text-lg font-semibold">Links clicked</h3>
          <ul className="mt-2 grid gap-1 text-sm">
            {links.map((l) => (
              <li key={l.link} className="break-all">
                {l.link}: <strong>{l.people}</strong> ({rate(l.people, stats.sent)})
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="recent" className="mt-8">
        <h3 id="recent" className="text-lg font-semibold">Latest emails</h3>
        {recent.length === 0 ? (
          <p className="mt-2">None sent yet.</p>
        ) : (
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-brand-c9dadc dark:border-brand-24363b">
                <th className="py-2 pr-4 font-semibold">To</th>
                <th className="py-2 pr-4 font-semibold">Sent</th>
                <th className="py-2 font-semibold">Arrived</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r, i) => (
                <tr key={i} className="border-b border-brand-c9dadc/60 dark:border-brand-24363b/60">
                  <td className="py-2 pr-4 break-all">{r.email}</td>
                  <td className="py-2 pr-4">{formatWhen(r.sentAt, { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className="py-2">{r.error ? `Not sent: ${r.error}` : r.bounced ? "Bounced" : r.delivered ? "Yes" : "Waiting"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
