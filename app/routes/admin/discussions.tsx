import { useEffect, useRef, useState } from "react";
import { data, Form, Link, useFetcher, useNavigate } from "react-router";

import { card, inputClass, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { MessageField, MessagePicture, WithPicture } from "~/components/message-field";
import { Avatar } from "~/components/profile-ui";
import { useKeepPhoneAlerts } from "~/components/phone-alerts";
import { ReactionBar } from "~/components/reaction-bar";
import { MakeTaskDialog } from "~/components/make-task-dialog";
import { SocialEditor } from "~/components/social-editor";
import { SocialText } from "~/components/social-text";
import { useReloadOn } from "~/components/use-reload-on";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { setReaction } from "~/lib/community.server";
import { DISCUSSION_IMAGE_KEY, DISCUSSION_MAX, DISCUSSION_PAGE, discussionImageUrl, discussionReaction, isNewTo, suggestTask } from "~/lib/discussions";
import {
  addDiscussionComment,
  createDiscussion,
  deleteDiscussion,
  discussionMentions,
  discussionsVersion,
  editDiscussion,
  listDiscussionPeople,
  listDiscussions,
  makeDiscussionTask,
  markAllSeen,
  markSeen,
  setIgnored,
  type Content,
  type Discussion,
  type DiscussionComment,
  type DiscussionThread,
} from "~/lib/discussions.server";
import { EVERYONE, type Mention, type TagPerson } from "~/lib/mentions";
import { getOwnProfile } from "~/lib/profiles.server";
import { isEmoji } from "~/lib/reactions";
import { plainToRichText } from "~/lib/rich-text";
import { readSocialText, type SocialKind } from "~/lib/social-text";
import { checkTaskForm } from "~/lib/tasks";
import { listTaskPeople } from "~/lib/tasks.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { pushPublicKey } from "~/lib/web-push.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/discussions";

/** The Organizing Team only. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Discussions · Admin · Limicon" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim().slice(0, 100) || null;
  const postParam = params.get("post");
  const postId = isUuid(postParam) ? postParam : null;
  const beforeParam = new Date(params.get("before") ?? "");
  const before = Number.isNaN(beforeParam.getTime()) ? null : beforeParam;
  // Read before the posts, so anything written in between counts as new and reloads the page.
  const loadedAt = new Date().toISOString();
  const version = await discussionsVersion(db);
  const [posts, people, taskPeople, me, { zone }] = await Promise.all([
    listDiscussions(db, viewer, { query, before, postId }),
    listDiscussionPeople(db),
    listTaskPeople(db),
    getOwnProfile(db, viewer),
    getViewerZone(db, viewer, request.headers.get("Cookie")),
  ]);
  return {
    posts, query, postId, version, loadedAt, zone,
    older: !postId && posts.length === DISCUSSION_PAGE ? new Date(posts.at(-1)!.activeAt).toISOString() : null,
    paged: before !== null,
    viewer,
    me: { name: [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "You", avatarKey: me?.avatarKey ?? null },
    people: [{ id: EVERYONE, name: EVERYONE }, ...people.filter((p) => p.id !== viewer)],
    taskPeople,
    phoneAlerts: pushPublicKey(services.settings.pushKey) !== null,
  };
}

type Outcome = { ok: true } | { ok: false; problem: string };

export async function action({ request, context }: Route.ActionArgs): Promise<Outcome> {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "react");

  /** The words, picture and tags posted, or what's wrong with them. */
  async function content(kind: SocialKind): Promise<Content | string> {
    const imageKey = String(form.get("imageKey") ?? "").trim() || null;
    if (imageKey && !DISCUSSION_IMAGE_KEY.test(imageKey)) return "Upload the picture again.";
    const text = readSocialText(form.get("doc"), { kind, max: DISCUSSION_MAX, empty: "Write something or add a picture first.", allowEmpty: imageKey !== null });
    if (!text.ok) return text.problem;
    return { body: text.body, doc: text.doc, imageKey, mentions: await discussionMentions(db, text.body, form.getAll("mention").map(String)) };
  }

  if (intent === "post") {
    const c = await content("post");
    if (typeof c === "string") return { ok: false, problem: c };
    await createDiscussion(db, viewer, c);
    services.alertPhones();
    return { ok: true };
  }
  if (intent === "seen") {
    const at = new Date(String(form.get("at") ?? ""));
    if (Number.isNaN(at.getTime())) throw data("Unknown time", { status: 400 });
    await markSeen(db, viewer, form.getAll("id").filter(isUuid), at);
    return { ok: true };
  }
  if (intent === "all-seen") {
    await markAllSeen(db, viewer);
    return { ok: true };
  }

  const id = form.get("id");
  if (!isUuid(id)) throw data("Not found", { status: 404 });
  const kind = form.get("kind") === "comment" ? "comment" : "post";
  switch (intent) {
    case "react": {
      const target = form.get("target");
      const reaction = form.get("emoji") || null;
      if ((target !== "post" && target !== "comment") || (reaction !== null && !isEmoji(reaction))) throw data("Unknown reaction", { status: 400 });
      await setReaction(db, { target: `discussion-${target}`, id, userId: viewer, reaction });
      return { ok: true };
    }
    case "comment": {
      const c = await content("message");
      if (typeof c === "string") return { ok: false, problem: c };
      const parent = form.get("parentId");
      if (!(await addDiscussionComment(db, viewer, { ...c, postId: id, parentId: isUuid(parent) ? parent : null }))) {
        return { ok: false, problem: "That isn't here any more, so your comment wasn't posted." };
      }
      services.alertPhones();
      return { ok: true };
    }
    case "edit": {
      const c = await content(kind === "post" ? "post" : "message");
      if (typeof c === "string") return { ok: false, problem: c };
      if (!(await editDiscussion(db, viewer, kind, id, c))) throw data("Not found", { status: 404 });
      services.alertPhones();
      return { ok: true };
    }
    case "delete":
      await deleteDiscussion(db, viewer, kind, id);
      return { ok: true };
    case "task": {
      form.set("title", String(form.get("title") ?? "").replace(/\s+/g, " "));
      const checked = checkTaskForm(form, new Set((await listTaskPeople(db)).map((p) => p.id)), viewer);
      if (!checked.ok) return { ok: false, problem: Object.values(checked.errors).join(" ") };
      if (!(await makeDiscussionTask(db, viewer, kind, id, checked.task))) return { ok: false, problem: "That isn't here any more, so no task was made." };
      return { ok: true };
    }
    case "ignore":
      await setIgnored(db, viewer, id, form.get("on") === "1");
      return { ok: true };
    default:
      throw data("Unknown action", { status: 400 });
  }
}

