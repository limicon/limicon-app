import { useState } from "react";
import { Link } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { NewChatDialog } from "~/components/new-chat-dialog";
import { Avatar } from "~/components/profile-ui";
import { useReloadOn } from "~/components/use-reload-on";
import { servicesContext } from "~/context";
import { listChats } from "~/lib/chats.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/chats";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Chats · Members · Limicon" }];
}

/** The member's private chats, the latest message first. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const [chats, viewerZone] = await Promise.all([listChats(db, userId), getViewerZone(db, userId, request.headers.get("Cookie"))]);
  return { chats, unread: chats.reduce((sum, chat) => sum + chat.unread, 0), zone: viewerZone.zone };
}

export default function Chats({ loaderData }: Route.ComponentProps) {
  const { chats, unread, zone } = loaderData;
  const [starting, setStarting] = useState(false);
  useReloadOn("/members/alerts", "messages", unread);
  const when = (value: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Chats</h1>
        <button type="button" className={primaryButton} onClick={() => setStarting(true)}>New chat</button>
      </header>
      <NewChatDialog open={starting} onClose={() => setStarting(false)} />
      {chats.length === 0 ? (
        <p className="mt-8">No chats yet. Choose New chat to message another member privately.</p>
      ) : (
        <ul className="mt-6 overflow-hidden rounded-lg border border-[#C9DADC] bg-white dark:border-[#24363B] dark:bg-[#12201F]">
          {chats.map((chat) => (
            <li key={chat.person.id} className="border-b border-[#C9DADC] last:border-b-0 dark:border-[#24363B]">
              <Link to={`/members/chats/${chat.person.id}`} className="flex items-center gap-3 p-4 hover:bg-[#15383F]/5 dark:hover:bg-white/5">
                <Avatar name={chat.person.name} avatarKey={chat.person.avatarKey} className="size-12 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-semibold">{chat.person.name}</span>
                    <span className="text-sm opacity-70">{when(chat.lastAt)}</span>
                  </span>
                  <span className={`block truncate ${chat.unread ? "font-semibold" : "opacity-80"}`}>
                    {chat.lastIsMine && "You: "}{chat.lastBody}
                  </span>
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
