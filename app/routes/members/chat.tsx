import { useEffect, useRef, useState } from "react";
import { data, Link, useFetcher } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { Avatar } from "~/components/profile-ui";
import { SocialEditor } from "~/components/social-editor";
import { SocialText } from "~/components/social-text";
import { useReloadOn } from "~/components/use-reload-on";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { CHAT_MESSAGE_MAX } from "~/lib/chats";
import { getChat, markChatRead, sendMessage } from "~/lib/chats.server";
import { readSocialText } from "~/lib/social-text";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/chat";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.chat.person.name ?? "Chat"} · Chats · Members · Limicon` }];
}

/**
 * The member's own chat with another, empty until someone writes. Opening its latest messages
 * marks them read; `before` pages back through earlier ones.
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  if (!isUuid(params.profileId)) throw data("Not found", { status: 404 });
  const beforeParam = Number(new URL(request.url).searchParams.get("before"));
  const before = Number.isSafeInteger(beforeParam) && beforeParam > 0 ? beforeParam : null;
  const [chat, viewerZone] = await Promise.all([
    getChat(db, userId, params.profileId, before),
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  if (!chat) throw data("Not found", { status: 404 });
  const latest = chat.messages.at(-1)?.id ?? 0;
  if (!before && latest) await markChatRead(db, userId, chat.person.id, latest);
  return { chat, latest, earlier: before !== null, zone: viewerZone.zone };
}

/** Sends a message to the other member. */
export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  if (!isUuid(params.profileId)) throw data("Not found", { status: 404 });
  const form = await request.formData();
  const text = readSocialText(form.get("doc"), { kind: "message", max: CHAT_MESSAGE_MAX, empty: "Write a message first." });
  if (!text.ok) return text;
  const sent = await sendMessage(services.db(), { userId: services.viewer!.userId, otherId: params.profileId, body: text.body, doc: text.doc });
  return sent ? { ok: true as const } : { ok: false as const, problem: "Your message wasn't sent: you can't message each other right now." };
}

export default function ChatPage({ loaderData }: Route.ComponentProps) {
  // Keyed by person, so nothing typed to one is left in the box for another.
  return <Conversation key={`${loaderData.chat.person.id}-${loaderData.earlier}`} {...loaderData} />;
}

function Conversation({ chat, latest, earlier, zone }: Route.ComponentProps["loaderData"]) {
  const { person, messages, more, blocked } = chat;
  const list = useRef<HTMLDivElement>(null);
  const path = `/members/chats/${person.id}`;
  const when = (value: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  // Starts at, and follows, the newest message.
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [latest]);

  return (
    <section aria-labelledby="chat-with" className="flex h-[calc(100dvh-20rem)] min-h-96 md:h-[calc(100dvh-7rem)] flex-col overflow-hidden rounded-lg border border-[#C9DADC] bg-white dark:border-[#24363B] dark:bg-[#12201F]">
      <header className="flex items-center gap-3 border-b border-[#C9DADC] p-4 dark:border-[#24363B]">
        <Link to="/members/chats" className="rounded px-2 py-1 font-semibold hover:bg-[#15383F]/10 dark:hover:bg-white/10">
          <span aria-hidden="true">←</span><span className="sr-only">All chats</span>
        </Link>
        <Avatar name={person.name} avatarKey={person.avatarKey} className="size-10 text-sm" />
        <div className="min-w-0">
          <h1 id="chat-with" className="truncate text-xl font-semibold">
            <Link to={`/members/people/${person.id}`} className="hover:underline">{person.name}</Link>
          </h1>
          <p className="text-sm opacity-75">A private chat between the two of you. Messages can't be edited or deleted.</p>
        </div>
      </header>

      <div ref={list} role="log" aria-label="Messages" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto p-4">
        {more && (
          <p className="mb-4 text-center"><Link to={`${path}?before=${messages[0]!.id}`} className="underline">Earlier messages</Link></p>
        )}
        {messages.length === 0 && <p className="py-8 text-center opacity-80">{earlier ? "No earlier messages." : `Say hello to ${person.name}.`}</p>}
        <ol className="grid gap-2">
          {messages.map((message) => (
            <li key={message.id} className={`max-w-[80%] ${message.mine ? "justify-self-end" : "justify-self-start"}`}>
              <span className="sr-only">{message.mine ? "You" : person.name}: </span>
              <div
                className={`w-fit rounded-2xl px-4 py-2 [overflow-wrap:anywhere] ${
                  message.mine ? "ml-auto bg-[#15383F] text-[#F3E6D7] dark:bg-[#2A5F6C]" : "bg-[#E1EEF0] dark:bg-[#1C3238]"
                }`}
              >
                <SocialText body={message.body} doc={message.doc} />
              </div>
              <p className={`mt-0.5 px-2 text-xs opacity-70 ${message.mine ? "text-right" : ""}`}>{when(message.createdAt)}</p>
            </li>
          ))}
        </ol>
      </div>

      <footer className="border-t border-[#C9DADC] p-4 dark:border-[#24363B]">
        {earlier ? (
          <Link to={path} className="underline">Back to the latest messages</Link>
        ) : (
          <>
            <Follow id={person.id} latest={latest} />
            {blocked === "theirs" && <p>{person.name} isn't taking private messages right now.</p>}
            {blocked === "mine" && (
              <p>
                Your private messages are off. To write to {person.name}, turn them on in{" "}
                <Link to="/members/settings" className="underline">Settings</Link>.
              </p>
            )}
            {!blocked && <MessageBox name={person.name} />}
          </>
        )}
      </footer>
    </section>
  );
}

/** Shows new messages as they arrive. */
function Follow({ id, latest }: { id: string; latest: number }) {
  useReloadOn(`/members/alerts?chat=${id}`, "latest", latest);
  return null;
}

function MessageBox({ name }: { name: string }) {
  const fetcher = useFetcher<typeof action>();
  const [round, setRound] = useState(0);
  const busy = fetcher.state !== "idle";
  // A fresh, focused box after each message is sent.
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setRound((r) => r + 1);
  }, [fetcher.state, fetcher.data]);
  const problem = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;

  return (
    <fetcher.Form key={round} method="post">
      <div className="flex items-end gap-2">
        <SocialEditor name="doc" kind="message" label={`Message ${name}`} placeholder="Write a message…" mentions="none" submitOnEnter emojiAbove autoFocus={round > 0} />
        <button type="submit" disabled={busy} className={primaryButton}>Send</button>
      </div>
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
    </fetcher.Form>
  );
}