const small = "rounded-lg px-2 py-1 text-sm font-semibold underline-offset-2 hover:underline disabled:opacity-60";
const problemText = "text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]";
const PICTURES = "/admin/discussions/pictures";

type Viewer = { id: string; me: { name: string; avatarKey: string | null }; people: Mention[]; taskPeople: TagPerson[]; zone: string; loadedAt: string };

const when = (date: Date | string, zone: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(new Date(date));

/**
 * The Organizing Team's own group (docs/feature-admin-console.md → Discussions): everyone's posts, the latest
 * activity first, each with its own comments, so conversations stay apart. It keeps itself current.
 */
export default function DiscussionsPage({ loaderData }: Route.ComponentProps) {
  const { posts, query, postId, version, loadedAt, older, paged, zone, viewer: id, me, people, taskPeople, phoneAlerts } = loaderData;
  const viewer: Viewer = { id, me, people, taskPeople, zone, loadedAt };
  const all = useFetcher<Outcome>();
  useReloadOn("/admin/discussions/version", "version", version);
  useKeepPhoneAlerts(phoneAlerts, useNavigate());
  const everything = !query && !postId && !paged;

  return (
    <>
      <PageHeading title="Discussions">
        <p>Only the Organizing Team can see this. Type @ to tag someone, or @everyone. Ignore a post and you won&apos;t hear about its comments, unless someone tags you.</p>
        {phoneAlerts && <p className="mt-1"><Link to="/admin/settings#phone-alerts" className="underline">Get phone alerts</Link></p>}
      </PageHeading>

      <div className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-2">
          <Form method="get" role="search" className="flex min-w-0 flex-1 gap-2">
            <label htmlFor="discussions-q" className="sr-only">Search discussions</label>
            <input id="discussions-q" name="q" type="search" defaultValue={query ?? ""} placeholder="Search discussions" className={inputClass} />
            <button type="submit" className={secondaryButton}>Search</button>
          </Form>
          {posts.some((p) => p.fresh > 0) && (
            <all.Form method="post">
              <button type="submit" name="intent" value="all-seen" disabled={all.state !== "idle"} className={secondaryButton}>Mark all as read</button>
            </all.Form>
          )}
        </div>
        {!everything && <p className="mt-3"><Link to="/admin/discussions" className="underline">← All discussions</Link></p>}

        {everything && <Composer viewer={viewer} />}

        {posts.length === 0 ? (
          <p className="mt-8">{query ? <>Nothing matches “{query}”.</> : postId ? "That post has been deleted." : "Nothing here yet. Write the first post."}</p>
        ) : (
          <div className="mt-6 grid gap-5">
            {posts.map((post) => <Post key={post.id} post={post} viewer={viewer} startOpen={post.id === postId || query !== null} />)}
          </div>
        )}
        {older && <p className="mt-6"><Link to={`?${new URLSearchParams({ ...(query ? { q: query } : {}), before: older })}`} className={secondaryButton}>Older posts</Link></p>}
      </div>
    </>
  );
}

/** A form that starts empty again once what it posted is saved. */
function useFreshForm() {
  const fetcher = useFetcher<Outcome>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setRound((r) => r + 1);
  }, [fetcher.state, fetcher.data]);
  const problem = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;
  return { fetcher, round, problem, busy: fetcher.state !== "idle" };
}

