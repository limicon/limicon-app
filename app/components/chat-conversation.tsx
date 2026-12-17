import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { MessageField, MessagePicture } from "~/components/message-field";
import { Avatar } from "~/components/profile-ui";
import { ReactionBar } from "~/components/reaction-bar";
import { SocialText } from "~/components/social-text";
import { useReloadOn } from "~/components/use-reload-on";
import { chatImageUrl } from "~/lib/chats";
import type { ChatMessage } from "~/lib/chats.server";

/**
 * A chat's page, with one person or a group: its header, its messages, and the box to write in
 * unless `blocked` says why not. `chatKey` is the id its address goes by.
 */
export function ChatConversation({ chatKey, path, name, header, messages, more, latest, version, earlier, zone, showSenders = false, empty, blocked }: {
  chatKey: string;
  path: string;
  /** Who a message goes to: the other person, or the group. */
  name: string;
  header: ReactNode;
  messages: ChatMessage[];
  more: boolean;
  latest: number;
  /** The chat's `chatVersion` when the page loaded. */
  version: string;
  /** This is a page of earlier messages. */
  earlier: boolean;
  zone: string;
  /** Says who sent each message, for groups. */
  showSenders?: boolean;
  empty: string;
  blocked: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const when = (value: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  // Starts at, and follows, the newest message. Pictures make the list taller as they load, so it
  // keeps to the bottom until the member scrolls up.
  const atEnd = useRef(true);
  const toEnd = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  useEffect(() => {
    atEnd.current = true;
    toEnd();
  }, [latest]);
  // A new reaction makes a message taller too.
  useEffect(() => {
    if (atEnd.current) toEnd();
  }, [version]);

  return (
    <section aria-labelledby="chat-with" className="flex h-[calc(100dvh-20rem)] min-h-96 flex-col overflow-hidden rounded-lg border border-brand-c9dadc bg-white md:h-[calc(100dvh-7rem)] dark:border-brand-24363b dark:bg-brand-12201f">
      <header className="flex items-center gap-3 border-b border-brand-c9dadc p-4 dark:border-brand-24363b">
        <Link to="/members/chats" className="rounded-lg px-2 py-1 font-semibold hover:bg-brand-15383f/10 dark:hover:bg-white/10">
          <span aria-hidden="true">←</span><span className="sr-only">All chats</span>
        </Link>
        {header}
      </header>

      <div
        ref={list}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        onLoadCapture={() => atEnd.current && toEnd()}
        className="min-h-0 flex-1 overflow-y-auto p-4"
      >
        {more && (
          <p className="mb-4 text-center"><Link to={`${path}?before=${messages[0]!.id}`} className="underline">Earlier messages</Link></p>
        )}
        {messages.length === 0 && <p className="py-8 text-center opacity-80">{earlier ? "No earlier messages." : empty}</p>}
        <ol className="grid gap-2">
          {messages.map((message) =>
            message.event ? (
              <li key={message.id} className="justify-self-center px-4 py-1 text-center text-sm opacity-80 [overflow-wrap:anywhere]">
                {message.mine ? "You" : message.sender.name} {message.body} · {when(message.createdAt)}
              </li>
            ) : (
              <li key={message.id} className={`flex max-w-[80%] items-end gap-2 ${message.mine ? "justify-self-end" : "justify-self-start"}`}>
                {showSenders && !message.mine && <Avatar name={message.sender.name} avatarKey={message.sender.avatarKey} className="size-8 text-xs" />}
                <div className="min-w-0">
                  {showSenders && !message.mine ? (
                    <p className="px-2 text-xs font-semibold">{message.sender.name}</p>
                  ) : (
                    <span className="sr-only">{message.mine ? "You" : message.sender.name}: </span>
                  )}
                  {message.body && (
                    <div
                      className={`w-fit rounded-2xl px-4 py-2 [overflow-wrap:anywhere] ${
                        message.mine ? "ml-auto bg-brand-15383f text-warm-f3e6d7 dark:bg-brand-2a5f6c" : "bg-brand-e1eef0 dark:bg-brand-1c3238"
                      }`}
                    >
                      <SocialText body={message.body} doc={message.doc} />
                    </div>
                  )}
                  {message.imageKey && (
                    <MessagePicture src={chatImageUrl(message.imageKey)} from={message.mine ? "you" : message.sender.name} className={`mt-1 ${message.mine ? "ml-auto" : ""}`} />
                  )}
                  <div className={`mt-0.5 flex flex-wrap items-center gap-x-1 ${message.mine ? "justify-end" : ""}`}>
                    <p className="px-2 text-xs opacity-70">{when(message.createdAt)}</p>
                    <ReactionBar
                      compact
                      readOnly={Boolean(blocked)}
                      action={path}
                      fields={{ message: String(message.id) }}
                      who={`/members/chats/reactions?message=${message.id}`}
                      about={message.mine ? "your message" : `${message.sender.name}'s message`}
                      reactions={message.reactions}
                    />
                  </div>
                </div>
              </li>
            ),
          )}
        </ol>
      </div>

      <footer className="border-t border-brand-c9dadc p-4 dark:border-brand-24363b">
        {earlier ? (
          <Link to={path} className="underline">Back to the latest messages</Link>
        ) : (
          <>
            <Follow chatKey={chatKey} version={version} />
            {blocked || <MessageBox name={name} path={path} />}
          </>
        )}
      </footer>
    </section>
  );
}

/** Shows new messages and reactions as they arrive. */
function Follow({ chatKey, version }: { chatKey: string; version: string }) {
  useReloadOn(`/members/alerts?chat=${chatKey}`, "version", version);
  return null;
}

function MessageBox({ name, path }: { name: string; path: string }) {
  const fetcher = useFetcher<{ ok: true } | { ok: false; problem: string }>();
  const [round, setRound] = useState(0);
  const busy = fetcher.state !== "idle";
  // A fresh, focused box after each message is sent.
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setRound((r) => r + 1);
  }, [fetcher.state, fetcher.data]);
  const problem = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;

  return (
    <fetcher.Form key={round} method="post" action={path}>
      <input type="hidden" name="intent" value="send" />
      <div className="flex items-end gap-2">
        <MessageField name="doc" endpoint="/members/chats/pictures" label={`Message ${name}`} placeholder="Write a message…"
          mentions="none" submitOnEnter emojiAbove autoFocus={round > 0} />
        <button type="submit" disabled={busy} className={primaryButton}>Send</button>
      </div>
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
    </fetcher.Form>
  );
}
