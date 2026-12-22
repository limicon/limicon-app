import { useId, useState } from "react";
import { Form } from "react-router";

import { Dialog } from "~/components/admin-event-dialog";
import { primaryButton, secondaryButton } from "~/components/admin-ui";

type Access = "busy" | "full";

const ACCESS = [
  { value: "busy", label: "Only when I'm busy", help: "Your main calendar's times, marked “Busy”. Google never tells Limicon what they are." },
  { value: "full", label: "My full calendar", help: "Event names and times, from the calendars ticked in your Google Calendar. Google's permission covers their details too, and Google warns that it hasn't reviewed this app yet." },
] as const;

/**
 * The button for the viewer's own Google Calendar. What it shares, and disconnecting it, are in the
 * pop-up it opens, which leaves the page to the calendar. `access` is their last choice. Key it by
 * `status`, so the pop-up closes once they've disconnected.
 */
export function OwnCalendar({ status, access }: { status: "none" | "broken" | "connected"; access: Access }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const connected = status === "connected";
  const name = connected ? "Google Calendar settings" : status === "broken" ? "Reconnect my Google Calendar" : "Connect my Google Calendar";
  const close = <button type="button" onClick={() => setOpen(false)} className={secondaryButton}>{connected ? "Close" : "Cancel"}</button>;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={connected ? "text-sm underline" : secondaryButton}>{name}</button>
      {open && (
        <Dialog labelledBy={`${id}-heading`} onClose={() => setOpen(false)}>
          <h2 id={`${id}-heading`} className="text-lg font-semibold">{name}</h2>
          {connected ? (
            <Form method="post" action="/admin/schedule/google">
              <p className="mt-2">
                {access === "busy"
                  ? "Limicon sees only when you're busy on your main calendar, team meetings included."
                  : "Limicon can read your calendars, and shows your event names and times."}
              </p>
              <p className="mt-2">Only you see them here, and Limicon can&apos;t change them. To choose again, disconnect and connect.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="submit" name="intent" value="disconnect" className={secondaryButton}>Disconnect my Google Calendar</button>
                {close}
              </div>
            </Form>
          ) : (
            <Form method="post" action="/admin/schedule/google" reloadDocument>
              {status === "broken" && <p className="mt-2">Google stopped sharing your calendar with Limicon.</p>}
              <fieldset className="mt-3">
                <legend className="font-semibold">What should Limicon see?</legend>
                <div className="mt-2 grid gap-3">
                  {ACCESS.map(({ value, label, help }) => (
                    <label key={value} className="flex items-start gap-2">
                      <input type="radio" name="access" value={value} defaultChecked={value === access} aria-describedby={`${id}-${value}`} className="mt-1 size-4 shrink-0" />
                      <span>
                        {label}
                        <span id={`${id}-${value}`} className="block text-sm opacity-80">{help}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="mt-4 text-sm opacity-80">Only you see it here, and Limicon can&apos;t change it.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="submit" name="intent" value="connect" className={primaryButton}>Continue to Google</button>
                {close}
              </div>
            </Form>
          )}
        </Dialog>
      )}
    </>
  );
}
