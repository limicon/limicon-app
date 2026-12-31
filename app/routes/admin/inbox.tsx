import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { data, Form, Link, useFetcher, useNavigation } from "react-router";

import { dangerButton, inputClass, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { useRowLink } from "~/components/use-row-link";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { ADMIN_TOPIC, DELETED_DAYS, listDate, parseFolder, snippet, threadStatus, topicLabel, type ThreadStatus } from "~/lib/inbox";
import {
  canSeeThread,
  claimThread,
  deleteThread,
  emptyDeleted,
  getMyTopics,
  listDrafts,
  listThreads,
  markRead,
  markUnread,
  restoreThread,
  setReplied,
  setStar,
  type ThreadRow,
} from "~/lib/inbox.server";
import { taskAccess } from "~/lib/tasks";
import { flagEmail, listEmailFlags, unflagEmail, type EmailFlag } from "~/lib/tasks.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/inbox";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Inbox · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const params = new URL(request.url).searchParams;
  const folder = parseFolder(params.get("folder"));
  const all = params.get("all") === "1";
  const search = (params.get("q") ?? "").trim().slice(0, 200);
  const [{ zone }, myTopics] = await Promise.all([getViewerZone(db, viewer, request.headers.get("Cookie")), getMyTopics(db, viewer)]);
  const now = new Date();
  const when = (d: Date) => listDate(new Date(d), now, zone);

  if (folder === "drafts") {
    const drafts = await listDrafts(db, viewer);
    return {
      viewer,
      folder,
      all,
      search,
      myTopics: myTopics.map(topicLabel),
      threads: [] as (ThreadRow & { when: string; preview: string; flag: EmailFlag | null })[],
      drafts: drafts.map((d) => ({
        id: d.id,
        href: d.threadId ? `/admin/inbox/${d.threadId}#reply` : `/admin/inbox/compose?draft=${d.id}`,
        to: d.threadTo ?? d.to,
        subject: d.threadSubject ?? d.subject,
        preview: snippet(d.body),
        when: when(d.updatedAt),
      })),
    };
  }
  const threads = await listThreads(db, { viewer, folder, all, search });
  const flags = await listEmailFlags(db, threads.map((t) => t.id));
  return {
    viewer,
    folder,
    all,
    search,
    myTopics: myTopics.map(topicLabel),
    threads: threads.map((t) => ({ ...t, when: when(folder === "deleted" ? t.deletedAt! : t.lastMessageAt), preview: snippet(t.snippet), flag: flags[t.id] ?? null })),
    drafts: [],
  };
}

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const form = await request.formData();
  if (form.get("intent") === "empty") {
    const upTo = new Date(String(form.get("upTo")));
    if (Number.isNaN(upTo.getTime())) throw data("Unknown time", { status: 400 });
    await emptyDeleted(db, viewer, upTo);
    return { ok: true };
  }
  const threadId = form.get("threadId");
  if (!isUuid(threadId)) throw data("Unknown email", { status: 400 });
  if (!(await canSeeThread(db, threadId, viewer))) throw data("No such email", { status: 404 });
  switch (form.get("intent")) {
    case "star":
      await setStar(db, threadId, viewer, form.get("on") === "1");
      break;
    // A flag means there's a to-do: it makes the email a task on the flagger's Tasks list.
    case "flag":
      if (form.get("on") === "1") await flagEmail(db, threadId, viewer);
      else await unflagEmail(db, threadId, { id: viewer, ...taskAccess(await services.privileges()) });
      break;
    case "replied":
      await setReplied(db, threadId, viewer, form.get("on") === "1");
      break;
    case "unread":
      await markUnread(db, threadId);
      break;
    case "read":
      await markRead(db, threadId, viewer);
      break;
    case "claim":
      await claimThread(db, threadId, viewer);
      break;
    case "delete":
      await deleteThread(db, threadId, viewer);
      break;
    case "restore":
      await restoreThread(db, threadId);
      break;
    default:
      throw data("Unknown action", { status: 400 });
  }
  return { ok: true };
}