const pictureOf = (item: { imageKey: string | null }) => (item.imageKey ? { key: item.imageKey, url: discussionImageUrl(item.imageKey) } : null);
const docOf = (item: { doc: Discussion["doc"]; body: string }) => item.doc ?? (item.body ? plainToRichText(item.body) : null);

function Composer({ viewer }: { viewer: Viewer }) {
  const { fetcher, round, problem, busy } = useFreshForm();
  return (
    <fetcher.Form key={round} method="post" className={`${card} mt-5 grid gap-3`} aria-label="Write a post">
      <input type="hidden" name="intent" value="post" />
      <div className="flex items-center gap-3">
        <Avatar name={viewer.me.name} avatarKey={viewer.me.avatarKey} className="size-10 text-sm" />
        <p className="font-semibold">{viewer.me.name}</p>
      </div>
      <WithPicture endpoint={PICTURES}>
        {(hasPicture) => <SocialEditor name="doc" kind="post" label="Your post" placeholder="Start a discussion…" mentions="everyone" people={viewer.people} canSendEmpty={hasPicture} />}
      </WithPicture>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && <p role="alert" className={problemText}>{problem}</p>}
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Posting…" : "Post"}</button>
      </div>
    </fetcher.Form>
  );
}

const NewBadge = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white">{children}</span>
);

