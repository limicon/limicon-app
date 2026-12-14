import { useState } from "react";
import { Link, redirect } from "react-router";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { NewChatDialog, NewGroupDialog } from "~/components/new-chat-dialog";
import { Avatar, Icon } from "~/components/profile-ui";
import { useReloadOn } from "~/components/use-reload-on";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { GROUP_NAME_MAX, readGroupName } from "~/lib/chats";
import { createGroup, listChats, type ChatSummary } from "~/lib/chats.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/chats";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Chats · Members · Limicon" }];
}

/** The member's private chats and groups, the latest message first. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const [chats, viewerZone] = await Promise.all([listChats(db, userId), getViewerZone(db, userId, request.headers.get("Cookie"))]);
  return { chats, unread: chats.reduce((sum, chat) => sum + chat.unread, 0), zone: viewerZone.zone };
}

/** Starts a group chat and opens it. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const name = readGroupName(form.get("name"));
  if (!name) return { ok: false as const, problem: `Give the group a name, up to ${GROUP_NAME_MAX} characters.` };
  const ids = form.getAll("person").filter(isUuid);
  const started = await createGroup(services.db(), { userId: services.viewer!.userId, name, ids });
  return started.ok ? redirect(`/members/chats/groups/${started.id}`) : started;
}

/** The start of a chat's last message, with who sent it when that isn't clear. */
function preview(chat: ChatSummary) {
  const sender = chat.lastIsMine ? "You" : chat.lastSender;
  if (chat.lastIsEvent) return `${sender} ${chat.lastBody}`;
  const said = chat.lastBody || "Sent a picture";
  return chat.lastIsMine || chat.group ? `${sender}: ${said}` : said;
}

export default function Chats({ loaderData }: Route.ComponentProps) {
  const { chats, unread, zone } = loaderData;
  const [starting, setStarting] = useState<"chat" | "group" | null>(null);
  const close = () => setStarting(null);
  useReloadOn("/members/alerts", "messages", unread);
  const when = (value: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Chats</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${secondaryButton} py-2 text-base`} onClick={() => setStarting("group")}>New group chat</button>
          <button type="button" className={primaryButton} onClick={() => setStarting("chat")}>New chat</button>
        </div>
      </header>
      <NewChatDialog open={starting === "chat"} onClose={close} />
      <NewGroupDialog open={starting === "group"} onClose={close} />
      {chats.length === 0 ? (
        <p className="mt-8">No chats yet. Choose New chat to message another member privately, or New group chat to talk with several.</p>
      ) : (
        <ul className="mt-6 overflow-hidden rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
          {chats.map((chat) => (
            <li key={chat.group?.id ?? chat.person?.id} className="border-b border-brand-c9dadc last:border-b-0 dark:border-brand-24363b">
              <Link
                to={chat.group ? `/members/chats/groups/${chat.group.id}` : `/members/chats/${chat.person?.id}`}
                className="flex items-center gap-3 p-4 hover:bg-brand-15383f/5 dark:hover:bg-white/5"
              >
                {chat.group ? (
                  <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-e1eef0 dark:bg-brand-1c3238">
                    <Icon name="message" className="size-5" />
                  </span>
                ) : (
                  <Avatar name={chat.person!.name} avatarKey={chat.person!.avatarKey} className="size-12 text-sm" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="font-semibold">{chat.group?.name ?? chat.person?.name}</span>
                      {chat.group && (
                        <span className="text-sm opacity-70"> · {chat.group.people} {chat.group.people === 1 ? "person" : "people"}</span>
                      )}
                    </span>
                    <span className="text-sm opacity-70">{when(chat.lastAt)}</span>
                  </span>
                  <span className={`block truncate ${chat.unread ? "font-semibold" : "opacity-80"}`}>{preview(chat)}</span>
                </span>
                {chat.unread > 0 && (
                  <span className="min-w-5 rounded-full bg-[#B3261E] px-1.5 text-center text-xs leading-5 font-bold text-white">
                    {chat.unread > 99 ? "99+" : chat.unread}<span className="sr-only"> new</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
