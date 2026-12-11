/**
 * Submit your session content: the form hosts and co-hosts fill in after a session ends, sharing
 * its articles, notes, slides and recording, and the Content page that shows them to members
 * (docs/feature-content.md). Files are kept under `content/` in the media bucket and served only
 * to members, at contentFileUrl. Shared by server and page code.
 */
import type { AddedAnswer } from "~/lib/form-builder";

export const CONTENT_QUESTIONS = {
  files:
    "If you hosted a session and have any articles, notes, slideshow presentations, or additional files associated with your session, please upload them here.",
  filesHelp: "Add up to 10 files, one at a time.",
  recording: "If you recorded your session, do you have a link or a file to share?",
  recordingHelp:
    "If your session's privacy is set to “Session participants only,” only you, your co-hosts and the people who RSVP'd will be able to open the recording.",
  link: "Link",
  linkLabel: "Link to the recording",
  file: "File",
  fileLabel: "Recording files",
  fileHelp: "Add up to 5 files, such as the video, the audio and the transcript.",
} as const;

export const FILES_MAX = 10;
export const RECORDING_FILES_MAX = 5;

/** About five hours of Zoom's HD video. Larger files go up in parts (PART_BYTES), so the size isn't held to a request's limit. */
export const CONTENT_MAX_BYTES = 5 * 1024 * 1024 * 1024;

/** Each upload request carries one part. Storage needs every part but the last to be the same size, and at least 5 MB. */
export const PART_BYTES = 10 * 1024 * 1024;

/** What a recording file is, which picks its button on the Content page. */
export type RecordingRole = "video" | "audio" | "transcript" | "other";

export const RECORDING_ROLES: { value: RecordingRole; label: string }[] = [
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
  { value: "transcript", label: "Transcript" },
  { value: "other", label: "Something else" },
];

type FileType = {
  /** The type it's served as, never what the uploader's browser claimed. */
  type: string;
  /** What a recording file of this type usually is. */
  role: RecordingRole;
  /** Opens in the browser rather than downloading. */
  inline: boolean;
};

const file = (type: string, role: RecordingRole, inline: boolean): FileType => ({ type, role, inline });
const text = "text/plain; charset=utf-8";

/** The file types the form takes, by extension. No web pages or SVGs, which could run scripts. */
export const CONTENT_TYPES: Record<string, FileType> = {
  mp4: file("video/mp4", "video", true),
  m4v: file("video/mp4", "video", true),
  mov: file("video/quicktime", "video", true),
  webm: file("video/webm", "video", true),
  m4a: file("audio/mp4", "audio", true),
  mp3: file("audio/mpeg", "audio", true),
  wav: file("audio/wav", "audio", true),
  ogg: file("audio/ogg", "audio", true),
  aac: file("audio/aac", "audio", true),
  vtt: file(text, "transcript", true),
  srt: file(text, "transcript", true),
  txt: file(text, "transcript", true),
  md: file(text, "other", true),
  pdf: file("application/pdf", "transcript", true),
  doc: file("application/msword", "transcript", false),
  docx: file("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "transcript", false),
  rtf: file("application/rtf", "other", false),
  odt: file("application/vnd.oasis.opendocument.text", "other", false),
  ppt: file("application/vnd.ms-powerpoint", "other", false),
  pptx: file("application/vnd.openxmlformats-officedocument.presentationml.presentation", "other", false),
  odp: file("application/vnd.oasis.opendocument.presentation", "other", false),
  key: file("application/vnd.apple.keynote", "other", false),
  xls: file("application/vnd.ms-excel", "other", false),
  xlsx: file("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "other", false),
  ods: file("application/vnd.oasis.opendocument.spreadsheet", "other", false),
  csv: file(text, "other", true),
  epub: file("application/epub+zip", "other", false),
  jpg: file("image/jpeg", "other", true),
  jpeg: file("image/jpeg", "other", true),
  png: file("image/png", "other", true),
  gif: file("image/gif", "other", true),
  webp: file("image/webp", "other", true),
};

/** What the file pickers offer. */
export const CONTENT_ACCEPT = Object.keys(CONTENT_TYPES).map((ext) => `.${ext}`).join(",");

/** A stored file's key, such as `content/3f2a….mp4`. */
export const CONTENT_KEY = /^content\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z0-9]{2,4})$/;

/** A file name's extension, when the form takes that type. */
export function contentExtension(name: string): string | null {
  const ext = /\.([a-z0-9]{2,4})$/i.exec(name.trim())?.[1]?.toLowerCase();
  return ext && CONTENT_TYPES[ext] ? ext : null;
}

/** The type a stored key is served as, or null for a key the form never makes. */
export function contentType(key: string): FileType | null {
  const ext = CONTENT_KEY.exec(key)?.[1];
  return (ext && CONTENT_TYPES[ext]) || null;
}

/** The address members open a file at. */
export function contentFileUrl(key: string) {
  return `/members/content/files/${key.slice("content/".length)}`;
}

