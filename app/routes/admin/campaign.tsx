import { useState } from "react";
import { data, Link } from "react-router";

import { formatWhen, secondaryButton } from "~/components/admin-ui";
import { StatGrid } from "~/components/email-stats";
import { EmailPreview } from "~/components/email-preview";
import { EmailTabs } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { becauseLine, campaignContent, isAudience, rate } from "~/lib/campaigns";
import { emailStats, getCampaign, linkClicks } from "~/lib/campaigns.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/campaign";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.campaign.subject ?? "Campaign"} · Campaigns · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  if (!isUuid(params.campaignId)) throw data("Not found", { status: 404 });
  const campaign = await getCampaign(db, params.campaignId);
  if (!campaign) throw data("Not found", { status: 404 });
  const [stats, links, privileges] = await Promise.all([emailStats(db, db`s.campaign_id = ${campaign.id}`), linkClicks(db, db`s.campaign_id = ${campaign.id}`), services.privileges()]);
  const { edition } = await services.membership();
  const because = isAudience(campaign.audience) ? becauseLine(campaign.audience, edition?.year ?? null) : "You're getting this email because you're on one of Limicon's lists.";
  return { campaign, because, stats, links, privileges: [...privileges], origin: services.settings.appUrl, tracking: services.settings.postmarkWebhookSecret !== null };
}

/** One sent campaign's tracking: how many it reached, opened it, clicked each link, and unsubscribed. Totals only, never who. */
export default function Campaign({ loaderData }: Route.ComponentProps) {
  const { campaign, stats, links, tracking } = loaderData;
  const [previewing, setPreviewing] = useState(false);
  const content = campaignContent({ subject: campaign.subject, body: campaign.body, because: loaderData.because, origin: loaderData.origin }, null, "#");
  return (
    <>
      <EmailTabs privileges={loaderData.privileges} />
      <p className="mb-2">
        <Link to="/admin/campaigns#sent" className="underline">← Campaigns</Link>
      </p>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold break-words">{campaign.subject}</h2>
          <p className="opacity-80">
            To {campaign.audienceLabel} · {formatWhen(campaign.sentAt, { dateStyle: "medium", timeStyle: "short" })}
            {campaign.sentBy ? ` · by ${campaign.sentBy}` : ""}
          </p>
        </div>
        <button type="button" onClick={() => setPreviewing(true)} className={`${secondaryButton} py-2`}>View the email</button>
      </div>
      {!tracking && (
        <p className="mt-4 max-w-[68ch] text-sm">
          Postmark's tracking webhook isn't set up yet, so opens, clicks and unsubscribes aren't coming in.
        </p>
      )}
      <StatGrid stats={stats} />
      <section aria-labelledby="links" className="mt-8">
        <h3 id="links" className="text-lg font-semibold">Links clicked</h3>
        {links.length === 0 ? (
          <p className="mt-2">No clicks yet.</p>
        ) : (
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-brand-c9dadc dark:border-brand-24363b">
                <th className="py-2 pr-4 font-semibold">Link</th>
                <th className="py-2 font-semibold">People who clicked</th>
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.link} className="border-b border-brand-c9dadc/60 dark:border-brand-24363b/60">
                  <td className="py-2 pr-4 break-all">{l.link}</td>
                  <td className="py-2">{l.people} ({rate(l.people, stats.sent)})</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <EmailPreview open={previewing} onClose={() => setPreviewing(false)} subject={content.subject} html={content.html} note="As sent, with {first name} as “there”." />
    </>
  );
}
