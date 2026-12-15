import { useEffect, useId, useState } from "react";
import { Link } from "react-router";

import { NewChatDialog, NewGroupDialog } from "~/components/new-chat-dialog";
import { Avatar, Icon } from "~/components/profile-ui";
import { usePopover } from "~/components/use-popover";
import { noteLiveBuild, startLiveBuildPoll } from "~/components/use-stale-tab";
import type { Notification } from "~/lib/community.server";
import type { IconName } from "~/lib/icons";

const CHECK_EVERY_MS = 20_000;

export type AlertCounts = { notifications: number; messages: number };

/**
 * The numbers on the bell and chat icon. They start from the page's own data, and while the tab is
 * visible they're checked every 20 seconds, without reloading the page. `clearNotifications`
 * takes the bell's number away once its pop-up has been seen.
 */
export function useAlertCounts(loaded: AlertCounts) {
  const [counts, setCounts] = useState(loaded);
  useEffect(() => {
    // The page has newer numbers than any check still on its way.
    let stopped = false;
    setCounts(loaded);
    // These checks report the live build, so the tab needn't ask /version as well.
    const stopLiveBuildPoll = startLiveBuildPoll();
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/members/alerts", { headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const { build, ...latest } = (await response.json()) as AlertCounts & { build?: unknown };
        noteLiveBuild(build);
        if (!stopped) setCounts(latest);
      } catch {
        // Offline or between deploys: the next check tries again.
      }
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      stopLiveBuildPoll();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
    // Each load of the layout's data makes a new object, so this runs again for every load.
  }, [loaded]);
  return { counts, clearNotifications: () => setCounts((current) => ({ ...current, notifications: 0 })) };
}

type Tone = "light" | "dark";

