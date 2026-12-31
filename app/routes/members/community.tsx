import { useEffect, useId, useRef, useState } from "react";
import { data, Form, Link, useFetcher } from "react-router";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { ImageUploadField } from "~/components/image-upload-field";
import { LinkedText } from "~/components/linked-text";
import { MessageField, MessagePicture } from "~/components/message-field";
import { AdminTag, Avatar } from "~/components/profile-ui";
import { ReactionBar } from "~/components/reaction-bar";
import { SocialEditor } from "~/components/social-editor";
import { PostText, SocialText } from "~/components/social-text";
import { useTrackChange } from "~/components/use-analytics";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { COMMUNITY_POST_MAX, FEED_PAGE, FEED_SORTS, PHOTOS_PAGE, type FeedSort } from "~/lib/community";
import {
  addCommunityComment,
  createCommunityPost,
  deleteCommunityComment,
  deleteCommunityPost,
  editCommunityComment,
  editCommunityPost,
  listCommunityPhotos,
  listCommunityPosts,
  resolveMentions,
  setReaction,
  type CommentThread,
  type CommunityComment,
  type CommunityPhoto,
  type CommunityPost,
} from "~/lib/community.server";
import { openSort } from "~/lib/list-sort.server";
import { IMAGE_KEY, mediaUrl } from "~/lib/media";
import { mentionsEveryone, type Mention } from "~/lib/mentions";
import { LOGO_SRC } from "~/lib/photos";
import { BACKGROUND_TEXT_MAX, checkBackground, findBackground, fitsBackground, POST_BACKGROUNDS } from "~/lib/post-backgrounds";
import { getOwnProfile } from "~/lib/profiles.server";
import { reactTo, readReaction } from "~/lib/reactions";
import { sendReport } from "~/lib/reports.server";
import { plainToRichText } from "~/lib/rich-text";
import { readSocialText } from "~/lib/social-text";
import { COMMENT_MAX } from "~/lib/updates";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/community";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Community Discussions · Members · Limicon" }];
}

/**
 * The members' group: everyone's posts, by latest activity or newest first, whichever the member
 * last used, searchable, 30 at a time;
 * or with `?tab=photos`, every photo on them, newest first.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim().slice(0, 100) || null;
  const postParam = url.searchParams.get("post");
  const postId = isUuid(postParam) ? postParam : null;
  const beforeParam = new Date(url.searchParams.get("before") ?? "");
  const before = Number.isNaN(beforeParam.getTime()) ? null : beforeParam;
  const sort = await openSort(db, userId, "community", FEED_SORTS, url.searchParams.get("sort"));
  const tab: CommunityTab = url.searchParams.get("tab") === "photos" && !postId ? "photos" : "posts";
  const [posts, photos, me, viewerZone, privileges] = await Promise.all([
    tab === "posts" ? listCommunityPosts(db, userId, { query, before, postId, sort }) : [],
    tab === "photos" ? listCommunityPhotos(db, { before }) : [],
    getOwnProfile(db, userId),
    getViewerZone(db, userId, request.headers.get("Cookie")),
    services.privileges(),
  ]);
  const name = [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "You";
  return {
    tab,
    posts,
    photos,
    sort,
    query,
    postId,
    paged: before !== null,
    hasMore: tab === "photos" ? photos.length === PHOTOS_PAGE : !postId && posts.length === FEED_PAGE,
    zone: viewerZone.zone,
    userId,
    me: { name, avatarKey: me?.avatarKey ?? null },
    isAdmin: privileges.has("admin"),
  };
}

type CommunityTab = "posts" | "photos";

type Outcome = { ok: true; intent: string } | { ok: false; intent: string; problem: string };

const EVERYONE_PROBLEM = "Only admins can tag @everyone. Remove it, or mention people by name.";

/**
 * Members post, comment, reply and react, mentioning each other, change or delete their own, and report
 * others' posts and comments; admins may delete anything and tag @everyone.
 */