function Post({ post, viewer, startOpen }: { post: Discussion; viewer: Viewer; startOpen: boolean }) {
  // What was new when the post first showed stays marked while the page is open, though it's counted as seen.
  const [since] = useState(post.since);
  const [open, setOpen] = useState(startOpen || (!post.ignored && post.threads.some((t) => [t, ...t.replies].some((c) => isNewTo(c, viewer.id, post.since)))));
  const ignore = useFetcher<Outcome>();
  const ignored = ignore.formData ? ignore.formData.get("on") === "1" : post.ignored;
  const newComments = post.threads.flatMap((t) => [t, ...t.replies]).filter((c) => isNewTo(c, viewer.id, post.since)).length;
  // New comments that are folded away haven't been seen.
  const end = useSeen(post, viewer, (!ignored || startOpen) && (open || newComments === 0));
  const listId = `comments-${post.id}`;
  const by = `post-${post.id}-by`;

  const ignoreButton = (
    <ignore.Form method="post">
      <input type="hidden" name="intent" value="ignore" />
      <input type="hidden" name="id" value={post.id} />
      <input type="hidden" name="on" value={ignored ? "0" : "1"} />
      <button type="submit" className={small} aria-label={ignored ? `Stop ignoring ${post.authorName}'s post` : `Ignore ${post.authorName}'s post`}>{ignored ? "Stop ignoring" : "Ignore"}</button>
    </ignore.Form>
  );

  if (ignored && !startOpen) {
    return (
      <article id={`post-${post.id}`} aria-label={`Ignored post by ${post.authorName}`} className={`${card} flex items-center gap-3 py-2! text-sm`}>
        <p className="line-clamp-3 min-w-0 flex-1 [overflow-wrap:anywhere] opacity-70">Ignoring <span className="font-semibold">{post.authorName}</span>: {post.body || "A picture"}</p>
        {post.fresh > 0 && <Link to={`?post=${post.id}`}><NewBadge>Tags you</NewBadge></Link>}
        {ignoreButton}
      </article>
    );
  }
  return (
    <article id={`post-${post.id}`} className={card} aria-labelledby={by}>
      <Item item={post} kind="post" viewer={viewer} by={by} fresh={isNewTo(post, viewer.id, since)} extra={ignoreButton}
        actions={
          <button type="button" className={small} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {post.commentCount === 0 ? "Comment" : open ? `Hide comments (${post.commentCount})` : `View comments (${post.commentCount})`}
            {!open && newComments > 0 && <span className="ml-2"><NewBadge>{newComments} new</NewBadge></span>}
          </button>
        } />
      {open && (
        <div id={listId} className="mt-3 border-t border-brand-c9dadc pt-3 dark:border-brand-24363b">
          {post.threads.length > 0 && (
            <ul className="grid gap-3">
              {post.threads.map((t) => <Thread key={t.id} postId={post.id} thread={t} viewer={viewer} since={since} />)}
            </ul>
          )}
          <CommentBox postId={post.id} viewer={viewer} />
        </div>
      )}
      <div ref={end} aria-hidden="true" />
    </article>
  );
}

/** Tells the server a post is seen once its end has been on the screen for a second, if any of it is new. */
function useSeen(post: Discussion, viewer: Viewer, on: boolean) {
  const end = useRef<HTMLDivElement>(null);
  const fetcher = useFetcher<Outcome>();
  const { submit, state } = fetcher;
  const waiting = on && post.fresh > 0 && state === "idle";
  useEffect(() => {
    const element = end.current;
    if (!waiting || !element) return;
    let timer: number | undefined;
    const watch = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer);
      if (entry?.isIntersecting && document.visibilityState === "visible") {
        timer = window.setTimeout(() => void submit({ intent: "seen", id: post.id, at: viewer.loadedAt }, { method: "post", action: "/admin/discussions" }), 1000);
      }
    });
    watch.observe(element);
    return () => {
      window.clearTimeout(timer);
      watch.disconnect();
    };
  }, [waiting, post.id, viewer.loadedAt, submit]);
  return end;
}

