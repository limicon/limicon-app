import { useEffect, useId, useState } from "react";
import { data, Link, redirect, useFetcher } from "react-router";

import { dangerButton, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ChatConversation } from "~/components/chat-conversation";
import { ConfirmButton } from "~/components/confirm-button";
import { ChatDialog } from "~/components/new-chat-dialog";
import { PeoplePicker } from "~/components/people-search";
import { Avatar } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { readChatMessage, readChatReaction } from "~/lib/chat-message.server";
import { GROUP_NAME_MAX, readGroupName } from "~/lib/chats";
import {
  addToGroup,
  chatVersion,
  getGroup,
  leaveGroup,
  markChatRead,
  reactInGroup,
  removeFromGroup,
  renameGroup,
  sendGroupMessage,
  type GroupOutcome,
} from "~/lib/chats.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/chat-group";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.group.name ?? "Group"} · Chats · Members · Limicon` }];
}

/**
 * A group chat the member is in, with the messages since they joined. Opening its latest messages
 * marks them read; `before` pages back through earlier ones. Any other group goes to their chats,
 * so someone who leaves or is removed while it's open, and is checking for messages, lands there.
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  if (!isUuid(params.chatId)) throw data("Not found", { status: 404 });
  const beforeParam = Number(new URL(request.url).searchParams.get("before"));
  const before = Number.isSafeInteger(beforeParam) && beforeParam > 0 ? beforeParam : null;
  const version = await chatVersion(db, userId, params.chatId);
  const [group, viewerZone] = await Promise.all([
    getGroup(db, userId, params.chatId, before),
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  if (!group) throw redirect("/members/chats");
  const latest = group.messages.at(-1)?.id ?? 0;
  if (!before && latest) await markChatRead(db, userId, group.id, latest);
  return { group, latest, version, earlier: before !== null, zone: viewerZone.zone, userId };
}

/**
 * Anyone in the group sends and reacts to messages, adds people, renames it or leaves; its organizer also
 * removes people. Each function checks the member is in the group.
 */
export async function action({ request, params, context }: Route.ActionArgs): Promise<GroupOutcome | Response> {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const chatId = params.chatId;
  if (!isUuid(chatId)) throw data("Not found", { status: 404 });
  const form = await request.formData();

  const change = async (): Promise<GroupOutcome | null> => {
    switch (form.get("intent")) {
      case "send": {
        const message = await readChatMessage(form, services.media, userId);
        if (!message.ok) return message;
        return sendGroupMessage(db, { userId, chatId, body: message.body, doc: message.doc, imageKey: message.imageKey });
      }
      case "react": {
        const reaction = readChatReaction(form);
        if (!reaction) throw data("Unknown reaction", { status: 400 });
        return reactInGroup(db, { userId, chatId, ...reaction });
      }
      case "add": {
        const ids = form.getAll("person").filter(isUuid);
        return ids.length ? addToGroup(db, { userId, chatId, ids }) : { ok: false, problem: "Choose who to add first." };
      }
      case "rename": {
        const name = readGroupName(form.get("name"));
        return name ? renameGroup(db, { userId, chatId, name }) : { ok: false, problem: `Give the group a name, up to ${GROUP_NAME_MAX} characters.` };
      }
      case "remove": {
        const personId = form.get("person");
        if (!isUuid(personId)) throw data("Not found", { status: 404 });
        return removeFromGroup(db, { userId, chatId, personId });
      }
      case "leave":
        return leaveGroup(db, { userId, chatId });
      default:
        throw data("Unknown action", { status: 400 });
    }
  };
  const outcome = await change();
  // They aren't in it, or have just left.
  if (!outcome || (outcome.ok && form.get("intent") === "leave")) return redirect("/members/chats");
  return outcome;
}

export default function GroupPage({ loaderData }: Route.ComponentProps) {
  const { group, latest, version, earlier, zone, userId } = loaderData;
  const [managing, setManaging] = useState(false);
  const count = group.people.length;
  return (
    <>
      <ChatConversation
        // Keyed by group, so nothing typed to one is left in the box for another.
        key={`${group.id}-${earlier}`}
        chatKey={group.id}
        path={`/members/chats/groups/${group.id}`}
        name={group.name}
        header={
          <>
            <div className="min-w-0 flex-1">
              <h1 id="chat-with" className="truncate text-xl font-semibold">{group.name}</h1>
              <p className="text-sm opacity-75">
                A private group chat. You see messages from when you joined. Messages can't be edited or deleted.
              </p>
            </div>
            <button type="button" className={`${secondaryButton} shrink-0`} onClick={() => setManaging(true)}>
              {count} {count === 1 ? "person" : "people"}
            </button>
          </>
        }
        messages={group.messages}
        more={group.more}
        latest={latest}
        version={version}
        earlier={earlier}
        zone={zone}
        showSenders
        empty="No messages yet."
        blocked={
          group.blocked ? (
            <p>
              Your private messages are off. To write here, turn them on in{" "}
              <Link to="/members/settings" className="underline">Settings</Link>.
            </p>
          ) : null
        }
      />
      <ChatDialog open={managing} onClose={() => setManaging(false)} title="Group details" closeLabel="Close">
        <GroupDetails group={group} userId={userId} />
      </ChatDialog>
    </>
  );
}

type Group = Route.ComponentProps["loaderData"]["group"];

const problemText = "mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]";

/** Who's in the group, and what the member can do with it. */
function GroupDetails({ group, userId }: { group: Group; userId: string }) {
  const action = `/members/chats/groups/${group.id}`;
  const id = useId();
  const rename = useFetcher<GroupOutcome>();
  const add = useFetcher<GroupOutcome>();
  const remove = useFetcher<GroupOutcome>();
  const leave = useFetcher<GroupOutcome>();
  // Empties the people chosen once they've been added.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (add.state === "idle" && add.data?.ok) setRound((r) => r + 1);
  }, [add.state, add.data]);
  const problem = (fetcher: typeof add) => (fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null);
  const isOrganizer = group.organizerId === userId;

  return (
    <>
      {!group.blocked && (
        <rename.Form method="post" action={action} className="mt-4">
          <input type="hidden" name="intent" value="rename" />
          <label htmlFor={`${id}-name`} className="block font-medium">Group name</label>
          <div className="mt-1 flex gap-2">
            <input id={`${id}-name`} name="name" required maxLength={GROUP_NAME_MAX} autoComplete="off" defaultValue={group.name} className={inputClass} />
            <button type="submit" disabled={rename.state !== "idle"} className={secondaryButton}>Save</button>
          </div>
          {problem(rename) && <p role="alert" className={problemText}>{problem(rename)}</p>}
          {rename.state === "idle" && rename.data?.ok && <p role="status" className="mt-2 text-sm">✓ Saved</p>}
        </rename.Form>
      )}

      <h3 className="mt-5 font-semibold">People ({group.people.length})</h3>
      <p className="text-sm opacity-80">Anyone here can add people or rename the group. The organizer can also remove people.</p>
      <ul className="mt-2 grid max-h-56 gap-1 overflow-y-auto">
        {group.people.map((person) => (
          <li key={person.id} className="flex items-center gap-3 py-1">
            <Avatar name={person.name} avatarKey={person.avatarKey} className="size-9 text-sm" />
            <span className="min-w-0 flex-1">
              {person.current ? (
                <Link to={`/members/people/${person.id}`} className="font-medium hover:underline">{person.name}</Link>
              ) : (
                <span className="font-medium">{person.name}</span>
              )}
              {person.id === userId && " (you)"}
              {person.id === group.organizerId && <span className="block text-sm opacity-80">Organizer</span>}
              {!person.current && <span className="block text-sm opacity-80">Not a current member</span>}
            </span>
            {isOrganizer && person.id !== userId && (
              <remove.Form method="post" action={action}>
                <input type="hidden" name="intent" value="remove" />
                <input type="hidden" name="person" value={person.id} />
                <ConfirmButton
                  message={`Remove ${person.name} from the group? They won't be able to read it any more.`}
                  disabled={remove.state !== "idle"}
                  aria-label={`Remove ${person.name}`}
                  className={dangerButton}
                >
                  Remove
                </ConfirmButton>
              </remove.Form>
            )}
          </li>
        ))}
      </ul>
      {problem(remove) && <p role="alert" className={problemText}>{problem(remove)}</p>}

      {!group.blocked && (
        <add.Form method="post" action={action} className="mt-3 border-t border-brand-c9dadc dark:border-brand-24363b">
          <input type="hidden" name="intent" value="add" />
          <PeoplePicker key={round} label="Add people" except={group.people.map((p) => p.id)} />
          <p className="text-sm opacity-80">People you add see only messages sent after they join.</p>
          {problem(add) && <p role="alert" className={problemText}>{problem(add)}</p>}
          <button type="submit" disabled={add.state !== "idle"} className={`${primaryButton} mt-3`}>Add to group</button>
        </add.Form>
      )}

      <leave.Form method="post" action={action} className="mt-5 border-t border-brand-c9dadc pt-4 dark:border-brand-24363b">
        <input type="hidden" name="intent" value="leave" />
        <ConfirmButton
          message="Leave this group? You won't be able to read it any more. The messages you sent will stay."
          disabled={leave.state !== "idle"}
          className={`${dangerButton} border border-current`}
        >
          Leave group
        </ConfirmButton>
      </leave.Form>
    </>
  );
}
