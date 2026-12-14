import { useRef } from "react";
import { Form, Link, useNavigation } from "react-router";

import { card, dangerButton, secondaryButton } from "~/components/admin-ui";

/**
 * Settings' "Deactivate my account" (AUTH-4). It says "deactivate" rather than "delete" because
 * the team keeps the account's data, and its dialog says what's kept before anything happens.
 * The only admin can't, so the team always keeps one (`deactivateAccount`).
 */
export function DeactivateAccount({ onlyAdmin, problem }: { onlyAdmin: boolean; problem?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useNavigation().state !== "idle";
  return (
    <section aria-labelledby="deactivate-heading" className={`${card} mt-6`}>
      <h2 id="deactivate-heading" className="text-xl font-semibold">Deactivate my account</h2>
      <p className="mt-2">
        This closes your account and hides your profile. Your information isn't deleted: the Organizing Team keeps it.
      </p>
      {problem && <p role="alert" className="mt-3 text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
      {onlyAdmin ? (
        <p className="mt-3 text-sm">
          You're the only admin, so you can't deactivate your account until someone else is one. You can make someone
          an admin on the <Link to="/admin/team" className="underline">Team page</Link>.
        </p>
      ) : (
        <>
          <button type="button" onClick={() => dialog.current?.showModal()} disabled={busy} className={`${dangerButton} mt-4 border border-current`}>
            Deactivate my account
          </button>
          <dialog
            ref={dialog}
            aria-labelledby="deactivate-title"
            className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
          >
            <Form method="post" onSubmit={() => dialog.current?.close()}>
              <input type="hidden" name="intent" value="deactivate" />
              <h2 id="deactivate-title" className="text-lg font-semibold">Deactivate your account?</h2>
              <ul className="mt-3 grid list-disc gap-2 pl-5">
                <li>You'll be signed out, and you won't be able to open the Members area, even with a ticket.</li>
                <li>Other members won't be able to open your profile. Your posts and comments stay, with your name.</li>
                <li>
                  Sessions you host that haven't ended come off the calendar, and their RSVPs are removed. You'll no
                  longer co-host anyone else's.
                </li>
                <li>You'll be removed from any roles you hold, such as Admin.</li>
                <li>Your RSVPs and waitlist spots for sessions that haven't ended are cancelled.</li>
                <li>The Organizing Team keeps your account and its information. This doesn't delete your data.</li>
                <li>
                  Only the Organizing Team can reactivate your account. To ask, email team@limicon.org. Your roles,
                  RSVPs and hosting won't come back automatically.
                </li>
              </ul>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className={`${dangerButton} border border-current`}>Deactivate my account</button>
                <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
              </div>
            </Form>
          </dialog>
        </>
      )}
    </section>
  );
}
