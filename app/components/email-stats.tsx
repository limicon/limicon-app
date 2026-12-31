import { card } from "~/components/admin-ui";
import { rate, type EmailStats } from "~/lib/campaigns";

/** The counts as boxes, each with its share of the emails sent. For campaigns and automations. */
export function StatGrid({ stats }: { stats: EmailStats }) {
  const boxes: { label: string; value: number; help: string }[] = [
    { label: "Sent", value: stats.sent, help: stats.failed ? `Postmark refused ${stats.failed} more` : "Accepted by Postmark" },
    { label: "Delivered", value: stats.delivered, help: rate(stats.delivered, stats.sent) },
    { label: "Opened", value: stats.opened, help: rate(stats.opened, stats.sent) },
    { label: "Clicked a link", value: stats.clicked, help: rate(stats.clicked, stats.sent) },
    { label: "Unsubscribed", value: stats.unsubscribed, help: rate(stats.unsubscribed, stats.sent) },
    { label: "Bounced or marked spam", value: stats.bounced + stats.spam, help: rate(stats.bounced + stats.spam, stats.sent) },
  ];
  return (
    <dl className="mt-6 grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-3">
      {boxes.map((b) => (
        <div key={b.label} className={`${card} p-4`}>
          <dt className="text-sm opacity-80">{b.label}</dt>
          <dd className="text-2xl font-semibold">{b.value}</dd>
          <dd className="text-sm opacity-80">{b.help}</dd>
        </div>
      ))}
    </dl>
  );
}