const folderTitles = { inbox: "Inbox", starred: "Starred", drafts: "Drafts", sent: "Sent", deleted: "Deleted" } as const;

const statusPill: Record<ThreadStatus, { label: string; className: string }> = {
  unread: { label: "Needs attention", className: "bg-[#FCE8B2] text-[#5A3612]" },
  read: { label: "Read", className: "bg-brand-e2e8e9 text-brand-2f4447" },
  replied: { label: "Replied", className: "bg-[#CDEBE3] text-[#0F4A3C]" },
};

/** The folder's emails, like Gmail's list: Replied, star, sender, subject, then its status, who has it, and when. */
export default function InboxPage({ loaderData }: Route.ComponentProps) {
  const { viewer, folder, all, search, myTopics, threads, drafts } = loaderData;
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement | null; from: HTMLElement; thread: (typeof threads)[number] } | null>(null);
  const menuList = useRef<HTMLUListElement>(null);
  const menuFetcher = useFetcher();
  const busy = useNavigation().state !== "idle";

  useEffect(() => {
    if (!menu) return;
    const items = [...menuList.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    // Scrolling closes the menu, so focusing its first item mustn't scroll.
    items[0]?.focus({ preventScroll: true });
    const close = () => setMenu(null);
    // Reaching the menu's button can scroll the list to show it, and the browser reports that scroll
    // only once the menu is open. So only a scroll that has moved what the menu opened from closes it.
    const { from } = menu;
    const opened = from.getBoundingClientRect();
    const onScroll = () => {
      const now = from.getBoundingClientRect();
      if (now.x !== opened.x || now.y !== opened.y) close();
    };
    const onKey = (e: KeyboardEvent) => {
      const at = items.indexOf(document.activeElement as HTMLElement);
      const to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 } as Record<string, number>)[e.key];
      if (to !== undefined) {
        e.preventDefault();
        items.at(to % items.length)?.focus({ preventScroll: true });
      } else if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault();
        menu.opener?.focus();
        close();
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const menuAction = (intent: string, extra: Record<string, string> = {}) => {
    if (!menu) return;
    void menuFetcher.submit({ intent, threadId: menu.thread.id, ...extra }, { method: "post" });
    menu.opener?.focus();
    setMenu(null);
  };

  const keep = (next: Record<string, string | null>) => {
    const params = new URLSearchParams();
    if (folder !== "inbox") params.set("folder", folder);
    if (all) params.set("all", "1");
    if (search) params.set("q", search);
    for (const [k, v] of Object.entries(next)) v === null ? params.delete(k) : params.set(k, v);
    const s = params.toString();
    return s ? `/admin/inbox?${s}` : "/admin/inbox";
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold">{folderTitles[folder]}</h1>
        {folder !== "drafts" && (
          <Form method="get" role="search" className="flex gap-2">
            {folder !== "inbox" && <input type="hidden" name="folder" value={folder} />}
            {all && <input type="hidden" name="all" value="1" />}
            <label htmlFor="inbox-search" className="sr-only">Search mail</label>
            <input id="inbox-search" name="q" type="search" defaultValue={search} placeholder="Search mail" className={inputClass} />
            <button type="submit" className={secondaryButton}>Search</button>
          </Form>
        )}
      </div>

      {folder === "inbox" && (
        <p className="mb-4 rounded-lg bg-black/5 px-4 py-2 text-sm dark:bg-white/10">
          {all ? (
            <>Showing every email. <Link to={keep({ all: null })} className="font-semibold underline">Show only mine</Link></>
          ) : myTopics.length ? (
            <>
              Showing unassigned emails on {myTopics.join(", ")}, and emails you own, have replied to or were forwarded.{" "}
              <Link to={keep({ all: "1" })} className="font-semibold underline">View all emails</Link>
            </>
          ) : (
            <>
              Showing every unassigned email, and emails you own, have replied to or were forwarded: you haven't chosen subjects to watch yet. <Link to="/admin/inbox/settings" className="font-semibold underline">Choose them in Settings</Link>
            </>
          )}
        </p>
      )}
      {folder === "deleted" && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-black/5 px-4 py-2 text-sm dark:bg-white/10">
          <p>Deleted emails are erased for good {DELETED_DAYS} days after they're deleted. Right-click one, or use Restore, to put it back in the inbox.</p>
          {/* Not while searching, when it would erase more than the list shows. */}
          {!search && threads.length > 0 && (
            <Form method="post">
              <input type="hidden" name="upTo" value={new Date(threads[0]!.deletedAt!).toISOString()} />
              <ConfirmButton name="intent" value="empty" disabled={busy} className={dangerButton}
                message="Empty Deleted? Every email in it is erased for the whole team, and can't be brought back.">
                Empty Deleted
              </ConfirmButton>
            </Form>
          )}
        </div>
      )}

      {folder === "drafts" ? (
        drafts.length === 0 ? (
          <p className="py-8 text-center opacity-75">No drafts. Emails you save without sending wait here.</p>
        ) : (
          <ul className="divide-y divide-black/10 overflow-hidden rounded-lg border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-transparent">
            {drafts.map((d) => (
              <li key={d.id}>
                <Link to={d.href} className="grid grid-cols-[10rem_1fr_auto] items-baseline gap-4 px-4 py-2.5 hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3)]">
                  <span className="truncate"><span className="font-semibold text-[#B3261E] dark:text-[#F2B8B5]">Draft</span> {d.to || "(no recipient)"}</span>
                  <span className="truncate">{d.subject || "(no subject)"} <span className="opacity-75">— {d.preview}</span></span>
                  <span className="text-sm whitespace-nowrap">{d.when}</span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : threads.length === 0 ? (
        <p className="py-8 text-center opacity-75">
          {search ? <>Nothing matches "{search}". <Link to={keep({ q: null })} className="underline">Clear the search</Link></> : folder === "inbox" ? "No emails here." : `No ${folder} emails.`}
        </p>
      ) : (
        <>
          <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-80" aria-hidden="true">
            <span><b>Bold</b>, unticked: needs attention</span>
            <span>Regular, unticked: read</span>
            <span>Ticked: replied</span>
          </p>
          <div className="overflow-x-auto rounded-lg border border-black/10 bg-white dark:border-white/10 dark:bg-transparent">
            <table className="w-full min-w-[46rem] table-fixed text-left text-sm">
              <thead className="border-b border-black/10 text-xs tracking-wide uppercase opacity-80 dark:border-white/10">
                <tr>
                  <th scope="col" className="w-[4.5rem] py-2 pl-3">Replied</th>
                  <th scope="col" className="w-8 py-2"><span className="sr-only">Star</span></th>
                  <th scope="col" className="w-8 py-2"><span className="sr-only">Flag</span></th>
                  <th scope="col" className="w-36 py-2 pr-4 xl:w-44">{folder === "sent" ? "To" : "Sender"}</th>
                  <th scope="col" className="py-2 pr-4">Subject</th>
                  <th scope="col" className="w-36 py-2 pr-4">Status</th>
                  <th scope="col" className={`py-2 pr-4 text-right ${folder === "deleted" ? "w-40" : "w-20"}`}>{folder === "deleted" ? "Deleted" : "Date"}</th>
                </tr>
              </thead>
              <tbody>
                {threads.map((t) => (
                  <ThreadRowView
                    key={t.id}
                    thread={t}
                    folder={folder}
                    menuOpen={menu?.thread.id === t.id}
                    onMenu={(x, y, opener, from) => setMenu({ x: Math.min(x, window.innerWidth - 200), y: Math.max(0, Math.min(y, window.innerHeight - 240)), opener, from, thread: t })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* On the body: the console's frosted sheet would otherwise place a fixed menu relative to itself. */}
      {menu && createPortal(
        <ul
          ref={menuList}
          role="menu"
          aria-label={`Actions for ${menu.thread.subject}`}
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 min-w-44 rounded-lg border border-black/10 bg-white py-1 text-sm text-brand-15383f shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          {folder === "deleted" ? (
            <MenuItem onClick={() => menuAction("restore")}>Restore to inbox</MenuItem>
          ) : (
            <>
              {menu.thread.assignedTo === null && <MenuItem onClick={() => menuAction("claim")}>Assign to me</MenuItem>}
              {menu.thread.assignedTo === viewer && threadStatus(menu.thread) === "unread" && <MenuItem onClick={() => menuAction("read")}>Mark as read</MenuItem>}
              {threadStatus(menu.thread) !== "unread" && <MenuItem onClick={() => menuAction("unread")}>Mark as unread</MenuItem>}
              <MenuItem onClick={() => menuAction("star", { on: menu.thread.starred ? "0" : "1" })}>{menu.thread.starred ? "Remove star" : "Add star"}</MenuItem>
              {menu.thread.flag?.open ? (
                <MenuItem onClick={() => window.confirm(unflagMessage) && menuAction("flag", { on: "0" })}>Remove flag</MenuItem>
              ) : (
                <MenuItem onClick={() => menuAction("flag", { on: "1" })}>Flag as a to-do</MenuItem>
              )}
              <MenuItem onClick={() => menuAction("delete")}>Delete</MenuItem>
            </>
          )}
        </ul>,
        document.body,
      )}
    </>
  );
}

const unflagMessage = "Remove the flag? Its task, and any comments on it, will be erased.";

/** A row's star or flag: above the row's link, and big enough to hit. */
const rowIcon = "relative z-10 grid size-7 place-items-center text-lg leading-none";

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <li role="none">
      <button type="button" role="menuitem" tabIndex={-1} onClick={onClick} className="block w-full px-4 py-2 text-left hover:bg-black/5">
        {children}
      </button>
    </li>
  );
}

function ThreadRowView({
  thread,
  folder,
  menuOpen,
  onMenu,
}: {
  thread: ThreadRow & { when: string; preview: string; flag: EmailFlag | null };
  folder: string;
  menuOpen: boolean;
  /** Opens the row's menu there; `opener` gets focus back when it closes. */
  onMenu: (x: number, y: number, opener: HTMLElement | null, from: HTMLElement) => void;
}) {
  const fetcher = useFetcher();
  // Shows a click on Replied or the star at once, before the server answers.
  const pending = fetcher.formData;
  const pendingIntent = pending?.get("intent");
  const repliedAt = pendingIntent === "replied" ? (pending!.get("on") === "1" ? new Date() : null) : thread.repliedAt;
  const readAt = pendingIntent === "unread" ? null : pendingIntent === "replied" && repliedAt ? (thread.readAt ?? new Date()) : thread.readAt;
  // Ticking Replied on an email nobody owns makes it the ticker's.
  const assignedTo = thread.assignedTo ?? (pendingIntent === "replied" && repliedAt ? "me" : null);
  const starred = pendingIntent === "star" ? pending!.get("on") === "1" : thread.starred;
  const flagged = pendingIntent === "flag" ? pending!.get("on") === "1" : (thread.flag?.open ?? false);
  const status = threadStatus({ assignedTo, readAt, repliedAt });
  const bold = status === "unread" ? "font-bold" : "font-normal";
  const href = `/admin/inbox/${thread.id}`;
  const name = folder === "sent" ? thread.correspondentEmail : thread.correspondentName ?? thread.correspondentEmail;
  const pill = statusPill[status];
  const opens = useRowLink();

  return (
    <tr
      onClick={opens(href)}
      className={`group relative cursor-pointer border-b border-black/5 last:border-0 hover:z-10 hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3)] dark:border-white/5 ${status === "unread" ? "bg-white dark:bg-white/5" : "bg-[#F2F6FC] dark:bg-transparent"}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY, document.activeElement as HTMLElement | null, e.currentTarget);
      }}
    >
      <td className="py-2 pl-3 align-middle">
        {/* The label makes the box easier to hit; its name is on the box. */}
        <label className="relative z-10 -ml-1.5 inline-grid size-7 place-items-center">
        <input
          type="checkbox"
          checked={status === "replied"}
          disabled={folder === "deleted"}
          aria-label={`Replied: ${thread.subject} from ${name}`}
          onChange={(e) => void fetcher.submit({ intent: "replied", threadId: thread.id, on: e.target.checked ? "1" : "0" }, { method: "post" })}
          className="size-4 accent-brand-15383f"
        />
        </label>
      </td>
      <td className="py-2 align-middle">
        <button
          type="button"
          aria-pressed={starred}
          aria-label={starred ? `Remove star from ${thread.subject}` : `Star ${thread.subject}`}
          disabled={folder === "deleted"}
          onClick={() => void fetcher.submit({ intent: "star", threadId: thread.id, on: starred ? "0" : "1" }, { method: "post" })}
          className={`${rowIcon} ${starred ? "text-[#B07D00] dark:text-[#F4B400]" : "opacity-75 hover:opacity-100"}`}
        >
          {starred ? "★" : "☆"}
        </button>
      </td>
      <td className="py-2 align-middle">
        <button
          type="button"
          aria-pressed={flagged}
          aria-label={flagged ? `Remove flag from ${thread.subject}` : `Flag ${thread.subject} as a to-do`}
          title={flagged ? "On the Tasks list. Click to remove the flag." : "Flag as a to-do: adds it to your Tasks"}
          disabled={folder === "deleted"}
          onClick={() => {
            if (flagged && !window.confirm(unflagMessage)) return;
            void fetcher.submit({ intent: "flag", threadId: thread.id, on: flagged ? "0" : "1" }, { method: "post" });
          }}
          className={`${rowIcon} ${flagged ? "text-[#D93025] dark:text-[#F2B8B5]" : "opacity-75 hover:opacity-100"}`}
        >
          {flagged ? "⚑" : "⚐"}
        </button>
      </td>
      <td className={`truncate py-2 pr-4 ${bold}`}>
        <Link to={href} prefetch="none">
          {name}
        </Link>
      </td>
      <td className="py-2 pr-4">
        <span className="block truncate">
          {thread.topic === ADMIN_TOPIC && <span className="mr-2 rounded-full bg-[#F9DCBD] px-2 py-0.5 text-[11px] font-semibold text-[#5A3612]">Admin only</span>}
          <span className={bold}>{thread.subject}</span>
          <span className="opacity-75"> — {thread.preview}</span>
        </span>
        {thread.forwardedBy && <span className="mt-0.5 block text-xs opacity-75">Forwarded to you by {thread.forwardedBy}</span>}
        <span className="sr-only">, {topicLabel(thread.topic)}</span>
      </td>
      <td className="py-2 pr-4">
        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${pill.className}`}>{pill.label}</span>
        <span className="block truncate text-xs opacity-75">{thread.assignedName ? <>Assigned to {thread.assignedName}</> : "Not assigned"}</span>
      </td>
      <td className={`py-2 pr-4 text-right whitespace-nowrap ${bold}`}>
        {thread.when}
        {/* The right-click menu for keyboards: over the date, once Tab or the mouse reaches the row. */}
        {folder !== "deleted" && (
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`More actions for ${thread.subject}`}
            title="More actions"
            onClick={(e) => {
              // The window's click listener would close the menu this opens.
              e.stopPropagation();
              const at = e.currentTarget.getBoundingClientRect();
              onMenu(at.left, at.bottom, e.currentTarget, e.currentTarget);
            }}
            className="absolute top-1/2 right-2 z-10 grid size-7 -translate-y-1/2 place-items-center rounded-lg bg-white text-lg leading-none text-brand-15383f opacity-0 shadow group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
          >
            ⋯
          </button>
        )}
        {folder === "deleted" && (
          <button type="button" onClick={() => void fetcher.submit({ intent: "restore", threadId: thread.id }, { method: "post" })} className="relative z-10 ml-3 font-semibold underline">
            Restore
          </button>
        )}
      </td>
    </tr>
  );
}