export async function action({ request, context }: Route.ActionArgs): Promise<Outcome> {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const isAdmin = async () => (await services.privileges()).has("admin");
  const mentionIds = form.getAll("mention").map(String);

  /** The text's mentions, or a problem when a member who isn't an admin wrote @everyone. */
  async function mentionsFor(body: string): Promise<Mention[] | string> {
    const admin = await isAdmin();
    if (!admin && mentionsEveryone(body)) return EVERYONE_PROBLEM;
    return resolveMentions(db, body, mentionIds, admin);
  }

  const postText = () =>
    readSocialText(form.get("doc"), {
      kind: "post",
      max: COMMUNITY_POST_MAX,
      empty: intent === "post" ? "Write something to post." : "A post needs some words. To remove it, delete it instead.",
    });
  /** A comment's words and picture. It needs one or the other. */
  const commentContent = () => {
    const imageKey = String(form.get("imageKey") ?? "").trim() || null;
    if (imageKey && !IMAGE_KEY.test(imageKey)) return { ok: false as const, problem: "Upload the picture again." };
    const text = readSocialText(form.get("doc"), {
      kind: "message", max: COMMENT_MAX, empty: "Write a comment or add a picture first.", allowEmpty: imageKey !== null,
    });
    return text.ok ? { ...text, imageKey } : text;
  };

  if (intent === "post") {
    const checked = postText();
    if (!checked.ok) return { ok: false, intent, problem: checked.problem };
    const image = String(form.get("imageKey") ?? "").trim();
    if (image && !IMAGE_KEY.test(image)) return { ok: false, intent, problem: "Upload the photo again." };
    const mentions = await mentionsFor(checked.body);
    if (typeof mentions === "string") return { ok: false, intent, problem: mentions };
    const background = checkBackground(form.get("background"), { body: checked.body, hasPhoto: image !== "" });
    await createCommunityPost(db, { authorId: userId, body: checked.body, doc: checked.doc, background, imageKey: image || null, mentions });
    return { ok: true, intent };
  }

  const id = form.get("id");
  if (!isUuid(id)) throw data("Not found", { status: 404 });

  switch (intent) {
    case "react": {
      const reaction = readReaction(form);
      if (!reaction) throw data("Unknown reaction", { status: 400 });
      await setReaction(db, { ...reaction, id, userId });
      return { ok: true, intent };
    }
    case "edit-post": {
      const checked = postText();
      if (!checked.ok) return { ok: false, intent, problem: checked.problem };
      const mentions = await mentionsFor(checked.body);
      if (typeof mentions === "string") return { ok: false, intent, problem: mentions };
      // editCommunityPost leaves out the background of a post with a photo.
      const background = checkBackground(form.get("background"), { body: checked.body, hasPhoto: false });
      await editCommunityPost(db, { postId: id, userId, body: checked.body, doc: checked.doc, background, mentions });
      return { ok: true, intent };
    }
    case "delete-post":
      await deleteCommunityPost(db, { postId: id, userId, moderator: await isAdmin() });
      return { ok: true, intent };
    case "comment": {
      const checked = commentContent();
      if (!checked.ok) return { ok: false, intent, problem: checked.problem };
      const mentions = await mentionsFor(checked.body);
      if (typeof mentions === "string") return { ok: false, intent, problem: mentions };
      const parent = form.get("parentId");
      const parentId = isUuid(parent) ? parent : null;
      const { body, doc, imageKey } = checked;
      if (!(await addCommunityComment(db, { postId: id, userId, body, doc, imageKey, parentId, mentions }))) throw data("Not found", { status: 404 });
      return { ok: true, intent };
    }
    case "edit-comment": {
      const checked = commentContent();
      if (!checked.ok) return { ok: false, intent, problem: checked.problem };
      const mentions = await mentionsFor(checked.body);
      if (typeof mentions === "string") return { ok: false, intent, problem: mentions };
      await editCommunityComment(db, { commentId: id, userId, body: checked.body, doc: checked.doc, imageKey: checked.imageKey, mentions });
      return { ok: true, intent };
    }
    case "delete-comment":
      await deleteCommunityComment(db, { commentId: id, userId, moderator: await isAdmin() });
      return { ok: true, intent };
    case "report-post":
    case "report-comment": {
      const kind = intent === "report-post" ? "post" : "comment";
      const outcome = await sendReport(db, { kind, id, reporterId: userId });
      if (outcome === "missing") return { ok: false, intent, problem: `That ${kind} isn't here any more.` };
      return { ok: true, intent };
    }
    default:
      throw data("Unknown action", { status: 400 });
  }
}

