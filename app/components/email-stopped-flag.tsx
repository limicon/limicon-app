import { useState } from "react";
import { useFetcher, useRevalidator } from "react-router";

import { TemplateDialog, YesNo } from "~/components/template-dialogs";
import { canResubscribe, describeStopped, type StoppedEmail } from "~/lib/email-suppressions";
import type { action } from "~/routes/admin/users-resubscribe";

/**
 * A red flag on the Users page for someone Postmark stopped emailing. Choosing it asks whether the
 * team has their permission, and Yes starts their emails again (`/admin/users/resubscribe`).
 */
export function EmailStoppedFlag({ email, person, stopped, canChange }: { email: string; person: string; stopped: StoppedEmail[]; canChange: boolean }) {
  const [open, setOpen] = useState(false);
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const lines = describeStopped(stopped);
  const result = fetcher.data;
  const anyLiftable = stopped.some(canResubscribe);
  const flag = (
    <span className="inline-flex items-center gap-1 rounded-lg bg-[#F8D7D4] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-[#7A1C14]">
      <span aria-hidden="true">🚩</span> Unsubscribed
    </span>
  );
  if (!canChange) return <span title={lines.join("\n")}>{flag}</span>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg" aria-label={`${person} isn't getting some emails: ${lines.join("; ")}`}>
        {flag}
      </button>
      {/* The page reloads its list once the pop-up closes, so the flag stays until then (users.tsx). */}
      <TemplateDialog open={open} onClose={() => { setOpen(false); if (fetcher.data?.ok) void revalidator.revalidate(); }} title={`Resubscribe ${person}?`}>
        <p className="mt-2 text-sm">Postmark stopped sending to {email}:</p>
        <ul className="mt-1 list-disc pl-5 text-sm">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
        {result?.ok ? (
          <>
            <p role="status" className="mt-4 font-medium">
              {result.left.length === 0
                ? `✓ ${person} is resubscribed.`
                : `✓ Done, except ${describeStopped(result.left).join("; ")}. Postmark won't send to an address that marked an email as spam.`}
            </p>
            <div className="mt-5">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg underline">Close</button>
            </div>
          </>
        ) : anyLiftable ? (
          <>
            <p className="mt-4 font-semibold">Do you have permission from this person to resubscribe them?</p>
            <p className="mt-1 text-sm opacity-80">Only say yes if they asked for Limicon's emails again.</p>
            <YesNo
              working={fetcher.state === "idle" ? null : "Resubscribing…"}
              problem={result && !result.ok ? result.problem : null}
              onYes={() => fetcher.submit({ email, permission: "yes" }, { method: "post", action: "/admin/users/resubscribe" })}
              onNo={() => setOpen(false)}
            />
          </>
        ) : (
          <>
            <p className="mt-4 text-sm">They marked an email as spam, so Postmark won't send to this address again. They can sign up with another address.</p>
            <div className="mt-5">
              <button type="button" data-start-here onClick={() => setOpen(false)} className="rounded-lg underline">Close</button>
            </div>
          </>
        )}
      </TemplateDialog>
    </>
  );
}
