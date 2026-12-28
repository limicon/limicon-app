import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";

import { dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { DoubleBooked } from "~/components/double-booked";
import { ConfirmButton } from "~/components/confirm-button";
import { GuestField } from "~/components/guest-field";
import { LinkedText } from "~/components/linked-text";
import { DURATIONS, durationLabel, EVENT_DESCRIPTION_MAX, EVENT_PLACE_MAX, EVENT_TITLE_MAX, eventKey, repeatLabel, REPEATS, wholeDays, type Repeat, type AdminEvent, type EventErrors, type EventGuest } from "~/lib/admin-events";
import { parseDate } from "~/lib/calendar";
import { dayHeading, fullTimeRange, zoneName } from "~/lib/format-time";
import { peopleCount } from "~/lib/inbox-groups";
import { instantToZoned } from "~/lib/zoned-time";

export type EventOutcome = { ok: true } | { ok: false; errors?: EventErrors; problem?: string };

/** A pop-up over the Calendar page, open for as long as it's shown. */
export function Dialog({ labelledBy, onClose, children }: { labelledBy: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el?.open) el?.showModal();
    // Closed while it's still on the page, so the browser puts focus back on what opened it.
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={labelledBy}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100%-2rem))] overflow-y-auto rounded-lg bg-white p-6 text-left backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}

/** Closes the pop-up once its form has been saved. */
function useSaved(fetcher: { state: string; data?: EventOutcome }, onClose: () => void) {
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onClose();
  }, [fetcher.state, fetcher.data]); // eslint-disable-line react-hooks/exhaustive-deps
}

const SCOPES = [
  { value: "one", label: "Only this date" },
  { value: "later", label: "This and later dates" },
  { value: "all", label: "Every date" },
] as const;
type Scope = (typeof SCOPES)[number]["value"];

/** What the viewer is already booked for at a time the form has, asked for as it changes. */
function useClashes(key: string, time: { date: string; time: string; minutes: string; zone: string }): string[] {
  const { load, data } = useFetcher<{ clashes: string[] }>();
  const query = new URLSearchParams({ key, ...time }).toString();
  useEffect(() => {
    // A date being typed passes through others on the way.
    const timer = window.setTimeout(() => void load(`/admin/schedule/busy?${query}`), 250);
    return () => window.clearTimeout(timer);
  }, [load, query]);
  return data?.clashes ?? [];
}

