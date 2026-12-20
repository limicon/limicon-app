import { data, Link } from "react-router";

import { ChatConversation } from "~/components/chat-conversation";
import { Avatar } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { readChatMessage, readChatReaction } from "~/lib/chat-message.server";
import { chatVersion, getChat, markChatRead, reactInChat, sendMessage } from "~/lib/chats.server";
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
  const version = await chatVersion(db, userId, params.profileId);
  const [chat, viewerZone] = await Promise.all([
    getChat(db, userId, params.profileId, before),
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  if (!chat) throw data("Not found", { status: 404 });
  const latest = chat.messages.at(-1)?.id ?? 0;
  if (!before && latest) await markChatRead(db, userId, chat.person.id, latest);
  return { chat, latest, version, earlier: before !== null, zone: viewerZone.zone };
}

/** Sends a message to the other member, or reacts to one. */
export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const userId = services.viewer!.userId;
  if (!isUuid(params.profileId)) throw data("Not found", { status: 404 });
  const form = await request.formData();
  if (form.get("intent") === "react") {
    const reaction = readChatReaction(form);
    if (!reaction) throw data("Unknown reaction", { status: 400 });
    const reacted = await reactInChat(services.db(), { userId, otherId: params.profileId, ...reaction });
    return reacted ? { ok: true as const } : { ok: false as const, problem: "You can't react here right now." };
  }
  const message = await readChatMessage(form, services.media, userId);
  if (!message.ok) return message;
  const { body, doc, imageKey } = message;
  const sent = await sendMessage(services.db(), { userId, otherId: params.profileId, body, doc, imageKey });
  return sent ? { ok: true as const } : { ok: false as const, problem: "Your message wasn't sent: you can't message each other right now." };
}

export default function ChatPage({ loaderData }: Route.ComponentProps) {
  const { chat, latest, version, earlier, zone } = loaderData;
  const { person, messages, more, blocked } = chat;
  return (
    <ChatConversation
      // Keyed by person, so nothing typed to one is left in the box for another.
      key={`${person.id}-${earlier}`}
      chatKey={person.id}
      path={`/members/chats/${person.id}`}
      name={person.name}
      header={
        <>
          <Avatar name={person.name} avatarKey={person.avatarKey} className="size-10 text-sm" />
          <div className="min-w-0">
            <h1 id="chat-with" className="truncate text-xl font-semibold">
              <Link to={`/members/people/${person.id}`} className="hover:underline">{person.name}</Link>
            </h1>
            <p className="text-sm opacity-75">A private chat between the two of you. Messages can't be edited or deleted.</p>
          </div>
        </>
      }
      messages={messages}
      more={more}
      latest={latest}
      version={version}
      earlier={earlier}
      zone={zone}
      empty={`Say hello to ${person.name}.`}
      blocked={
        blocked === "theirs" ? (
          <p>{person.name} isn't taking private messages right now.</p>
        ) : blocked === "mine" ? (
          <p>
            Your private messages are off. To write to {person.name}, turn them on in{" "}
            <Link to="/members/settings" className="underline">Settings</Link>.
          </p>
        ) : null
      }
    />
  );
}