/** A top-level comment, its replies, and a reply box once someone presses Reply. */
function Thread({ postId, thread, viewer, since }: { postId: string; thread: DiscussionThread; viewer: Viewer; since: Date }) {
  const [replyTo, setReplyTo] = useState<{ to: DiscussionComment; round: number } | null>(null);
  const reply = (to: DiscussionComment) => setReplyTo((current) => ({ to, round: (current?.round ?? 0) + 1 }));
  const comment = (c: DiscussionComment) => (
    <Item item={c} kind="comment" viewer={viewer} by={`comment-${c.id}-by`} fresh={isNewTo(c, viewer.id, since)}
      actions={<button type="button" className={small} onClick={() => reply(c)} aria-label={`Reply to ${c.authorName}`}>Reply</button>} />
  );
  return (
    <li>
      {comment(thread)}
      {(thread.replies.length > 0 || replyTo) && (
        <ul className="mt-2 ml-6 grid gap-2 border-l-2 border-brand-c9dadc pl-3 sm:ml-10 dark:border-brand-24363b" aria-label={`Replies to ${thread.authorName}`}>
          {thread.replies.map((r) => <li key={r.id}>{comment(r)}</li>)}
          {replyTo && <li><CommentBox key={replyTo.round} postId={postId} viewer={viewer} parent={{ id: thread.id, to: replyTo.to }} onSent={() => setReplyTo(null)} /></li>}
        </ul>
      )}
    </li>
  );
}

function CommentBox({ postId, viewer, parent, onSent }: { postId: string; viewer: Viewer; parent?: { id: string; to: DiscussionComment }; onSent?: () => void }) {
  const { fetcher, round, problem, busy } = useFreshForm();
  useEffect(() => {
    if (round > 0) onSent?.();
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone who isn't on the team any more can't be tagged.
  const tagged = parent ? viewer.people.find((p) => p.id === parent.to.authorId) : undefined;
  return (
    <fetcher.Form key={round} method="post" className="mt-3 flex flex-wrap items-start gap-2 sm:flex-nowrap">
      <input type="hidden" name="intent" value="comment" />
      <input type="hidden" name="id" value={postId} />
      {parent && <input type="hidden" name="parentId" value={parent.id} />}
      <Avatar name={viewer.me.name} avatarKey={viewer.me.avatarKey} className="size-8 text-xs" />
      <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2.5rem)]">
        <MessageField name="doc" endpoint={PICTURES} label={parent ? `Reply to ${parent.to.authorName}` : "Write a comment"}
          placeholder={parent ? "Write a reply…" : "Write a comment…"} initial={tagged ? plainToRichText(`@${tagged.name} `) : null} initialMentions={tagged ? [tagged] : []}
          mentions="everyone" people={viewer.people} submitOnEnter autoFocus={Boolean(parent)} />
        {problem && <p role="alert" className={`mt-1 ${problemText}`}>{problem}</p>}
      </div>
      <button type="submit" className={`${secondaryButton} max-sm:ml-auto`} disabled={busy}>{parent ? "Reply" : "Comment"}</button>
    </fetcher.Form>
  );
}