/** What a recording file of this name usually is, for the form's first guess. */
export function guessRole(name: string): RecordingRole {
  const ext = contentExtension(name);
  return ext ? CONTENT_TYPES[ext]!.role : "other";
}

export type ContentFile = { key: string; name: string; size: number };
export type RecordingFile = ContentFile & {
  role: RecordingRole;
  /** When it was first shared, stamped on save (stampAdded). Missing on drafts. */
  addedAt?: string;
};


export type SessionContent = {
  files: ContentFile[];
  recordingLink: string | null;
  recordingFiles: RecordingFile[];
  /** Answers to the questions admins added (app/lib/form-builder.ts). */
  added?: AddedAnswer[];
};

/** Shown without a path, and short enough for a button. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // Control characters and quotes would break the download header.
  const clean = base.replace(/[\u0000-\u001f\u007f"\\]/g, "").trim();
  return [...clean].slice(-200).join("") || "file";
}

/** A web address as typed, with https:// added when it has no scheme; null when it isn't one. */
export function readLink(value: string): string | null {
  const typed = value.trim();
  if (!typed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return withScheme.length <= 2000 ? url.toString() : null;
  } catch {
    return null;
  }
}

type Posted = ContentFile & { role?: string };

function readFiles(form: { getAll(name: string): unknown[] }, name: string): Posted[] | null {
  const files: Posted[] = [];
  for (const raw of form.getAll(name)) {
    let value: unknown;
    try {
      value = JSON.parse(String(raw));
    } catch {
      return null;
    }
    const entry = value as Partial<ContentFile & { role: string }>;
    if (typeof entry?.key !== "string" || !CONTENT_KEY.test(entry.key) || !contentType(entry.key)) return null;
    const size = Number(entry.size);
    files.push({
      key: entry.key,
      name: cleanFileName(String(entry.name ?? "")),
      size: Number.isFinite(size) && size >= 0 ? Math.round(size) : 0,
      ...(typeof entry.role === "string" ? { role: entry.role } : {}),
    });
  }
  // The same file twice counts once.
  return files.filter((f, i) => files.findIndex((other) => other.key === f.key) === i);
}

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string> };

/**
 * Reads the form, submitted or draft. Every question is optional; the recording's link and files
 * count only when their box is ticked. Each file is posted as JSON of its key, name and size,
 * and a recording file also its role, from `recordingRole.<key>`.
 */
