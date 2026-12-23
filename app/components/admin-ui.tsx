/** Small pieces shared by the admin console's pages. */

export const card = "rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f";

/** A fieldset's legend, floated so the browser puts it inside the box rather than across its top border. */
export const boxLegend = "float-left w-full font-semibold";

export const inputClass =
  "w-full rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e aria-[invalid=true]:border-[#B3261E]";

export const primaryButton =
  "rounded-lg bg-brand-15383f px-4 py-2 font-semibold text-warm-f3e6d7 disabled:opacity-50 dark:bg-warm-f3e6d7 dark:text-brand-15383f";

export const secondaryButton =
  "rounded-lg border border-brand-15383f px-3 py-1.5 text-sm font-semibold hover:bg-brand-15383f/5 dark:border-brand-8cc7d3 dark:hover:bg-white/5";

export const dangerButton = "rounded-lg px-3 py-1.5 text-sm font-semibold text-[#B3261E] hover:bg-[#B3261E]/10 dark:text-[#F2B8B5]";

export function PageHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-3xl font-semibold">{title}</h1>
      {children && <div className="mt-2 max-w-[68ch]">{children}</div>}
    </header>
  );
}

/** What's wrong with one field, announced to screen readers when it appears. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert"className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">
      {message}
    </p>
  );
}

/** A confirmation or problem after a post, announced to screen readers. */
export function Notice({ tone = "ok", children }: { tone?: "ok" | "problem"; children: React.ReactNode }) {
  const colors =
    tone === "ok"
      ? "border-brand-8cc7d3 bg-brand-e6f5f6 text-brand-15383f"
      : "border-[#E8B4B0] bg-[#FCEDEC] text-[#5C1712]";
  return (
    <div role={tone === "ok" ? "status" : "alert"} className={`mb-6 rounded-lg border p-4 ${colors}`}>
      {children}
    </div>
  );
}

export function Badge({ tone, children }: { tone: "green" | "amber" | "gray" | "blue"; children: React.ReactNode }) {
  const colors = {
    green: "bg-[#CDEBE3] text-[#0F4A3C]",
    amber: "bg-[#F9DCBD] text-[#5A3612]",
    gray: "bg-brand-e2e8e9 text-brand-2f4447",
    blue: "bg-[#D6E6F5] text-[#173A5C]",
  }[tone];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${colors}`}>{children}</span>;
}

/**
 * A date, in UTC unless `options.timeZone` says otherwise, so the server-rendered page and the
 * browser agree.
 */
export function formatWhen(value: Date | string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(value));
}
