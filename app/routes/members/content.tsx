import { useCallback, useEffect, useRef, useState } from "react";
import { Form, Link, useRevalidator, useSubmit } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { SessionPhoto } from "~/components/session-photo";
import { useTrackChange } from "~/components/use-analytics";
import { servicesContext } from "~/context";
import { dayHeading, dayKey, timeRange } from "~/lib/format-time";
import { listScheduledSessions } from "~/lib/schedule.server";
import { contentFileUrl, fileSize, gatherContent, matchesSearch, type PlaylistItem, type SessionMedia, type Shared } from "~/lib/session-content";
import { SESSION_TYPES } from "~/lib/session-form";
import { listProgress, listSharedContent, type Progress } from "~/lib/session-content.server";
import { sessionPhoto, type SessionPhoto as Photo } from "~/lib/photos";
import { sessionColor } from "~/lib/type-colors";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/content";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Content · Members · Limicon" }];
}

/**
 * Every session of the edition that has ended, most recent first, with what its hosts shared
 * through Submit your session content, and the playlist of its recordings. A session joins the
 * page as soon as it ends: the list is read on every visit. The search (`q`) matches titles and
 * hosts' names; the session type filter is the schedule's. The playlist holds only the
 * sessions the list shows.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(db, userId, request.headers.get("Cookie"));
  const params = new URL(request.url).searchParams;
  const sessionType = params.get("type");
  const filters = {
    keyword: params.get("q")?.trim().slice(0, 100) || null,
    sessionType: sessionType && SESSION_TYPES.some((t) => t.value === sessionType) ? sessionType : null,
  };
  const [ended, shared] = edition
    ? await Promise.all([
        listScheduledSessions(db, edition.id, {
          viewerId: userId,
          mineOnly: false,
          now: new Date(),
          past: true,
          sessionType: filters.sessionType,
          keyword: null,
        }),
        listSharedContent(db, edition.id, userId),
      ])
    : [[], []];
  const sessions = ended.filter((session) => matchesSearch(session, filters.keyword));
  const { media, playlist } = gatherContent(sessions, shared);
  // Only for recordings the page shows, so a kept recording's key never reaches it.
  const playable = new Set(Object.values(media).flatMap((m) => [...m.videos, ...m.audios].flatMap((item) => (item.source ? [item.source] : []))));
  const saved = playable.size ? await listProgress(db, userId) : {};
  const progress = Object.fromEntries(Object.entries(saved).filter(([key]) => playable.has(key)));
  return {
    year: edition?.year ?? null,
    filters,
    zone,
    sessions: sessions.map(({ id, title, sessionTypes, startsAt, endsAt, hosts, imageKey, hostAvatarKey, hostName, eventImageKey }) => ({
      id,
      title,
      sessionTypes,
      startsAt,
      endsAt,
      hosts,
      imageKey,
      hostAvatarKey,
      hostName,
      eventImageKey,
    })),
    media,
    playlist,
    progress,
  };
}

type Playing = { kind: "video" | "audio"; key: string; title: string };

/** How often an open page looks for sessions that have ended since, in milliseconds. */
const REFRESH_MS = 10 * 60 * 1000;