const card = "rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f";
const small = "rounded-lg px-2 py-1 text-sm font-semibold underline-offset-2 hover:underline disabled:opacity-60";
const problemText = "text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]";

type Me = { name: string; avatarKey: string | null };
type Viewer = { userId: string; me: Me; isAdmin: boolean; zone: string };

function when(value: Date | string, zone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function Community({ loaderData }: Route.ComponentProps) {
  const { tab, posts, photos, sort, query, postId, paged, hasMore, zone, userId, me, isAdmin } = loaderData;
  const viewer: Viewer = { userId, me, isAdmin, zone };
  useTrackChange(tab === "posts" && query && posts.length === 0 ? query : null, "search_empty", { where: "community" });
  const last = posts.at(-1);
  // Keeps the search and order in every link through the feed. The order is always named, since an
  // address without one opens the order the member last used.
  const feed = (next: FeedSort, before?: Date) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    params.set("sort", next);
    if (before) params.set("before", new Date(before).toISOString());
    return `/members/community?${params}`;
  };

  return (
    <div>
      <header className={`${card} flex flex-wrap items-center gap-4`}>
        <img src={LOGO_SRC} alt="" width={80} height={80} className="size-20 rounded-lg bg-brand-0b1417 object-contain" />
        {/* No min-w-0: on a narrow screen the heading drops under the logo instead of running off the side. */}
        <div className="flex-1">
          <h1 className="text-3xl font-semibold">Community Discussions</h1>
          <p className="mt-1">Share news, ask questions and meet each other.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/members/people" className={primaryButton}>View all members</Link>
          <a href="/conduct" target="_blank" rel="noopener" className={`${secondaryButton} py-2 text-base`}>
            Code of Conduct <span aria-hidden="true">↗</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </header>

      <CommunityTabs tab={tab} />

      {tab === "photos" ? (
        <Photos photos={photos} hasMore={hasMore} />
      ) : (
        <>
          <Form method="get" role="search" className="mt-6 flex flex-wrap gap-2">
            <label htmlFor="community-search" className="sr-only">Search posts</label>
            <input id="community-search" name="q" type="search" defaultValue={query ?? ""} placeholder="Search posts and comments"
              className={`${inputClass} min-w-0 flex-1`} />
            <input type="hidden" name="sort" value={sort} />
            <button type="submit" className={primaryButton}>Search</button>
          </Form>

          {!query && !postId && !paged && <Composer viewer={viewer} />}

          {(query || postId || paged) && (
            <p className="mt-6" aria-live="polite">
              {query && <>{posts.length === 0 ? "No posts mention" : posts.length === 1 ? "1 post mentions" : posts.length === FEED_PAGE ? `The latest ${FEED_PAGE} posts that mention` : `${posts.length} posts mention`} “{query}”. </>}
              <Link to="/members/community" className="underline">See all posts</Link>
            </p>
          )}

          {!postId && posts.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              <p className="text-sm opacity-80">{sort === "newest" ? "Newest posts first" : "Recent activity first"}</p>
              <Link to={feed(sort === "newest" ? "activity" : "newest")} preventScrollReset replace className={secondaryButton}>
                {sort === "newest" ? "Sort by recent activity" : "Sort by newest post"}
              </Link>
            </div>
          )}

          {posts.length === 0 ? (
            !query && <p className="mt-8">{postId ? "That post isn't here any more." : "No posts yet. Start the conversation!"}</p>
          ) : (
            <div className={`${postId ? "mt-6" : "mt-3"} grid gap-6`}>
              {posts.map((post) => <Post key={post.id} post={post} viewer={viewer} startOpen={Boolean(postId || query)} />)}
            </div>
          )}

          {hasMore && last && (
            <Link to={feed(sort, sort === "newest" ? last.createdAt : last.activeAt)} className={`${secondaryButton} mt-6 inline-block`}>
              Older posts
            </Link>
          )}
        </>
      )}
    </div>
  );
}

