import { describe, expect, test } from "vitest";

import {
  cleanFileName,
  contentExtension,
  contentType,
  gatherContent,
  guessRole,
  matchesSearch,
  parseSessionContent,
  readLink,
  stampAdded,
  type Submission,
} from "./session-content";

const KEY = (n: number, ext: string) => `content/3f2a0000-0000-4000-8000-00000000000${n}.${ext}`;

function formOf(entries: [string, string][]) {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

describe("file types", () => {
  test("takes documents, slides, recordings and transcripts, but never web pages or SVGs", () => {
    expect(contentExtension("Notes.PDF")).toBe("pdf");
    expect(contentExtension("deck.pptx")).toBe("pptx");
    expect(contentExtension("GMT20270317-Recording.transcript.vtt")).toBe("vtt");
    expect(contentExtension("page.html")).toBeNull();
    expect(contentExtension("drawing.svg")).toBeNull();
    expect(contentExtension("no-extension")).toBeNull();
    expect(contentType(KEY(1, "mp4"))?.type).toBe("video/mp4");
    expect(contentType("content/../secret.mp4")).toBeNull();
  });

  test("guesses what a recording file is from its name", () => {
    expect(guessRole("zoom_0.mp4")).toBe("video");
    expect(guessRole("audio_only.m4a")).toBe("audio");
    expect(guessRole("closed_caption.vtt")).toBe("transcript");
    expect(guessRole("slides.pptx")).toBe("other");
  });

  test("keeps only a file's own name", () => {
    expect(cleanFileName('C:\\Users\\me\\My "talk".pdf')).toBe("My talk.pdf");
    expect(cleanFileName("")).toBe("file");
  });
});

describe("readLink", () => {
  test("adds https:// when it's left off, and turns away what isn't a web address", () => {
    expect(readLink("zoom.us/rec/share/abc")).toBe("https://zoom.us/rec/share/abc");
    expect(readLink("https://example.org/a b")).toBe("https://example.org/a%20b");
    expect(readLink("javascript:alert(1)")).toBeNull();
    expect(readLink("not a link")).toBeNull();
    expect(readLink("  ")).toBeNull();
  });
});

describe("parseSessionContent", () => {
  test("reads files, and the recording's link and files only when their boxes are ticked", () => {
    const parsed = parseSessionContent(
      formOf([
        ["file", JSON.stringify({ key: KEY(1, "pdf"), name: "Slides.pdf", size: 10 })],
        ["file", JSON.stringify({ key: KEY(1, "pdf"), name: "Slides.pdf", size: 10 })],
        ["recordingKinds", "file"],
        ["recordingLink", "https://zoom.us/rec/x"],
        ["recordingFile", JSON.stringify({ key: KEY(2, "mp4"), name: "video.mp4", size: 20 })],
        ["recordingFile", JSON.stringify({ key: KEY(3, "vtt"), name: "captions.vtt", size: 5 })],
        [`recordingRole.${KEY(3, "vtt")}`, "other"],
      ]),
    );
    expect(parsed).toEqual({
      ok: true,
      value: {
        files: [{ key: KEY(1, "pdf"), name: "Slides.pdf", size: 10 }],
        recordingLink: null,
        recordingFiles: [
          { key: KEY(2, "mp4"), name: "video.mp4", size: 20, role: "video" },
          { key: KEY(3, "vtt"), name: "captions.vtt", size: 5, role: "other" },
        ],
      },
    });
  });

  test("turns away a bad link and a file that isn't one of ours", () => {
    expect(parseSessionContent(formOf([["recordingKinds", "link"], ["recordingLink", "nope"]]))).toMatchObject({ ok: false, errors: { recordingLink: expect.any(String) } });
    expect(parseSessionContent(formOf([["file", JSON.stringify({ key: "voice/x.webm", name: "x" })]]))).toMatchObject({ ok: false, errors: { files: expect.any(String) } });
    expect(parseSessionContent(formOf([["file", "{"]]))).toMatchObject({ ok: false });
    const eleven = Array.from({ length: 11 }, (_, i): [string, string] => ["file", JSON.stringify({ key: `content/3f2a0000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}.pdf`, name: "a.pdf", size: 1 })]);
    expect(parseSessionContent(formOf(eleven))).toMatchObject({ ok: false, errors: { files: "Add up to 10 files." } });
  });
});

describe("gatherContent", () => {
  const sessions = [
    { id: "late", title: "Late", startsAt: new Date("2027-03-18T12:00:00Z") },
    { id: "early", title: "Early", startsAt: new Date("2027-03-17T12:00:00Z") },
    { id: "quiet", title: "Quiet", startsAt: new Date("2027-03-17T15:00:00Z") },
  ];
  const sub = (sessionId: string, over: Partial<Submission>): Submission => ({
    sessionId,
    files: [],
    recordingLink: null,
    recordingFiles: [],
    recordingVisible: true,
    submittedAt: "2027-03-19T12:00:00Z",
    recordingLinkAddedAt: null,
    ...over,
  });

  test("sorts each recording into its button, and lists each recording once, sessions added together earliest first", () => {
    const { media, playlist } = gatherContent(sessions, [
      sub("late", { recordingLink: "https://zoom.us/rec/late" }),
      sub("early", {
        files: [{ key: KEY(1, "pdf"), name: "Slides.pdf", size: 3 }],
        recordingFiles: [
          { key: KEY(2, "mp4"), name: "v.mp4", size: 1, role: "video" },
          { key: KEY(3, "m4a"), name: "a.m4a", size: 1, role: "audio" },
          { key: KEY(4, "vtt"), name: "t.vtt", size: 1, role: "transcript" },
          { key: KEY(5, "txt"), name: "chat.txt", size: 1, role: "other" },
        ],
      }),
      sub("gone", { recordingLink: "https://example.org" }),
    ]);
    expect(media.early).toMatchObject({
      videos: [{ source: KEY(2, "mp4") }],
      audios: [{ source: KEY(3, "m4a") }],
      transcripts: [{ source: KEY(4, "vtt") }],
      files: [{ name: "Slides.pdf" }, { name: "chat.txt" }],
      links: [],
    });
    expect(media.quiet).toBeUndefined();
    expect(media.gone).toBeUndefined();
    expect(playlist.map((item) => [item.sessionId, item.kind])).toEqual([
      ["early", "video"],
      ["late", "link"],
    ]);
  });

  test("the playlist takes a session's audio when it has no video", () => {
    const { playlist } = gatherContent(sessions, [
      sub("early", { recordingFiles: [{ key: KEY(3, "m4a"), name: "a.m4a", size: 1, role: "audio" }], recordingLink: "https://zoom.us/rec/x" }),
    ]);
    expect(playlist).toMatchObject([{ sessionId: "early", kind: "audio", source: KEY(3, "m4a") }]);
  });

  test("keeps a participants-only recording's place, without its key or address", () => {
    const { media, playlist } = gatherContent(sessions, [
      sub("early", {
        recordingVisible: false,
        recordingLink: "https://zoom.us/rec/x",
        recordingFiles: [{ key: KEY(2, "mp4"), name: "v.mp4", size: 1, role: "video" }],
        files: [{ key: KEY(1, "pdf"), name: "Notes.pdf", size: 1 }],
      }),
    ]);
    expect(media.early).toMatchObject({ videos: [{ source: null }], links: [{ source: null }], files: [{ source: KEY(1, "pdf") }] });
    expect(playlist).toMatchObject([{ sessionId: "early", kind: "video", source: null }]);
    expect(JSON.stringify({ media, playlist })).not.toMatch(/zoom\.us|00000000002/);
  });
});

describe("the playlist's order", () => {
  const sessions = [
    { id: "a", title: "A", startsAt: new Date("2027-03-17T12:00:00Z") },
    { id: "b", title: "B", startsAt: new Date("2027-03-18T12:00:00Z") },
  ];
  const base = { files: [], recordingVisible: true, recordingLinkAddedAt: null, submittedAt: new Date("2027-03-19T00:00:00Z") };

  test("puts the most recently added recording on top, whenever its session was", () => {
    const { playlist } = gatherContent(sessions, [
      { ...base, sessionId: "a", recordingLink: null, recordingFiles: [{ key: KEY(1, "mp4"), name: "a.mp4", size: 1, role: "video", addedAt: "2027-03-21T00:00:00Z" }] },
      { ...base, sessionId: "b", recordingLink: "https://zoom.us/rec/b", recordingLinkAddedAt: new Date("2027-03-20T00:00:00Z"), recordingFiles: [] },
    ]);
    expect(playlist.map((item) => [item.sessionId, item.addedAt])).toEqual([
      ["a", "2027-03-21T00:00:00.000Z"],
      ["b", "2027-03-20T00:00:00.000Z"],
    ]);
  });

  test("counts a recording saved without a time from when its form was submitted", () => {
    const { playlist } = gatherContent(sessions, [
      { ...base, sessionId: "a", recordingLink: null, recordingFiles: [{ key: KEY(1, "m4a"), name: "a.m4a", size: 1, role: "audio" }] },
    ]);
    expect(playlist[0]).toMatchObject({ addedAt: "2027-03-19T00:00:00.000Z" });
  });
});

describe("stampAdded", () => {
  const video = { key: KEY(1, "mp4"), name: "v.mp4", size: 1, role: "video" as const };
  const audio = { key: KEY(2, "m4a"), name: "a.m4a", size: 1, role: "audio" as const };

  test("keeps the time of a recording already shared, and stamps a new one now", () => {
    const earlier = { recordingFiles: [{ ...video, addedAt: "2027-03-18T00:00:00Z" }], recordingLink: "https://zoom.us/rec/x", recordingLinkAddedAt: "2027-03-18T00:00:00Z" };
    expect(stampAdded(earlier, { recordingFiles: [video, audio], recordingLink: "https://zoom.us/rec/x" }, "NOW")).toEqual({
      recordingFiles: [{ ...video, addedAt: "2027-03-18T00:00:00Z" }, { ...audio, addedAt: "NOW" }],
      recordingLinkAddedAt: "2027-03-18T00:00:00Z",
    });
  });

  test("stamps a changed link now, and none when there's no link", () => {
    const earlier = { recordingFiles: [], recordingLink: "https://zoom.us/rec/x", recordingLinkAddedAt: "2027-03-18T00:00:00Z" };
    expect(stampAdded(earlier, { recordingFiles: [], recordingLink: "https://zoom.us/rec/y" }, "NOW").recordingLinkAddedAt).toBe("NOW");
    expect(stampAdded(null, { recordingFiles: [video], recordingLink: null }, "NOW")).toEqual({ recordingFiles: [{ ...video, addedAt: "NOW" }], recordingLinkAddedAt: null });
  });
});

describe("matchesSearch", () => {
  const session = { title: "Breathwork at Dawn", hosts: ["María López", "Sam Okafor"] };

  test("finds every word typed in the title or a host's or co-host's name, ignoring case and accents", () => {
    expect(matchesSearch(session, "breath")).toBe(true);
    expect(matchesSearch(session, "maria BREATH")).toBe(true);
    expect(matchesSearch(session, "okafor")).toBe(true);
    expect(matchesSearch(session, "  ")).toBe(true);
    expect(matchesSearch(session, null)).toBe(true);
  });

  test("leaves out a session missing any word", () => {
    expect(matchesSearch(session, "breath yoga")).toBe(false);
    expect(matchesSearch(session, "sunset")).toBe(false);
  });
});