/** A post or comment: who wrote it, what it says, its reactions, and Edit and Delete on the viewer's own. */
function Item({ item, kind, viewer, by, fresh, actions, extra }: {
  item: Discussion | DiscussionComment;
  kind: "post" | "comment";
  viewer: Viewer;
  by: string;
  fresh: boolean;
  actions: React.ReactNode;
  extra?: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [making, setMaking] = useState(false);
  const edit = useFetcher<Outcome>();
  const remove = useFetcher<Outcome>();
  const mine = item.authorId === viewer.id;
  const post = kind === "post";
  useEffect(() => {
    if (edit.state === "idle" && edit.data?.ok) setEditing(false);
  }, [edit.state, edit.data]);
  if (remove.state !== "idle") return null;
  const problem = edit.state === "idle" && edit.data && !edit.data.ok ? edit.data.problem : null;
  const editor = { name: "doc", initial: docOf(item), initialMentions: item.mentions, mentions: "everyone" as const, people: viewer.people, autoFocus: true };

  return (
    <div className="flex gap-3">
      <Avatar name={item.authorName} avatarKey={item.authorAvatarKey} className={post ? "size-11 text-sm" : "size-8 text-xs"} />
      <div className="min-w-0 flex-1">
        <div className={post ? "" : `rounded-lg px-3 py-2 ${fresh ? "bg-[#FDEFE0] dark:bg-[#3A2A12]" : "bg-brand-f4f7f7 dark:bg-brand-0f1c1e"}`}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span id={by} className={`font-semibold ${post ? "text-base" : ""}`}>{item.authorName}</span>
            <span className="opacity-75">
              {post ? <Link to={`/admin/discussions?post=${item.id}`} className="hover:underline">{when(item.createdAt, viewer.zone)}</Link> : when(item.createdAt, viewer.zone)}
              {item.editedAt && " · edited"}
            </span>
            {fresh && <NewBadge>New</NewBadge>}
          </p>
          {editing ? (
            <edit.Form method="post" className="mt-2 grid gap-2">
              <input type="hidden" name="intent" value="edit" />
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="id" value={item.id} />
              {post ? (
                <WithPicture endpoint={PICTURES} initialPicture={pictureOf(item)}>
                  {(hasPicture) => <SocialEditor {...editor} kind="post" label="Your post" canSendEmpty={hasPicture} />}
                </WithPicture>
              ) : (
                <MessageField {...editor} endpoint={PICTURES} label="Your comment" initialPicture={pictureOf(item)} />
              )}
              {problem && <p role="alert" className={problemText}>{problem}</p>}
              <div className="flex gap-2">
                <button type="submit" className={post ? primaryButton : small} disabled={edit.state !== "idle"}>Save</button>
                <button type="button" className={post ? secondaryButton : small} onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </edit.Form>
          ) : (
            <>
              {item.body && <SocialText body={item.body} doc={item.doc} mentions={item.mentions} className={post ? "mt-2" : ""} />}
              {item.imageKey && (post
                ? <img src={discussionImageUrl(item.imageKey)} alt="" loading="lazy" className="mt-3 max-h-[28rem] w-full rounded-lg border border-brand-c9dadc object-contain dark:border-brand-24363b" />
                : <MessagePicture src={discussionImageUrl(item.imageKey)} from={item.authorName} className="mt-2" />)}
            </>
          )}
        </div>
        {!editing && (
          <div className={`flex flex-wrap items-center gap-1 ${post ? "mt-3" : "mt-0.5"}`}>
            <ReactionBar {...discussionReaction(kind, item.id)} about={`${item.authorName}'s ${kind}`} reactions={item.reactions} />
            {actions}
            <button type="button" className={small} onClick={() => setMaking(true)} aria-label={`Make a task from ${mine ? "your" : `${item.authorName}'s`} ${kind}`}>Make a task</button>
            {mine ? (
              <>
                <button type="button" className={small} onClick={() => setEditing(true)} aria-label={`Edit your ${kind}`}>Edit</button>
                <remove.Form method="post">
                  <input type="hidden" name="intent" value="delete" />
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="id" value={item.id} />
                  <ConfirmButton message={post ? "Delete your post and its comments?" : "Delete your comment and any replies to it?"} aria-label={`Delete your ${kind}`} className={`${small} text-[#B3261E] dark:text-[#F2B8B5]`}>Delete</ConfirmButton>
                </remove.Form>
              </>
            ) : null}
            {extra}
          </div>
        )}
        {item.tasks.length > 0 && (
          <ul className={`mt-1 grid gap-1 text-sm ${post ? "" : "pl-2"}`} aria-label={`Tasks made from this ${kind}`}>
            {item.tasks.map((t) => (
              <li key={t.id}>
                <span aria-hidden="true">{t.done ? "☑" : "☐"}</span> {t.done ? "Completed task" : "Task"}: <Link to={`/admin/tasks/${t.id}`} className="font-semibold underline">{t.title}</Link>
              </li>
            ))}
          </ul>
        )}
        {making && <MakeTaskDialog id={item.id} kind={kind} suggestion={suggestTask(item.body, item.mentions)} people={viewer.taskPeople} onClose={() => setMaking(false)} />}
      </div>
    </div>
  );
}