/** Posts and Photos, as on a Facebook group. */
function CommunityTabs({ tab }: { tab: CommunityTab }) {
  const tabClass = (active: boolean) =>
    `flex items-center justify-center rounded-lg px-4 py-2 text-center font-semibold ${active ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
  const tabs = [
    { value: "posts", label: "Posts", to: "/members/community" },
    { value: "photos", label: "Photos", to: "/members/community?tab=photos" },
  ] as const;
  return (
    <nav aria-label="Community Discussions" className="mt-6 grid w-full grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:w-auto dark:border-brand-24363b dark:bg-brand-12201f">
      {tabs.map(({ value, label, to }) => (
        <Link key={value} to={to} className={tabClass(tab === value)} aria-current={tab === value ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Every photo on posts, comments and replies, newest first. Each opens the post it's on. */
function Photos({ photos, hasMore }: { photos: CommunityPhoto[]; hasMore: boolean }) {
  const last = photos.at(-1);
  if (photos.length === 0) return <p className="mt-8">No photos yet. Photos added to posts and comments show here.</p>;
  return (
    <>
      <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-label="Photos">
        {photos.map((photo) => (
          <li key={photo.imageKey}>
            <Link
              to={`/members/community?post=${photo.postId}${photo.commentId ? `#comment-${photo.commentId}` : ""}`}
              className="block overflow-hidden rounded-lg focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-1f6f86"
            >
              <img src={mediaUrl(photo.imageKey)} alt={`Photo from ${photo.authorName}`} loading="lazy"
                className="aspect-square w-full bg-brand-c9dadc object-cover transition hover:opacity-90 dark:bg-brand-24363b" />
            </Link>
          </li>
        ))}
      </ul>
      {hasMore && last && (
        <Link to={`/members/community?tab=photos&before=${encodeURIComponent(new Date(last.createdAt).toISOString())}`} className={`${secondaryButton} mt-6 inline-block`}>
          Older photos
        </Link>
      )}
    </>
  );
}

/** Remounts its form after each successful send, so the text box starts empty again. */
function useFreshForm() {
  const fetcher = useFetcher<Outcome>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setRound((r) => r + 1);
  }, [fetcher.state, fetcher.data]);
  const problem = fetcher.data && !fetcher.data.ok && fetcher.state === "idle" ? fetcher.data.problem : null;
  return { fetcher, round, problem, busy: fetcher.state !== "idle" };
}

function Composer({ viewer }: { viewer: Viewer }) {
  const { fetcher, round, problem, busy } = useFreshForm();
  return (
    <fetcher.Form key={round} method="post" className={`${card} mt-6 grid gap-3`} aria-label="Write a post">
      <input type="hidden" name="intent" value="post" />
      <div className="flex items-center gap-3">
        <Avatar name={viewer.me.name} avatarKey={viewer.me.avatarKey} className="size-10 text-sm" />
        <p className="font-semibold">{viewer.me.name}</p>
      </div>
      <PostFields viewer={viewer} label="Your post" canAddPhoto
        placeholder={viewer.isAdmin ? "Share something… Type @ to mention someone, or @everyone" : "Share something… Type @ to mention someone"} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && <p role="alert" className={problemText}>{problem}</p>}
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Posting…" : "Post"}</button>
      </div>
    </fetcher.Form>
  );
}

/**
 * A post's text and its background. A new post can have a photo instead: choosing a background
 * takes the photo field away, as a post has one or the other.
 */
function PostFields({ viewer, label, placeholder, post, canAddPhoto = false, autoFocus }: {
  viewer: Viewer;
  label: string;
  placeholder?: string;
  post?: CommunityPost;
  canAddPhoto?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(post?.body ?? "");
  const [chosen, setChosen] = useState(findBackground(post?.background)?.key ?? "");
  const background = findBackground(chosen);
  const fits = fitsBackground(text);
  const swatch = "block size-9 rounded-full border border-brand-9db5b9 ring-offset-2 peer-checked:ring-3 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4 ring-brand-1f6f86 outline-brand-1f6f86 dark:ring-brand-8cc7d3 dark:outline-brand-8cc7d3 dark:ring-offset-brand-12201f";
  return (
    <>
      <SocialEditor
        name="doc"
        kind="post"
        label={label}
        placeholder={placeholder}
        initial={post ? (post.doc ?? plainToRichText(post.body)) : null}
        initialMentions={post?.mentions}
        mentions={viewer.isAdmin ? "everyone" : "members"}
        autoFocus={autoFocus}
        background={fits ? background : null}
        onText={setText}
      />
      {!post?.imageKey && (
        <div>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              Background color{background && `: ${background.label}`}
            </summary>
            <fieldset>
              <legend className="sr-only">Background color</legend>
              <div className="mt-2 flex flex-wrap gap-2.5">
                {[null, ...POST_BACKGROUNDS].map((option) => (
                  <label key={option?.key ?? ""} title={option?.label ?? "No background"} className="cursor-pointer">
                    <input type="radio" name="background" value={option?.key ?? ""} checked={chosen === (option?.key ?? "")}
                      onChange={() => setChosen(option?.key ?? "")} className="peer sr-only" />
                    <span style={option?.style} className={`${swatch} ${option ? "" : "grid place-items-center text-sm"}`}>
                      {!option && <span aria-hidden="true">✕</span>}
                      <span className="sr-only">{option?.label ?? "No background"}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </details>
          {chosen && !fits && (
            <p role="status" className="mt-2 text-sm">
              Backgrounds are for short posts, up to {BACKGROUND_TEXT_MAX} characters and 8 lines. This one will post without it.
            </p>
          )}
        </div>
      )}
      {canAddPhoto && !chosen && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Add a photo</summary>
          <div className="mt-2">
            <ImageUploadField name="imageKey" initialKey={null} label="Your post's photo" endpoint="/upload/photo"
              uploadLabel="Upload a photo" help="PNG, JPEG, GIF or WebP, up to 5 MB." previewClassName="max-h-64 w-full max-w-md" />
          </div>
        </details>
      )}
    </>
  );
}

function Post({ post, viewer, startOpen }: { post: CommunityPost; viewer: Viewer; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [editing, setEditing] = useState(false);
  const remove = useFetcher<Outcome>();
  const edit = useFetcher<Outcome>();
  const mine = post.authorId === viewer.userId;
  const count = post.commentCount;
  const listId = `comments-${post.id}`;

  useEffect(() => {
    if (edit.state === "idle" && edit.data?.ok) setEditing(false);
  }, [edit.state, edit.data]);

  if (remove.state !== "idle") return null;
  const editProblem = edit.data && !edit.data.ok ? edit.data.problem : null;

  return (
    <article id={`post-${post.id}`} className={card} aria-labelledby={`post-${post.id}-by`}>
      <header className="flex items-start gap-3">
        <Avatar name={post.authorName} avatarKey={post.authorAvatarKey} className="size-11 text-sm" />
        <div className="min-w-0 flex-1">
          <Link id={`post-${post.id}-by`} to={`/members/people/${post.authorId}`} className="font-semibold hover:underline">{post.authorName}</Link>
          {post.authorIsAdmin && <AdminTag />}
          <p className="text-sm opacity-75">
            <Link to={`/members/community?post=${post.id}`} className="hover:underline">{when(post.createdAt, viewer.zone)}</Link>
            {post.editedAt && " · edited"}
          </p>
        </div>
        {(mine || viewer.isAdmin) && (
          <div className="flex gap-1">
            {mine && !editing && <button type="button" className={small} onClick={() => setEditing(true)}>Edit</button>}
            <remove.Form method="post">
              <input type="hidden" name="intent" value="delete-post" />
              <input type="hidden" name="id" value={post.id} />
              <ConfirmButton message={mine ? "Delete your post?" : `Delete ${post.authorName}'s post?`} className={`${small} text-[#B3261E] dark:text-[#F2B8B5]`}>Delete</ConfirmButton>
            </remove.Form>
          </div>
        )}
      </header>

      {editing ? (
        <edit.Form method="post" className="mt-3 grid gap-2">
          <input type="hidden" name="intent" value="edit-post" />
          <input type="hidden" name="id" value={post.id} />
          <PostFields viewer={viewer} label="Your post" post={post} autoFocus />
          {editProblem && <p role="alert" className={problemText}>{editProblem}</p>}
          <div className="flex gap-2">
            <button type="submit" className={primaryButton} disabled={edit.state !== "idle"}>Save</button>
            <button type="button" className={secondaryButton} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </edit.Form>
      ) : (
        <PostText body={post.body} doc={post.doc} mentions={post.mentions} background={post.background} />
      )}
      {post.imageKey && (
        <img src={mediaUrl(post.imageKey)} alt="" loading="lazy" className="mt-3 max-h-[28rem] w-full rounded-lg border border-brand-c9dadc object-contain dark:border-brand-24363b" />
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-brand-c9dadc pt-3 dark:border-brand-24363b">
        <ReactionBar {...reactTo("/members/community", "post", post.id)} about={`${post.authorName}'s post`} reactions={post.reactions} />
        <button type="button" className={small} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
          {count === 0 ? "Comment" : open ? `Hide comments (${count})` : `View comments (${count})`}
        </button>
        {!mine && <Report kind="post" item={post} />}
      </div>

      {open && (
        <div id={listId} className="mt-3">
          {post.comments.length > 0 && (
            <ul className="grid gap-3">
              {post.comments.map((thread) => <Thread key={thread.id} postId={post.id} thread={thread} viewer={viewer} />)}
            </ul>
          )}
          <CommentBox postId={post.id} viewer={viewer} />
        </div>
      )}
    </article>
  );
}