export default function Content({ loaderData }: Route.ComponentProps) {
  const { year, zone, sessions, media, playlist, filters } = loaderData;
  const progress = useProgress(loaderData.progress);
  const filtered = Boolean(filters.keyword || filters.sessionType);
  useTrackChange(filters.keyword && sessions.length === 0 ? filters.keyword : null, "search_empty", { where: "content" });
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [locked, setLocked] = useState(false);
  const player = useRef<HTMLDivElement>(null);
  const revalidator = useRevalidator();

  // Sessions join the page as they end, so a page left open looks again now and then.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void revalidator.revalidate();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [revalidator]);

  const play = (next: Playing) => {
    setPlaying(next);
    player.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  // Group by the viewer's calendar day; the loader already sorts most recent first.
  const days: { key: string; sessions: typeof sessions }[] = [];
  for (const session of sessions) {
    const key = dayKey(session.startsAt, zone);
    const last = days[days.length - 1];
    if (last?.key === key) last.sessions.push(session);
    else days.push({ key, sessions: [session] });
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">Content</h1>
      <p className="mt-2 max-w-[68ch]">
        Recordings, slides and notes from {year ? `Limicon ${year}` : "Limicon"} sessions that have happened, most recent first. Each
        session appears here once it ends, with whatever its hosts have shared.
      </p>
      {/* A new key after each search resets the boxes, as when Clear empties them. */}
      <SearchBar key={JSON.stringify(filters)} filters={filters} />

      {/* Beside each other once this page has the room, since Immersive's page is narrower than the window. */}
      <div className="@container mt-6">
        <div className="grid gap-8 @2xl:grid-cols-[minmax(0,1fr)_22rem] @2xl:items-start">
          <aside
            ref={player}
            aria-labelledby="playlist"
            className="flex max-h-[80vh] flex-col overflow-hidden rounded-lg border border-brand-c9dadc bg-white @2xl:sticky @2xl:top-4 @2xl:col-start-2 @2xl:row-start-1 @2xl:max-h-[calc(100vh-2rem)] dark:border-brand-24363b dark:bg-brand-12201f"
          >
            <Playlist
              playlist={playlist}
              sessions={sessions}
              progress={progress}
              playing={playing}
              onPlay={play}
              onLocked={() => setLocked(true)}
              zone={zone}
            />
          </aside>

          <div className="@2xl:col-start-1 @2xl:row-start-1">
            {days.length === 0 ? (
              <p>
                {filtered ? (
                  <>
                    No sessions that have happened match your search.{" "}
                    <Link to="/members/content" className="underline">Clear search and filters</Link>
                  </>
                ) : (
                  "No sessions have happened yet. Each one appears here once it ends."
                )}
              </p>
            ) : (
              <div className="grid gap-8">
                {days.map(({ key, sessions: daySessions }) => (
                  <section key={key} aria-labelledby={`day-${key}`}>
                    <h2 id={`day-${key}`} className="sticky top-0 z-10 bg-brand-f4f7f7 py-2 text-lg font-semibold dark:bg-brand-0b1417">
                      {dayHeading(key)}
                    </h2>
                    <ul className="mt-2 grid gap-3">
                      {daySessions.map((session) => (
                        <li key={session.id}>
                          <ContentCard session={session} media={media[session.id]} zone={zone} onPlay={play} onLocked={() => setLocked(true)} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <ParticipantsOnly open={locked} onClose={() => setLocked(false)} />
    </div>
  );
}

/**
 * The search, always in view, and the schedule's session type filter. The filter
 * applies as soon as they change; the search waits for Enter or the button.
 */
function SearchBar({ filters }: { filters: Route.ComponentProps["loaderData"]["filters"] }) {
  const submit = useSubmit();
  const field = "w-full rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e";
  const label = "mb-1 block text-sm font-medium";
  const filtered = Boolean(filters.keyword || filters.sessionType);
  return (
    <Form
      method="get"
      role="search"
      className="mt-4 grid gap-4 rounded-lg border border-brand-c9dadc bg-white p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:items-end dark:border-brand-24363b dark:bg-brand-12201f"
      onChange={(event) => {
        if ((event.target as HTMLElement).tagName === "SELECT") void submit(event.currentTarget);
      }}
    >
      <div>
        <label htmlFor="q" className={label}>Search</label>
        <div className="flex gap-2">
          <input id="q" name="q" type="search" defaultValue={filters.keyword ?? ""} placeholder="Title, host or co-host" className={`${field} min-w-0 flex-1`} />
          <button type="submit" className={`${primaryButton} shrink-0`}>Search</button>
        </div>
      </div>
      <div>
        <label htmlFor="type" className={label}>Session type</label>
        <select id="type" name="type" defaultValue={filters.sessionType ?? ""} className={field}>
          <option value="">All types</option>
          {SESSION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
        </select>
      </div>
      {filtered && (
        <Link to="/members/content" className="justify-self-start text-sm underline sm:col-span-2">
          Clear search and filters
        </Link>
      )}
    </Form>
  );
}

/**
 * Says why a recording won't open: its session's privacy is "Session participants only" and the
 * viewer isn't a host or a member who RSVP'd. The server never sent its address.
 */
function ParticipantsOnly({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (open && el && !el.open) el.showModal();
    else if (!open && el?.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="participants-only-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <h2 id="participants-only-title" className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="lock" className="size-5" />
        Participants only
      </h2>
      <p className="mt-2">
        This session's privacy setting is “Session participants only,” so its recording is only for the hosts and the people who
        RSVP'd.
      </p>
      <button type="button" onClick={onClose} autoFocus className="mt-5 rounded-lg bg-brand-15383f px-4 py-2 font-semibold text-white dark:bg-brand-8cc7d3 dark:text-brand-0b1417">
        OK
      </button>
    </dialog>
  );
}

/** A recording counts as watched once this much of it has played. */
const WATCHED = 0.95;

/** Past this many seconds, a recording shows Resume and picks up where the viewer left it. */
const STARTED = 1;

/** How often a playing recording saves its place, in seconds. */
const SAVE_EVERY = 10;

type Progressed = {
  get: (key: string) => Progress | undefined;
  /** Saves the place on the server, and shows it at once. */
  save: (key: string, media: HTMLMediaElement, ended?: boolean) => void;
};

/** The viewer's place in each recording: as the page loaded, then as they play. */
function useProgress(loaded: Record<string, Progress>): Progressed {
  const [local, setLocal] = useState<Record<string, Progress>>({});
  const get = useCallback((key: string) => local[key] ?? loaded[key], [local, loaded]);
  const save = useCallback((key: string, media: HTMLMediaElement, ended = false) => {
    const duration = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : null;
    const position = ended && duration ? duration : media.currentTime;
    const finished = ended || (duration !== null && position >= duration * WATCHED);
    setLocal((now) => ({ ...now, [key]: { position, duration, finished } }));
    const body = new FormData();
    body.set("key", key);
    body.set("position", String(position));
    if (duration) body.set("duration", String(duration));
    body.set("finished", String(finished));
    // A plain request, so saving doesn't reload the page's data; keepalive lets it finish as the page closes.
    void fetch("/members/content/progress", { method: "POST", body, keepalive: true }).catch(() => null);
  }, []);
  return { get, save };
}

/**
 * The player, and every recording, the most recently added first, each with its session's picture
 * (its own photo, else its host's profile picture, else the event's image) and whether the viewer has watched it: grayed out with Start over once
 * watched, Resume when partly watched, and Play otherwise. A recording picks up where the viewer
 * left it, and plays the next one down when it ends.
 */
function Playlist({
  playlist,
  sessions,
  progress,
  playing,
  onPlay,
  onLocked,
  zone,
}: {
  playlist: PlaylistItem[];
  sessions: CardSession[];
  progress: Progressed;
  playing: Playing | null;
  onPlay: (item: Playing) => void;
  onLocked: () => void;
  zone: string;
}) {
  /** What plays on the page: not links, and not recordings kept for participants. */
  const toPlaying = (item: PlaylistItem): Playing | null =>
    item.kind === "link" || item.source === null ? null : { kind: item.kind, key: item.source, title: item.title };
  const index = playing ? playlist.findIndex((item) => item.source === playing.key) : -1;
  const playNext = () => {
    const next = playlist.slice(index + 1).map(toPlaying).find(Boolean);
    if (index >= 0 && next) onPlay(next);
  };
  // Until something is chosen, the first recording that plays here is ready to start.
  const shown = playing ?? playlist.map(toPlaying).find(Boolean) ?? null;
  const lastSaved = useRef(0);
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const element = useRef<HTMLMediaElement | null>(null);
  const resumed = useRef<string | null>(null);

  /** A watched recording starts over; a partly watched one resumes. Once per recording shown. */
  const resume = (key: string, media: HTMLMediaElement) => {
    if (resumed.current === key) return;
    resumed.current = key;
    const place = progress.get(key);
    if (place && !place.finished && place.position > STARTED) media.currentTime = place.position;
    lastSaved.current = media.currentTime;
  };
  // The page's first player can load before its handlers are attached, so it misses loadedmetadata.
  const shownKey = shown?.key;
  useEffect(() => {
    const media = element.current;
    if (shownKey && media && media.readyState >= HTMLMediaElement.HAVE_METADATA) resume(shownKey, media);
  });

  const mediaEvents = (key: string) => ({
    ref: (media: HTMLMediaElement | null) => {
      element.current = media;
    },
    onLoadedMetadata: (event: React.SyntheticEvent<HTMLMediaElement>) => resume(key, event.currentTarget),
    onTimeUpdate: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const media = event.currentTarget;
      if (Math.abs(media.currentTime - lastSaved.current) < SAVE_EVERY) return;
      lastSaved.current = media.currentTime;
      progress.save(key, media);
    },
    onPause: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      if (!event.currentTarget.ended) progress.save(key, event.currentTarget);
    },
    onEnded: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      progress.save(key, event.currentTarget, true);
      playNext();
    },
  });

  return (
    <>
      <h2 id="playlist" className="px-4 pt-3 text-lg font-semibold">
        Playlist <span className="text-sm font-normal opacity-80">· newest first</span>
      </h2>
      {shown && (
        <div className="px-4 pt-2">
          {shown.kind === "video" ? (
            <video
              key={shown.key}
              src={contentFileUrl(shown.key)}
              controls
              autoPlay={Boolean(playing)}
              preload="metadata"
              {...mediaEvents(shown.key)}
              className="aspect-video w-full rounded-lg bg-black"
            >
              Your browser can't play this video.
            </video>
          ) : (
            <audio key={shown.key} src={contentFileUrl(shown.key)} controls autoPlay={Boolean(playing)} preload="metadata" {...mediaEvents(shown.key)} className="w-full">
              Your browser can't play this recording.
            </audio>
          )}
          <p className="mt-1 text-sm font-medium break-words" aria-live="polite">
            {playing ? "Now playing: " : "Up first: "}
            {shown.title}
          </p>
        </div>
      )}
      {playlist.length === 0 ? (
        <p className="px-4 pt-2 pb-4 text-sm">Recordings appear here as hosts share them.</p>
      ) : (
        <ol className="mt-2 min-h-0 flex-1 overflow-y-auto border-t border-brand-c9dadc py-1 dark:border-brand-24363b">
          {playlist.map((item) => {
            const current = playing?.key === item.source;
            const session = byId.get(item.sessionId);
            const place = item.source && item.kind !== "link" ? progress.get(item.source) : undefined;
            const state: Watch = item.source === null ? "locked" : item.kind === "link" ? "link" : place?.finished ? "watched" : place && place.position > STARTED ? "resume" : "new";
            const row = "flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-brand-f4f7f7 dark:hover:bg-brand-162826";
            const body = (
              <>
                <Thumbnail
                  photo={session ? sessionPhoto(session) : null}
                  state={state}
                  fraction={place?.duration ? place.position / place.duration : 0}
                />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-semibold break-words">{item.title}</span>
                  {session && session.hosts.length > 0 && <span className="block truncate text-xs">{session.hosts.join(", ")}</span>}
                  <span className="block text-xs opacity-80">
                    {dayHeading(dayKey(item.startsAt, zone))}
                    {state === "locked" ? " · participants only" : state === "link" && " · opens on another site"}
                  </span>
                  <span className="sr-only">{WATCH_LABELS[state]}</span>
                </span>
              </>
            );
            return (
              <li key={item.id} className={current ? "bg-brand-e3eef0 dark:bg-brand-24363b" : undefined}>
                {item.source === null ? (
                  <button type="button" onClick={onLocked} className={row}>
                    {body}
                  </button>
                ) : item.kind === "link" ? (
                  <a href={item.source} target="_blank" rel="noreferrer" className={row}>
                    {body}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <button type="button" onClick={() => onPlay(toPlaying(item)!)} aria-current={current ? "true" : undefined} className={row}>
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

type Watch = "new" | "resume" | "watched" | "locked" | "link";

/** What a screen reader hears for each row, as the picture shows it. */
const WATCH_LABELS: Record<Watch, string> = {
  new: ", not watched yet",
  resume: ", partly watched: resumes where you left off",
  watched: ", watched: starts over",
  locked: ", for participants only",
  link: "",
};

/**
 * A playlist row's picture, as on YouTube: the session's picture (sessionPhoto), with Play,
 * Resume and a bar of how far they got, or grayed out with Start over once watched.
 */
function Thumbnail({ photo, state, fraction }: { photo: Photo | null; state: Watch; fraction: number }) {
  const badge = "flex items-center justify-center rounded-full bg-black/65 text-white";
  return (
    <span className="relative block aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-brand-0b1417">
      {photo && (
        <img
          src={photo.src}
          alt=""
          loading="lazy"
          decoding="async"
          // Limicon's logo sits inside the box; a photo fills it.
          className={`size-full ${photo.kind === "logo" ? "object-contain" : "object-cover"} ${state === "watched" ? "opacity-60 grayscale" : ""}`}
        />
      )}
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
        {state === "resume" ? (
          <span className="rounded-lg bg-black/70 px-2 py-0.5 text-xs font-semibold tracking-wide text-white uppercase">Resume</span>
        ) : (
          <span className={`${badge} size-9`}>
            <Icon name={state === "watched" ? "replay" : state === "locked" ? "lock" : state === "link" ? "link" : "play"} className="size-5" />
          </span>
        )}
      </span>
      {(state === "resume" || state === "watched") && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-white/40">
          <span className="block h-full bg-[#E5484D]" style={{ width: `${Math.round((state === "watched" ? 1 : fraction) * 100)}%` }} />
        </span>
      )}
    </span>
  );
}

type CardSession = Route.ComponentProps["loaderData"]["sessions"][number];

/** A session as on the schedule, with a button for each thing its hosts shared, and none for what they didn't. */
function ContentCard({
  session,
  media,
  zone,
  onPlay,
  onLocked,
}: {
  session: CardSession;
  media: SessionMedia | undefined;
  zone: string;
  onPlay: (item: Playing) => void;
  onLocked: () => void;
}) {
  const numbered = (label: string, i: number, all: unknown[]) => (all.length > 1 ? `${label} ${i + 1}` : label);
  const button =
    "inline-flex items-center gap-1.5 rounded-lg border border-brand-15383f px-3 py-1.5 text-sm font-semibold hover:bg-brand-e3eef0 dark:border-brand-8cc7d3 dark:hover:bg-brand-24363b";
  /** A recording kept for participants: the same button, which opens the pop-up. */
  const lockedButton = (item: Shared, icon: IconName, label: string) => (
    <button key={item.id} type="button" onClick={onLocked} className={button}>
      <Icon name={icon} className="size-4" />
      {label}
      <Icon name="lock" className="size-3.5 opacity-80" />
      <span className="sr-only">: {session.title}, for participants only</span>
    </button>
  );
  return (
    <article
      aria-labelledby={`content-${session.id}`}
      className="flex overflow-hidden rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f"
    >
      <span aria-hidden="true" className="w-1.5 shrink-0" style={{ background: sessionColor(session) }} />
      <SessionPhoto session={session} className="mt-4 ml-3 size-16 sm:ml-4 sm:size-20" />
      <div className="grid min-w-0 flex-1 gap-1 p-4 pl-3 sm:pl-4">
        <h3 id={`content-${session.id}`} className="text-lg font-semibold break-words">
          <Link to={`/members/schedule/${session.id}`} className="hover:underline">{session.title}</Link>
        </h3>
        {session.hosts.length > 0 && <p className="text-sm">With {session.hosts.join(", ")}</p>}
        <p className="text-sm opacity-80 tabular-nums">{timeRange(session.startsAt, session.endsAt, zone)}</p>
        {media && (
          <div className="mt-2 flex flex-wrap gap-2">
            {media.videos.map((v, i, all) => {
              const label = numbered("Video", i, all);
              if (v.source === null) return lockedButton(v, "play", label);
              const key = v.source;
              return (
                <button key={v.id} type="button" onClick={() => onPlay({ kind: "video", key, title: session.title })} className={button}>
                  <Icon name="play" className="size-4" />
                  {label}
                  <span className="sr-only">: play {session.title}</span>
                </button>
              );
            })}
            {media.links.map((link, i, all) => {
              const label = numbered("Recording", i, all);
              if (link.source === null) return lockedButton(link, "play", label);
              return (
                <a key={link.id} href={link.source} target="_blank" rel="noreferrer" className={button}>
                  <Icon name="play" className="size-4" />
                  {label}
                  <Icon name="link" className="size-3.5 opacity-80" />
                  <span className="sr-only">: watch {session.title} on another site (opens in a new tab)</span>
                </a>
              );
            })}
            {media.audios.map((a, i, all) => {
              const label = numbered("Audio", i, all);
              if (a.source === null) return lockedButton(a, "audio", label);
              const key = a.source;
              return (
                <button key={a.id} type="button" onClick={() => onPlay({ kind: "audio", key, title: session.title })} className={button}>
                  <Icon name="audio" className="size-4" />
                  {label}
                  <span className="sr-only">: listen to {session.title}</span>
                </button>
              );
            })}
            {media.transcripts.map((t, i, all) => {
              const label = numbered("Transcript", i, all);
              if (t.source === null) return lockedButton(t, "transcript", label);
              return (
                <a key={t.id} href={contentFileUrl(t.source)} target="_blank" rel="noreferrer" className={button}>
                  <Icon name="transcript" className="size-4" />
                  {label}
                  <span className="sr-only">: {session.title} (opens in a new tab)</span>
                </a>
              );
            })}
            {media.files.map((f) =>
              f.source === null ? (
                lockedButton(f, "file", f.name)
              ) : (
                <a key={f.id} href={contentFileUrl(f.source)} target="_blank" rel="noreferrer" className={`${button} max-w-full font-normal`}>
                  <Icon name="file" className="size-4 shrink-0" />
                  <span className="truncate">{f.name}</span>
                  <span className="shrink-0 text-xs opacity-70">{fileSize(f.size)}</span>
                </a>
              ),
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** Icons from Google's Material Icons (Apache License 2.0), drawn in the text's color. */
const ICON_PATHS = {
  play: "M8 5v14l11-7z",
  audio:
    "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z",
  transcript: "M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z",
  file: "M6 2c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6H6zm7 7V3.5L18.5 9H13z",
  link: "M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z",
  replay: "M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z",
  lock: "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z",
} as const;

type IconName = keyof typeof ICON_PATHS;

function Icon({ name, className }: { name: IconName; className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className={className}>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