/** Adds an event at the date and time clicked, or changes `event`. Times are in `zone`, the viewer's. */
export function EventForm({ event, date, time, zone, options, me, invites, onClose }: {
  event: AdminEvent | null;
  date: string;
  time: string;
  zone: string;
  options: readonly EventGuest[];
  /** The viewer as a guest, on a new event from the start. */
  me: EventGuest | null;
  /** Whether Google invitations are set up. */
  invites: boolean;
  onClose: () => void;
}) {
  const fetcher = useFetcher<EventOutcome>();
  useSaved(fetcher, onClose);
  const id = useId();
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => title.current?.focus(), []);
  const busy = fetcher.state !== "idle";
  const failed = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data : null;
  const errors = failed?.errors ?? {};
  const days = event?.allDay ? wholeDays(event) : null;
  const starts = days ? { date: days.first, time } : event ? instantToZoned(new Date(event.startsAt), zone) : { date, time };
  const minutes = event && !days ? Math.round((new Date(event.endsAt).getTime() - new Date(event.startsAt).getTime()) / 60_000) : 60;
  const [when, setWhen] = useState({ date: starts.date, time: starts.time, minutes: String(minutes) });
  const [allDay, setAllDay] = useState(Boolean(days));
  const [lastDay, setLastDay] = useState(days?.last ?? starts.date);
  // Nothing takes up a whole day, so an all-day event clashes with nothing.
  const booked = useClashes(event ? eventKey(event) : "", { ...when, zone });
  const clashes = allDay ? [] : booked;
  const [repeat, setRepeat] = useState<Repeat | "">(event?.repeat ?? "");
  const [scope, setScope] = useState<Scope>("one");
  // One date on its own can't repeat, so how it repeats is asked only when changing more.
  const asksRepeat = !event?.repeat || scope !== "one";
  const firstDate = parseDate(when.date) ?? starts.date;
  const lengths = [...new Set<number>([...DURATIONS, minutes])].sort((a, b) => a - b);
  const label = "block text-sm font-medium";
  const described = (name: keyof EventErrors, also?: string) => [errors[name] ? `${id}-${name}-error` : null, also].filter(Boolean).join(" ") || undefined;

  return (
    <Dialog labelledBy={`${id}-heading`} onClose={onClose}>
      <fetcher.Form method="post" action="/admin/schedule" className="grid gap-4">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="zone" value={allDay && event?.allDay ? event.timeZone : zone} />
        {event && <input type="hidden" name="id" value={event.id} />}
        {event && <input type="hidden" name="on" value={event.on} />}
        <h2 id={`${id}-heading`} className="text-lg font-semibold">{event ? "Edit event" : "New event"}</h2>
        {event?.repeat && (
          <fieldset>
            <legend className={label}>This event repeats. Change:</legend>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
              {SCOPES.map(({ value, label: name }) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="scope" value={value} checked={scope === value} onChange={() => setScope(value)} className="size-4" />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div>
          <label htmlFor={`${id}-title`} className={label}>Title</label>
          <input ref={title} id={`${id}-title`} name="title" required maxLength={EVENT_TITLE_MAX} defaultValue={event?.title} aria-invalid={!!errors.title} aria-describedby={described("title")} className={`${inputClass} mt-1`} />
          <FieldError id={`${id}-title-error`} message={errors.title} />
        </div>
        <div>
          <label className="mb-2 flex w-fit items-center gap-2">
            <input type="checkbox" name="allDay" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-4" />
            All day
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor={`${id}-date`} className={label}>{allDay ? "First day" : "Date"}</label>
              <input id={`${id}-date`} name="date" type="date" required value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} aria-invalid={!!errors.when} aria-describedby={described("when", `${id}-zone`)} className={`${inputClass} mt-1`} />
            </div>
            {allDay ? (
              <div>
                <label htmlFor={`${id}-last`} className={label}>Last day</label>
                <input id={`${id}-last`} name="lastDay" type="date" required min={when.date} value={lastDay < when.date ? when.date : lastDay} onChange={(e) => setLastDay(e.target.value)} aria-invalid={!!errors.when} aria-describedby={described("when", `${id}-zone`)} className={`${inputClass} mt-1`} />
              </div>
            ) : (<>
            <div>
              <label htmlFor={`${id}-time`} className={label}>Starts</label>
              <input id={`${id}-time`} name="time" type="time" required value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} aria-invalid={!!errors.when} aria-describedby={described("when", `${id}-zone`)} className={`${inputClass} mt-1`} />
            </div>
            <div>
              <label htmlFor={`${id}-minutes`} className={label}>Lasts</label>
              <select id={`${id}-minutes`} name="minutes" value={when.minutes} onChange={(e) => setWhen({ ...when, minutes: e.target.value })} className={`${inputClass} mt-1`}>
                {lengths.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}
              </select>
            </div>
            </>)}
          </div>
          <p id={`${id}-zone`} className="mt-1 text-xs opacity-80">{allDay ? "It shows on the same dates for everyone." : <>Your time, {zoneName(zone)}. Guests see it in theirs.</>}</p>
          <FieldError id={`${id}-when-error`} message={errors.when} />
          <div role="status"><DoubleBooked clashes={clashes} booked={false} className="mt-2" /></div>
        </div>
        {asksRepeat && (
          <div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${id}-repeat`} className={label}>Repeats</label>
                <select id={`${id}-repeat`} name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat | "")} className={`${inputClass} mt-1`}>
                  <option value="">Doesn&apos;t repeat</option>
                  {REPEATS.map((r) => <option key={r} value={r}>{repeatLabel(r, firstDate)}</option>)}
                </select>
              </div>
              {repeat && (
                <div>
                  <label htmlFor={`${id}-until`} className={label}>Last day (optional)</label>
                  <input id={`${id}-until`} name="until" type="date" defaultValue={event?.repeatUntil ?? ""} aria-invalid={!!errors.repeat} aria-describedby={described("repeat")} className={`${inputClass} mt-1`} />
                </div>
              )}
            </div>
            <FieldError id={`${id}-repeat-error`} message={errors.repeat} />
          </div>
        )}
        <div>
          <label htmlFor={`${id}-guests`} className={label}>Guests</label>
          <div className="mt-1">
            <GuestField id={`${id}-guests`} options={options} initial={event ? event.guests : me ? [me] : []} describedBy={described("guests", `${id}-guests-help`)} />
          </div>
          <p id={`${id}-guests-help`} className="mt-1 text-xs opacity-80">
            {invites ? "Google emails each guest an invitation, and tells them if this changes." : "Google invitations aren't set up here, so nobody is emailed."}
          </p>
          <FieldError id={`${id}-guests-error`} message={errors.guests} />
        </div>
        <div>
          <label htmlFor={`${id}-link`} className={label}>Video link</label>
          <input id={`${id}-link`} name="meetingLink" inputMode="url" placeholder="https://zoom.us/j/…" defaultValue={event?.meetingLink ?? ""} aria-invalid={!!errors.meetingLink} aria-describedby={described("meetingLink")} className={`${inputClass} mt-1`} />
          <FieldError id={`${id}-meetingLink-error`} message={errors.meetingLink} />
        </div>
        <div>
          <label htmlFor={`${id}-place`} className={label}>Place (optional)</label>
          <input id={`${id}-place`} name="place" maxLength={EVENT_PLACE_MAX} defaultValue={event?.place ?? ""} aria-invalid={!!errors.place} aria-describedby={described("place")} className={`${inputClass} mt-1`} />
          <FieldError id={`${id}-place-error`} message={errors.place} />
        </div>
        <div>
          <label htmlFor={`${id}-description`} className={label}>Description</label>
          <textarea id={`${id}-description`} name="description" rows={4} maxLength={EVENT_DESCRIPTION_MAX} defaultValue={event?.description ?? ""} aria-invalid={!!errors.description} aria-describedby={described("description")} className={`${inputClass} mt-1`} />
          <FieldError id={`${id}-description-error`} message={errors.description} />
        </div>
        {failed?.problem && <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{failed.problem}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}

/** An all-day event's days in words. */
const dayRange = ({ first, last }: { first: string; last: string }) => `${dayHeading(first)}${last > first ? ` to ${dayHeading(last)}` : ""}, all day`;

/** An event's details, with Edit and Delete for anyone on the team. `clashes` are what else the viewer is booked for then. */
export function EventDetails({ event, clashes, zone, onEdit, onClose }: { event: AdminEvent; clashes: string[]; zone: string; onEdit: () => void; onClose: () => void }) {
  const fetcher = useFetcher<EventOutcome>();
  useSaved(fetcher, onClose);
  const id = useId();
  const [now] = useState(() => Date.now());
  const [scope, setScope] = useState<Scope>("one");
  const ahead = new Date(event.endsAt).getTime() > now || Boolean(event.repeat);
  return (
    <Dialog labelledBy={`${id}-heading`} onClose={onClose}>
      <div className="grid gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`${id}-heading`} className="text-lg font-semibold [overflow-wrap:anywhere]">{event.title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-m-1 grid size-9 shrink-0 place-items-center rounded-lg text-xl hover:bg-black/5 dark:hover:bg-white/10">
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div>
          <p>{event.allDay ? dayRange(wholeDays(event)) : fullTimeRange(event.startsAt, event.endsAt, zone)}</p>
          {event.place && <p className="[overflow-wrap:anywhere]"><LinkedText text={event.place} /></p>}
          {event.repeat && <p className="text-sm">{repeatLabel(event.repeat, event.on)}{event.repeatUntil && `, until ${dayHeading(event.repeatUntil)}, ${event.repeatUntil.slice(0, 4)}`}</p>}
        </div>
        <DoubleBooked clashes={clashes} />
        {event.meetingLink && (
          <p className="[overflow-wrap:anywhere]">
            <a href={event.meetingLink} target="_blank" rel="noreferrer" className={`${primaryButton} inline-block`}>Join</a>
            <span className="mt-1 block text-sm opacity-80"><LinkedText text={event.meetingLink} /></span>
          </p>
        )}
        {event.description && <p className="whitespace-pre-line [overflow-wrap:anywhere]"><LinkedText text={event.description} /></p>}
        <div>
          <h3 className="text-sm font-semibold">Guests</h3>
          {event.guests.length ? (
            <ul className="mt-1 flex flex-wrap gap-2">
              {event.guests.map((g) => (
                <li key={g.key} className="rounded-full bg-brand-e2e8e9 px-3 py-1 text-sm [overflow-wrap:anywhere] dark:bg-brand-24363b">{g.name}{g.kind === "group" && ` (${peopleCount(g.people ?? 0)})`}</li>
              ))}
            </ul>
          ) : <p className="text-sm">Nobody invited yet.</p>}
        </div>
        {event.createdBy && <p className="text-sm opacity-80">Added by {event.createdBy}</p>}
        {fetcher.data && !fetcher.data.ok && <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{fetcher.data.problem}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onEdit} className={primaryButton}>Edit</button>
          <fetcher.Form method="post" action="/admin/schedule" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={event.id} />
            <input type="hidden" name="on" value={event.on} />
            {event.repeat && (
              <select name="scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)} aria-label="Which dates to delete" className={`${inputClass} !w-auto`}>
                {SCOPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            )}
            <ConfirmButton name="intent" value="delete" disabled={fetcher.state !== "idle"} className={dangerButton}
              message={`Delete “${event.title}”${event.repeat ? { one: " on this date only", later: " on this date and every later one", all: " on every date, past ones too" }[scope] : ""}?${ahead && event.guests.length ? " Its guests are told it's cancelled." : ""}`}>
              Delete
            </ConfirmButton>
          </fetcher.Form>
        </div>
      </div>
    </Dialog>
  );
}