/** A top-level comment, its replies, and a reply box once someone presses Reply. */
function Thread({ postId, thread, viewer }: { postId: string; thread: CommentThread; viewer: Viewer }) {
  const [replyTo, setReplyTo] = useState<{ to: CommunityComment; round: number } | null>(null);
  const reply = (to: CommunityComment) => setReplyTo((current) => ({ to, round: (current?.round ?? 0) + 1 }));

  return (
    <li>
      <Comment comment={thread} viewer={viewer} onReply={() => reply(thread)} />
      {(thread.replies.length > 0 || replyTo) && (
        <ul className="mt-2 ml-10 grid gap-2" aria-label={`Replies to ${thread.authorName}`}>
          {thread.replies.map((r) => (
            <li key={r.id}><Comment comment={r} viewer={viewer} onReply={() => reply(r)} /></li>
          ))}
          {replyTo && (
            <li>
              <CommentBox
                key={replyTo.round}
                postId={postId}
                viewer={viewer}
                parent={{ id: thread.id, author: replyTo.to }}
                onSent={() => setReplyTo(null)}
              />
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/**
 * Writes a comment, or with `parent` a reply that starts by mentioning the person replied to, as
 * Facebook does.
 */
function CommentBox({ postId, viewer, parent, onSent }: {
  postId: string;
  viewer: Viewer;
  parent?: { id: string; author: CommunityComment };
  onSent?: () => void;
}) {
  const { fetcher, round, problem, busy } = useFreshForm();
  useEffect(() => {
    if (round > 0) onSent?.();
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps

  const tagged = parent && parent.author.authorId !== viewer.userId ? { id: parent.author.authorId, name: parent.author.authorName } : null;
  return (
    // On a phone the button goes under the box, which needs the width to write in.
    <fetcher.Form key={round} method="post" className="mt-3 flex flex-wrap items-start gap-2 sm:flex-nowrap">
      <input type="hidden" name="intent" value="comment" />
      <input type="hidden" name="id" value={postId} />
      {parent && <input type="hidden" name="parentId" value={parent.id} />}
      <Avatar name={viewer.me.name} avatarKey={viewer.me.avatarKey} className="size-8 text-xs" />
      <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2.5rem)]">
        <MessageField
          name="doc"
          endpoint="/upload/photo"
          label={parent ? `Reply to ${parent.author.authorName}` : "Write a comment"}
          placeholder={parent ? "Write a reply…" : "Write a comment…"}
          initial={tagged ? plainToRichText(`@${tagged.name} `) : null}
          initialMentions={tagged ? [tagged] : []}
          mentions={viewer.isAdmin ? "everyone" : "members"}
          submitOnEnter
          autoFocus={Boolean(parent)}
        />
        {problem && <p role="alert" className={`mt-1 ${problemText}`}>{problem}</p>}
      </div>
      <button type="submit" className={`${secondaryButton} max-sm:ml-auto`} disabled={busy}>{parent ? "Reply" : "Comment"}</button>
    </fetcher.Form>
  );
}

function Comment({ comment, viewer, onReply }: { comment: CommunityComment; viewer: Viewer; onReply: () => void }) {
  const [editing, setEditing] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const edit = useFetcher<Outcome>();
  const remove = useFetcher<Outcome>();
  const mine = comment.authorId === viewer.userId;
  useEffect(() => {
    if (edit.state === "idle" && edit.data?.ok) setEditing(false);
  }, [edit.state, edit.data]);
  if (remove.state !== "idle") return null;
  const problem = edit.data && !edit.data.ok ? edit.data.problem : null;

  return (
    <div id={`comment-${comment.id}`} className="flex gap-2">
      <Avatar name={comment.authorName} avatarKey={comment.authorAvatarKey} className="size-8 text-xs" />
      <div className="min-w-0 flex-1">
        <div className="rounded-lg bg-brand-f4f7f7 px-3 py-2 dark:bg-brand-0f1c1e">
          <p className="text-sm">
            <Link to={`/members/people/${comment.authorId}`} className="font-semibold hover:underline">{comment.authorName}</Link>
            {comment.authorIsAdmin && <AdminTag />}
            <span className="opacity-75"> · {when(comment.createdAt, viewer.zone)}</span>
            {comment.editedAt && (
              <>
                <span className="opacity-75"> · </span>
                {comment.versions.length > 0 ? (
                  <button
                    type="button"
                    className="underline-offset-2 opacity-75 hover:underline hover:opacity-100"
                    aria-expanded={showVersions}
                    aria-controls={`versions-${comment.id}`}
                    onClick={() => setShowVersions((open) => !open)}
                  >
                    edited {when(comment.editedAt, viewer.zone)} {showVersions ? "▴" : "▾"}
                  </button>
                ) : (
                  <span className="opacity-75">edited {when(comment.editedAt, viewer.zone)}</span>
                )}
              </>
            )}
          </p>
          {editing ? (
            <edit.Form method="post" className="mt-2 grid gap-2">
              <input type="hidden" name="intent" value="edit-comment" />
              <input type="hidden" name="id" value={comment.id} />
              <MessageField name="doc" endpoint="/upload/photo" label="Your comment"
                initialPicture={comment.imageKey ? { key: comment.imageKey, url: mediaUrl(comment.imageKey) } : null}
                initial={comment.doc ?? plainToRichText(comment.body)}
                initialMentions={comment.mentions} mentions={viewer.isAdmin ? "everyone" : "members"} autoFocus />
              {problem && <p role="alert" className={problemText}>{problem}</p>}
              <div className="flex gap-2">
                <button type="submit" className={small}>Save</button>
                <button type="button" className={small} onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </edit.Form>
          ) : (
            <>
              {comment.body && <SocialText body={comment.body} doc={comment.doc} mentions={comment.mentions} />}
              {comment.imageKey && <MessagePicture src={mediaUrl(comment.imageKey)} from={comment.authorName} className="mt-2" />}
            </>
          )}
          {showVersions && comment.versions.length > 0 && (
            <section id={`versions-${comment.id}`} aria-label="Earlier versions" className="mt-2 border-t border-brand-15383f/20 pt-2 dark:border-white/20">
              <p className="text-sm font-semibold">
                {comment.versions.length === 1 ? "Earlier version" : `Earlier versions (${comment.versions.length}), newest first`}
              </p>
              <ol className="mt-1 grid gap-2">
                {comment.versions.map((version, index) => (
                  <li key={index} className="border-l-2 border-brand-15383f/30 pl-3 dark:border-white/30">
                    <p className="text-xs opacity-75">Written {when(version.writtenAt, viewer.zone)}</p>
                    {version.body && <SocialText body={version.body} doc={version.doc} mentions={version.mentions} className="text-sm" />}
                    {version.imageKey && <MessagePicture src={mediaUrl(version.imageKey)} from={comment.authorName} className="mt-1" />}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
        {!editing && (
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            <ReactionBar {...reactTo("/members/community", "comment", comment.id)} about={`${comment.authorName}'s comment`} reactions={comment.reactions} />
            <button type="button" className={small} onClick={onReply}>Reply</button>
            {!mine && <Report kind="comment" item={comment} />}
            {mine && <button type="button" className={small} onClick={() => setEditing(true)}>Edit</button>}
            {(mine || viewer.isAdmin) && (
              <remove.Form method="post">
                <input type="hidden" name="intent" value="delete-comment" />
                <input type="hidden" name="id" value={comment.id} />
                <ConfirmButton message={mine ? "Delete your comment?" : `Delete ${comment.authorName}'s comment?`} className={`${small} text-[#B3261E] dark:text-[#F2B8B5]`}>Delete</ConfirmButton>
              </remove.Form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Reports someone else's post or comment to the admins, after a pop-up asks whether it breaks the Code of Conduct. */
function Report({ kind, item }: {
  kind: "post" | "comment";
  item: { id: string; authorName: string; body: string; imageKey?: string | null; reportedByViewer?: boolean };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fetcher = useFetcher<Outcome>();
  const titleId = useId();
  const busy = fetcher.state !== "idle";
  const problem = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) dialog.current?.close();
  }, [fetcher.state, fetcher.data]);

  return (
    <>
      <span role="status" className={item.reportedByViewer ? "px-2 py-1 text-sm opacity-75" : undefined}>
        {item.reportedByViewer && "Reported to the Organizing Team"}
      </span>
      {!item.reportedByViewer && (
        <button type="button" className={small} aria-label={`Report ${item.authorName}'s ${kind}`} onClick={() => dialog.current?.showModal()}>
          Report
        </button>
      )}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      >
        <h2 id={titleId} className="text-lg font-semibold">Does this {kind} violate the Code of Conduct?</h2>
        <blockquote className="mt-3 max-h-48 overflow-y-auto rounded-lg bg-brand-f4f7f7 px-3 py-2 dark:bg-brand-0f1c1e">
          <p className="text-sm font-semibold">{item.authorName}</p>
          <p className="break-words whitespace-pre-line"><LinkedText text={item.body} /></p>
          {item.imageKey && <img src={mediaUrl(item.imageKey)} alt={`The ${kind}'s picture`} loading="lazy" className="mt-2 max-h-28 rounded-lg" />}
        </blockquote>
        <p className="mt-3 text-sm">
          If it does, submit a report. Limicon's admins will see the {kind} and that you reported it.{" "}
          <a href="/conduct" target="_blank" rel="noopener" className="underline">
            Read the Code of Conduct<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
        {problem && <p role="alert" className={`mt-3 ${problemText}`}>{problem}</p>}
        <fetcher.Form method="post" className="mt-5 flex flex-wrap items-center gap-3">
          <input type="hidden" name="intent" value={`report-${kind}`} />
          <input type="hidden" name="id" value={item.id} />
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Submitting…" : "Yes, submit report"}</button>
          <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
        </fetcher.Form>
      </dialog>
    </>
  );
}