export function parseSessionContent(form: { get(name: string): unknown; getAll(name: string): unknown[] }): Parsed<SessionContent> {
  const errors: Record<string, string> = {};
  const uploadAgain = "A file didn't finish uploading. Remove it and add it again.";

  const files = readFiles(form, "file");
  if (!files) errors.files = uploadAgain;
  else if (files.length > FILES_MAX) errors.files = `Add up to ${FILES_MAX} files.`;

  const kinds = new Set(form.getAll("recordingKinds").map(String));
  let recordingLink: string | null = null;
  if (kinds.has("link")) {
    const typed = String(form.get("recordingLink") ?? "");
    recordingLink = readLink(typed);
    if (typed.trim() && !recordingLink) errors.recordingLink = "Enter a web address, such as https://zoom.us/rec/share/….";
  }

  let recordingFiles: RecordingFile[] = [];
  if (kinds.has("file")) {
    const posted = readFiles(form, "recordingFile");
    if (!posted) errors.recordingFiles = uploadAgain;
    else if (posted.length > RECORDING_FILES_MAX) errors.recordingFiles = `Add up to ${RECORDING_FILES_MAX} files.`;
    else {
      recordingFiles = posted.map(({ role: _role, ...f }) => {
        const chosen = String(form.get(`recordingRole.${f.key}`) ?? "");
        const role = RECORDING_ROLES.some((r) => r.value === chosen) ? (chosen as RecordingRole) : guessRole(f.name);
        return { ...f, role };
      });
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { files: files!.map(({ role: _role, ...f }) => f), recordingLink, recordingFiles } };
}

/** Every file key a form's answers hold. */
export function contentKeys(content: Pick<SessionContent, "files" | "recordingFiles"> | null | undefined): string[] {
  return content ? [...content.files, ...content.recordingFiles].map((f) => f.key) : [];
}

/**
 * When each recording was first shared, for the playlist's newest-first order: a file or link
 * already on the submitted form keeps its time, so editing the form moves nothing up, and a new
 * one gets `now`.
 */
export function stampAdded(
  earlier: { recordingFiles: RecordingFile[]; recordingLink: string | null; recordingLinkAddedAt: string | null } | null,
  next: Pick<SessionContent, "recordingFiles" | "recordingLink">,
  now: string,
): { recordingFiles: RecordingFile[]; recordingLinkAddedAt: string | null } {
  const known = new Map((earlier?.recordingFiles ?? []).map((f) => [f.key, f.addedAt]));
  return {
    recordingFiles: next.recordingFiles.map((f) => ({ ...f, addedAt: known.get(f.key) ?? now })),
    recordingLinkAddedAt: !next.recordingLink
      ? null
      : earlier?.recordingLink === next.recordingLink && earlier.recordingLinkAddedAt
        ? earlier.recordingLinkAddedAt
        : now,
  };
}

/** A size such as "4.2 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

// --- The Content page --------------------------------------------------------------------------

/** One host's submitted content, as the Content page reads it. */
export type Submission = {
  sessionId: string;
  files: ContentFile[];
  recordingLink: string | null;
  recordingFiles: RecordingFile[];
  /** False when the recording is for the session's participants only and the viewer isn't one. */
  recordingVisible: boolean;
  submittedAt: Date | string;
  recordingLinkAddedAt: Date | string | null;
};

/**
 * Something shared, as the page shows it. `source` is a content key for a file or the web address
 * for a link, and null when it's a recording kept for the session's participants: the page shows
 * its button, which says so, and never learns where it is.
 */
export type Shared = { id: string; name: string; source: string | null };

/** What a session's card shows: a button for each recording file, link and file, and nothing for what nobody shared. */
export type SessionMedia = {
  videos: Shared[];
  audios: Shared[];
  transcripts: Shared[];
  links: Shared[];
  files: (Shared & { size: number })[];
};

/** A recording in the playlist: a file that plays on the page, or a link that opens elsewhere. */
export type PlaylistItem = {
  id: string;
  sessionId: string;
  title: string;
  startsAt: Date;
  kind: "video" | "audio" | "link";
  /** As in Shared: null for a recording kept for the session's participants. */
  source: string | null;
  /** When a host shared it, as an ISO time. */
  addedAt: string;
};

const iso = (time: Date | string) => new Date(time).toISOString();

/**
 * Each session's media, from every host's submission, and the playlist: one entry for each of a
 * session's recordings, the most recently added first. The playlist takes a session's video; its audio
 * only when it has no video, and its links only when it has neither, so Zoom's video and audio of
 * one recording play once. A recording the viewer may not open (`recordingVisible` false) keeps
 * its place, without its key or address.
 */
export function gatherContent(
  sessions: readonly { id: string; title: string; startsAt: Date }[],
  submissions: readonly Submission[],
): { media: Record<string, SessionMedia>; playlist: PlaylistItem[] } {
  const media: Record<string, SessionMedia> = {};
  const added = new Map<Shared, string>();
  const known = new Set(sessions.map((s) => s.id));
  for (const sub of submissions) {
    if (!known.has(sub.sessionId)) continue;
    const m = (media[sub.sessionId] ??= { videos: [], audios: [], transcripts: [], links: [], files: [] });
    m.files.push(...sub.files.map(({ key, name, size }) => ({ id: key, name, source: key, size })));
    const open = sub.recordingVisible;
    // A kept recording's id must not be its key either.
    const id = (real: string) => (open ? real : `${sub.sessionId}:${Object.values(m).flat().length}`);
    if (sub.recordingLink && !m.links.some((l) => l.source === sub.recordingLink && open)) {
      const shared = { id: id(sub.recordingLink), name: "", source: open ? sub.recordingLink : null };
      m.links.push(shared);
      added.set(shared, iso(sub.recordingLinkAddedAt ?? sub.submittedAt));
    }
    for (const f of sub.recordingFiles) {
      const shared = { id: id(f.key), name: f.name, source: open ? f.key : null };
      added.set(shared, iso(f.addedAt ?? sub.submittedAt));
      if (f.role === "video") m.videos.push(shared);
      else if (f.role === "audio") m.audios.push(shared);
      else if (f.role === "transcript") m.transcripts.push(shared);
      else m.files.push({ ...shared, size: f.size });
    }
  }

  const playlist: PlaylistItem[] = [];
  for (const session of sessions) {
    const m = media[session.id];
    if (!m) continue;
    const base = { sessionId: session.id, title: session.title, startsAt: session.startsAt };
    const [kind, items] = m.videos.length ? (["video", m.videos] as const) : m.audios.length ? (["audio", m.audios] as const) : (["link", m.links] as const);
    playlist.push(...items.map((item) => ({ ...base, id: item.id, kind, source: item.source, addedAt: added.get(item)! })));
  }
  // Most recently added first; recordings added together keep their session's order.
  playlist.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || a.title.localeCompare(b.title));
  return { media, playlist };
}

/** Lowercase, without accents, so "jose" finds "José". */
function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Whether a session matches the Content page's search: every word typed appears in its title or
 * in a host's or co-host's name, in any order, ignoring case and accents. A blank search matches
 * everything.
 */
export function matchesSearch(session: { title: string; hosts: readonly string[] }, query: string | null): boolean {
  const words = fold(query ?? "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold([session.title, ...session.hosts].join(" "));
  return words.every((word) => haystack.includes(word));
}