/** A header icon's button, with its number in red over the top right corner. */
function AlertButton({ icon, label, count, tone, buttonRef, open, controls, onClick }: {
  icon: IconName;
  label: string;
  count: number;
  tone: Tone;
  buttonRef: React.Ref<HTMLButtonElement>;
  open: boolean;
  controls: string;
  onClick: () => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={count ? `${label}, ${count} new` : label}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onClick}
      className={`relative grid size-10 place-items-center rounded-full ${tone === "dark" ? "hover:bg-white/10" : "hover:bg-brand-15383f/10 dark:hover:bg-white/10"}`}
    >
      <Icon name={icon} className="size-6" />
      {count > 0 && (
        <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-[#B3261E] px-1 text-center text-xs leading-5 font-bold text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

// On a phone the pop-up spans the screen under the header; from tablet up it hangs from its icon.
const popover =
  "z-40 mt-2 rounded-lg border border-brand-c9dadc bg-white text-brand-15383f shadow-lg dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0";

/** The chat icon. Its pop-up starts a new chat or group, or opens the member's chats. */
export function ChatMenu({ count, tone = "light" }: { count: number; tone?: Tone }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const [starting, setStarting] = useState<"chat" | "group" | null>(null);
  const start = (kind: "chat" | "group") => {
    setOpen(false);
    setStarting(kind);
  };
  const close = () => setStarting(null);
  const id = useId();
  const item = "block w-full px-4 py-2 text-left font-medium hover:bg-brand-15383f/10 focus-visible:bg-brand-15383f/10 dark:hover:bg-white/10";
  return (
    <div ref={box} className="relative">
      <AlertButton icon="message" label="Chats" count={count} tone={tone} buttonRef={button} open={open} controls={id} onClick={() => setOpen(!open)} />
      {open && (
        <ul id={id} className={`${popover} absolute right-0 w-48 overflow-hidden py-1`}>
          <li>
            <button type="button" className={item} onClick={() => start("chat")}>New chat</button>
          </li>
          <li>
            <button type="button" className={item} onClick={() => start("group")}>New group chat</button>
          </li>
          <li><Link to="/members/chats" className={item} onClick={() => setOpen(false)}>View chats</Link></li>
        </ul>
      )}
      <NewChatDialog open={starting === "chat"} onClose={close} />
      <NewGroupDialog open={starting === "group"} onClose={close} />
    </div>
  );
}

const what: Record<Notification["kind"], string> = {
  mention: "mentioned you",
  everyone: "tagged everyone",
  comment: "commented on your post",
  reply: "replied to your comment",
  report: "reported a comment",
  incident: "sent an incident report",
};

function where(n: Notification) {
  if (n.incident) return "";
  if (n.report) return ` by ${n.report.subjectName}`;
  const place = n.place === "updates" ? " on Updates" : "";
  if (n.kind === "comment" || n.kind === "reply") return place;
  return (n.commentId ? " in a comment" : " in a post") + place;
}

/** Community notifications open the post alone, Updates ones the Updates page at the comment, and reports the console. */
function href(n: Notification) {
  if (n.incident) return `/admin/incidents#incident-${n.incident.id}`;
  if (n.report) return `/admin/reports#report-${n.report.id}`;
  const anchor = n.commentId ? `#comment-${n.commentId}` : "";
  return n.place === "updates" ? `/members/updates${anchor || `#post-${n.postId}`}` : `/members/community?post=${n.postId}${anchor}`;
}

/** Saves what the member has seen or read. It finishes even when they've already followed a link. */
function save(intent: "seen" | "read" | "read-all", id: number) {
  const body = new FormData();
  body.set("intent", intent);
  body.set("id", String(id));
  return fetch("/members/alerts", { method: "POST", body, keepalive: true })
    .then((response) => response.ok)
    .catch(() => false);
}

/**
 * The bell. Its pop-up lists the member's notifications, as Facebook's does: opening it clears
 * the number, and each new one keeps a red dot until it's opened or all are marked read.
 */
export function NotificationBell({ count, onSeen, tone = "light" }: { count: number; onSeen: () => void; tone?: Tone }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const [loaded, setLoaded] = useState<{ notifications: Notification[]; zone: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const id = useId();

  async function show() {
    setOpen(true);
    setFailed(false);
    try {
      const response = await fetch("/members/alerts?list", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`Notifications: ${response.status}`);
      const latest = (await response.json()) as { notifications: Notification[]; zone: string };
      setLoaded(latest);
      const newest = Math.max(0, ...latest.notifications.map((n) => n.id));
      if (newest && (await save("seen", newest))) onSeen();
    } catch {
      setFailed(true);
    }
  }

  const list = loaded?.notifications ?? [];
  const markRead = (read: (n: Notification) => boolean) =>
    setLoaded((current) => current && { ...current, notifications: current.notifications.map((n) => (read(n) ? { ...n, read: true } : n)) });
  const when = (value: Date | string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: loaded?.zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  return (
    <div ref={box} className="relative max-sm:static">
      <AlertButton icon="bell" label="Notifications" count={count} tone={tone} buttonRef={button} open={open} controls={id}
        onClick={() => (open ? setOpen(false) : void show())} />
      {open && (
        <section id={id} aria-labelledby={`${id}-title`} className={`${popover} absolute right-0 w-96 max-sm:inset-x-3 max-sm:w-auto`}>
          <header className="flex items-center justify-between gap-3 border-b border-brand-c9dadc px-4 py-3 dark:border-brand-24363b">
            <h2 id={`${id}-title`} className="text-lg font-semibold">Notifications</h2>
            {list.some((n) => !n.read) && (
              <button type="button" className="text-sm font-semibold underline" onClick={async () => {
                const newest = Math.max(...list.map((n) => n.id));
                if (await save("read-all", newest)) markRead((n) => n.id <= newest);
                else setFailed(true);
              }}>
                Mark all as read
              </button>
            )}
          </header>
          {failed && <p role="alert" className="px-4 py-3">Something went wrong. Close this and try again.</p>}
          {!loaded && !failed && <p className="px-4 py-6">Loading…</p>}
          {loaded && list.length === 0 && <p className="px-4 py-6">Nothing yet. You'll hear here when someone comments on your post, replies to you or mentions you.</p>}
          {list.length > 0 && (
            <ul className="max-h-[min(32rem,70vh)] overflow-y-auto py-1">
              {list.map((n) => [n, n.report ?? n.incident] as const).map(([n, reported]) => (
                <li key={n.id}>
                  <Link
                    to={href(n)}
                    onClick={() => {
                      setOpen(false);
                      if (n.read) return;
                      markRead((other) => other.id === n.id);
                      void save("read", n.id);
                    }}
                    className="flex items-start gap-3 px-4 py-3 hover:bg-brand-15383f/10 focus-visible:bg-brand-15383f/10 dark:hover:bg-white/10"
                  >
                    <Avatar name={n.actorName} avatarKey={n.actorAvatarKey} className="size-10 text-sm" />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block">
                        <span className="font-semibold">{n.actorName}</span> {n.report?.kind === "post" ? "reported a post" : what[n.kind]}{where(n)}
                        {!n.read && <span className="sr-only"> (new)</span>}
                      </span>
                      {n.excerpt && <span className="mt-0.5 line-clamp-2 break-words opacity-80">“{n.excerpt}”</span>}
                      {reported && (
                        <span className="mt-0.5 block font-semibold">
                          {reported.addressedAt ? `✓ Addressed by ${reported.addressedByName} on ${when(reported.addressedAt)}` : "Not addressed yet"}
                        </span>
                      )}
                      <span className="mt-0.5 block opacity-70">{when(n.createdAt)}</span>
                    </span>
                    {!n.read && <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[#B3261E]" />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
