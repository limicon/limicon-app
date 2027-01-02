/**
 * The members' forms that admins change in the console's Forms pages (docs/feature-admin-console.md
 * → Forms): Host a Session, Host Feedback, Session Participant Feedback, Submit your session content, the
 * Incident Report and the Stitchfest Application. Each form lists
 * the text of its built-in questions, by a key that never changes, with the wording that ships with
 * the app. Admins reword them and hide the optional ones, or in the Incident Report delete them;
 * what each stores and what the app does with it stay in code. The questions and sections admins add are in app/lib/form-builder.ts.
 * Shared by server and page code.
 */
import { EXPERIENCE_OPTIONS, FEEDBACK_KINDS, HARVEST_QUESTIONS, HOST_QUESTIONS, TENSION_OPTIONS } from "~/lib/feedback";
import {
  AFFECTED_OPTIONS,
  CONTACT_OPTIONS,
  INCIDENT_QUESTIONS,
  OTHERS_ROLE_OPTIONS,
  PLACE_OPTIONS,
  PREFERENCE_OPTIONS,
  ROLE_OPTIONS,
  STOP_OPTIONS,
  TYPE_OPTIONS,
  YES_NO_OPTIONS,
  type Option,
} from "~/lib/incidents";
import { CONTENT_QUESTIONS } from "~/lib/session-content";
import { AI_PERMISSIONS, RECORDING_AUDIENCES, REPEATS } from "~/lib/session-form";
import { LOOKING_FOR_OPTIONS, STITCHFEST_APPLY_PATH } from "~/lib/stitchfest";

export type WordingItem = {
  key: string;
  /** What the text is, for the editor, such as "Question" or "Hint". */
  label: string;
  /** The wording that ships with the app. */
  text: string;
  /** Edited in a box of several lines. */
  long?: boolean;
  /** An optional question admins may hide, keyed by its question text's key. */
  hideable?: boolean;
};

/**
 * Where admins may add questions (at the end of the section) and sections (after it), named by
 * `slot`. `showIf` is when the form shows the section at all, for one it already hides.
 */
export type WordingSection = {
  heading: string;
  items: WordingItem[];
  slot?: string;
  showIf?: { field: string; values: string[] };
  /** Members see this section's heading, so admins may delete it (app/lib/form-builder.ts → `deletedSections`). */
  memberHeading?: true;
  /** No heading anywhere: the editor runs it on from the section before, as one list. */
  untitled?: true;
};

export const FORM_IDS = ["host-session", "host-feedback", "harvest", "session-content", "incident", "stitchfest", "contact", "co-creation"] as const;
export type FormId = (typeof FORM_IDS)[number];

export type FormInfo = {
  id: FormId;
  title: string;
  /** Who fills it in and when, for the Forms page. */
  summary: string;
  /** The members' page a shared link opens. */
  memberPath: string;
  /**
   * When a shown form appears on members' Home, for the editor's Show setting. A form without it
   * can't be hidden: Host a Session, which its switch on the Limicon page opens and closes, the
   * contact form and Co-Creation Requests.
   */
  whenShown?: string;
  sections: WordingSection[];
  /**
   * The built-in questions admins may delete, each with the hints, choices and paragraphs that go
   * with it. One listed under several questions goes once they're all deleted.
   */
  deletable?: Record<string, string[]>;
};

export function isFormId(value: unknown): value is FormId {
  return FORM_IDS.includes(value as FormId);
}

/**
 * Where a hidden form's address sends members: Home, which says the form isn't open. `form` is a
 * built-in form's id or an added form's slug.
 */
export function formClosedPath(form: string) {
  return `/members?closed=${encodeURIComponent(form)}`;
}

/** Whether the editor's Show setting was posted as on. */
export function readShown(form: { get(name: string): unknown }) {
  return form.get("shown") === "on";
}

/** `{edition}` in a text becomes the edition's name, such as "Limicon 2027". */
export const EDITION_TOKEN = "{edition}";

const item = (key: string, label: string, text: string, long = false): WordingItem => ({ key, label, text, ...(long ? { long } : {}) });

/** An optional question admins may hide. */
const optional = (entry: WordingItem): WordingItem => ({ ...entry, hideable: true });

/** One item per choice, keyed `prefix.choice`. */
const choices = (prefix: string, options: readonly Option[]): WordingItem[] =>
  options.map((option) => item(`${prefix}.${option.key}`, "Choice", option.label, option.label.length > 80));

const choiceKeys = (prefix: string, options: readonly Option[]) => options.map((option) => `${prefix}.${option.key}`);

/** Paragraphs about naming and tagging people, which go once no question asks for names. */
const NAMES_TEXT = ["people.intro", "people.tags"];

export const FORMS: Record<FormId, FormInfo> = {
  "host-session": {
    id: "host-session",
    title: "Host a Session",
    summary: "Members fill it in to put a session on the schedule, and hosts use it again to edit their session.",
    memberPath: "/members/host",
    sections: [
      {
        heading: "Top of the page",
        items: [item("intro", "Introduction", "Save a draft at any time, and publish it to the calendar when it's ready. You can edit it after publishing.", true)],
      },
      {
        heading: "About the session",
        slot: "about",
        memberHeading: true,
        items: [
          item("about.heading", "Section heading", "About the session"),
          item("title.label", "Question", "Session title"),
          item("description.label", "Question", "About this session"),
          item("description.help", "Hint", "What should participants expect? Use the toolbar for bold, italics, underline, lists and links to materials and references.", true),
          optional(item("photo.label", "Question", "Photo")),
          item("photo.help", "Hint", "Shown beside your session on the schedule. Without one, members see your profile picture, or the event's image if you don't have one.", true),
          optional(item("intention.label", "Question", "Intention")),
          item("intention.help", "Hint", "The purpose of the session, or what you hope people take away.", true),
          item("sessionTypes.label", "Question", "Session type"),
          optional(item("experience.label", "Question", "Participant experience")),
        ],
      },
      {
        heading: "Co-hosts",
        slot: "coHosts",
        memberHeading: true,
        items: [
          item("coHosts.heading", "Section heading", "Co-hosts"),
          item("coHosts.label", "Question", "Co-hosts"),
          item(
            "coHosts.help",
            `Hint. ${EDITION_TOKEN} becomes this year's Limicon`,
            `Type @ and the person's name, then choose them from the list. Separate several people with commas. Only members registered for ${EDITION_TOKEN} can co-host. Co-hosts can edit the session, and, like you, they're going without having to RSVP.`,
            true,
          ),
        ],
      },
      {
        heading: "When",
        slot: "when",
        memberHeading: true,
        items: [
          item("when.heading", "Section heading", "When"),
          item("date.label", "Question", "Date"),
          item("start.label", "Question", "Start time"),
          item("length.label", "Question", "Length in minutes"),
          item("timeZone.label", "Question", "Time zone"),
          item("timeZone.help", "Hint", "Enter the date and times as they are in this zone. Everyone else sees them in their own.", true),
          item("repeat.label", "Question", "Does this session repeat?"),
          item("repeat.help", "Hint", "Each date becomes its own session on the calendar, with the same details and co-hosts. You can edit or cancel each one on its own later.", true),
          ...choices("repeat", REPEATS.map((option) => ({ key: option.value || "none", label: option.label }))),
          item("yearRound.label", "Checkbox", "This event will continue beyond Limicon"),
          item("yearRound.help", "Hint", "Liminal Calendar offers sessions year-round. Checking this box adds your event to Liminal Calendar.", true),
        ],
      },
      {
        heading: "Where",
        slot: "where",
        memberHeading: true,
        items: [
          item("where.heading", "Section heading", "Where"),
          item("meetingLink.label", "Question", "Meeting link"),
          item("meetingLink.help", "Hint", "Only members see it. No video room of your own? Email team@limicon.org and we'll provide a shared one.", true),
          item("city.label", "Question, for in-person sessions", "City"),
          item("venue.label", "Question, for in-person sessions", "Venue and directions"),
        ],
      },
      {
        heading: "Recording",
        slot: "recording",
        memberHeading: true,
        items: [
          item("recording.heading", "Section heading", "Recording"),
          item("recorded.label", "Question", "Will you record this session?"),
          item("recorded.yes", "Choice", "Yes"),
          item("recorded.no", "Choice", "No"),
          item("audience.label", "Question", "Who will you share the recording with?"),
          ...RECORDING_AUDIENCES.flatMap((audience) => [
            ...(audience.value === "members" ? [] : [item(`audience.${audience.value}`, "Choice", audience.label)]),
            item(`audience.${audience.value}.help`, audience.value === "members" ? `Hint under “${EDITION_TOKEN} members”` : "Hint under it", audience.help),
          ]),
        ],
      },
      {
        heading: "Limicon AI assistant",
        slot: "ai",
        memberHeading: true,
        items: [
          item("ai.heading", "Section heading", "Limicon AI assistant"),
          item(
            "ai.intro",
            "Explanation",
            "The Limicon AI assistant can attend sessions to record, transcribe or summarize them, and it only ever does what you allow here. No AI features are switched on yet; your answer is kept for when they are. You can change it until the session starts.",
            true,
          ),
          item("ai.label", "Question", "May the Limicon AI assistant attend this session?"),
          item("aiPermissions.label", "Question", "What may it do?"),
          ...AI_PERMISSIONS.map((permission) => item(`aiPermissions.${permission.value}`, "Choice", permission.label)),
        ],
      },
    ],
  },
  "host-feedback": {
    id: "host-feedback",
    title: FEEDBACK_KINDS.host.title,
    summary: "Hosts and co-hosts fill it in after each session they hosted.",
    memberPath: "/members/feedback/host",
    whenShown:
      "It appears on a host's Home after a session they hosted or co-hosted ends, with a count of the forms they still have to fill in. Until then nobody sees it.",
    sections: [
      { heading: "Top of the page", items: [item("intro", "Introduction", FEEDBACK_KINDS.host.intro, true)] },
      {
        heading: "Voice note",
        items: [optional(item("voiceNote", "Question", HOST_QUESTIONS.voiceNote)), item("voiceNoteHelp", "Hint", HOST_QUESTIONS.voiceNoteHelp, true)],
      },
      {
        heading: "Feedback",
        slot: "feedback",
        memberHeading: true,
        items: [
          optional(item("participantCount", "Question", HOST_QUESTIONS.participantCount)),
          item("experience", "Question", HOST_QUESTIONS.experience),
          ...choices("experience", EXPERIENCE_OPTIONS),
          optional(item("howItWent", "Question", HOST_QUESTIONS.howItWent, true)),
          optional(item("organizerFeedback", "Question", HOST_QUESTIONS.organizerFeedback, true)),
          item("hadTensions", "Question", HOST_QUESTIONS.hadTensions),
          item("hadTensionsHelp", "Hint", HOST_QUESTIONS.hadTensionsHelp, true),
        ],
      },
      {
        heading: "Tension (shown when a host answers Yes)",
        slot: "tension",
        showIf: { field: "hadTensions", values: ["yes"] },
        memberHeading: true,
        items: [
          item("tensions", "Question", HOST_QUESTIONS.tensions),
          ...choices("tensions", TENSION_OPTIONS),
          optional(item("tensionsDescription", "Question", HOST_QUESTIONS.tensionsDescription)),
          item("wantsSupport", "Question", HOST_QUESTIONS.wantsSupport, true),
          item("supportYes", "Choice", HOST_QUESTIONS.supportYes),
          item("supportNo", "Choice", HOST_QUESTIONS.supportNo),
        ],
      },
    ],
  },
  harvest: {
    id: "harvest",
    title: FEEDBACK_KINDS.harvest.title,
    summary: "Members who RSVP'd fill it in after each session they joined.",
    memberPath: "/members/feedback/harvest",
    whenShown:
      "It appears on a member's Home after a session they RSVP'd to ends, with a count of the forms they still have to fill in. Until then nobody sees it. A finished session's page also links to it.",
    sections: [
      { heading: "Top of the page", items: [item("intro", "Introduction", FEEDBACK_KINDS.harvest.intro, true)] },
      {
        heading: "Voice note",
        items: [optional(item("voiceNote", "Question", HARVEST_QUESTIONS.voiceNote)), item("voiceNoteHelp", "Hint", HARVEST_QUESTIONS.voiceNoteHelp, true)],
      },
      {
        heading: "Feedback",
        slot: "harvest",
        memberHeading: true,
        items: [
          optional(item("takeaway", "Question", HARVEST_QUESTIONS.takeaway)),
          optional(item("feedBack", "Question", HARVEST_QUESTIONS.feedBack)),
          optional(item("attractedRepelled", "Question", HARVEST_QUESTIONS.attractedRepelled)),
          optional(item("oneWord", "Question", HARVEST_QUESTIONS.oneWord)),
        ],
      },
    ],
  },
  "session-content": {
    id: "session-content",
    title: FEEDBACK_KINDS.content.title,
    summary: "Hosts and co-hosts fill it in after each session they hosted, to share its files and recording on the Content page.",
    memberPath: "/members/feedback/content",
    whenShown:
      "It appears on a host's Home after a session they hosted or co-hosted ends, with a count of the forms they still have to fill in. Until then nobody sees it.",
    sections: [
      { heading: "Top of the page", items: [item("intro", "Introduction", FEEDBACK_KINDS.content.intro, true)] },
      {
        heading: "Files",
        slot: "files",
        items: [optional(item("files", "Question", CONTENT_QUESTIONS.files, true)), item("filesHelp", "Hint", CONTENT_QUESTIONS.filesHelp)],
      },
      {
        heading: "Recording",
        slot: "recording",
        items: [
          optional(item("recording", "Question", CONTENT_QUESTIONS.recording)),
          item("recordingHelp", "Hint", CONTENT_QUESTIONS.recordingHelp, true),
          item("link", "Choice", CONTENT_QUESTIONS.link),
          item("linkLabel", "Question, after Link", CONTENT_QUESTIONS.linkLabel),
          item("file", "Choice", CONTENT_QUESTIONS.file),
          item("fileLabel", "Question, after File", CONTENT_QUESTIONS.fileLabel),
          item("fileHelp", "Hint", CONTENT_QUESTIONS.fileHelp, true),
        ],
      },
    ],
  },
  incident: {
    id: "incident",
    title: "Incident Report",
    summary: "Any member fills it in to tell the Organizing Team about something that may go against the Code of Conduct.",
    memberPath: "/members/incident",
    whenShown: "It's on every member's Home all the time, so anyone can send a report whenever they need to.",
    // Every question but "What happened?", without which there's no report.
    deletable: {
      contactBy: [...choiceKeys("contactBy", CONTACT_OPTIONS), "phone"],
      occurredOn: ["occurredOn.help"],
      occurredTime: [],
      place: choiceKeys("place", PLACE_OPTIONS),
      placeDetails: ["placeDetails.help"],
      types: ["types.help", ...choiceKeys("types", TYPE_OPTIONS)],
      affected: choiceKeys("affected", AFFECTED_OPTIONS),
      affectedNames: NAMES_TEXT,
      affectedRoles: ["roles.help", ...choiceKeys("role", ROLE_OPTIONS)],
      othersNames: NAMES_TEXT,
      othersRoles: ["roles.help", ...choiceKeys("role", OTHERS_ROLE_OPTIONS)],
      witnesses: NAMES_TEXT,
      private: ["private.help"],
      leadUp: [],
      askedToStop: ["askedToStop.help", ...choiceKeys("askedToStop", STOP_OPTIONS)],
      actionTaken: ["actionTaken.help"],
      evidence: [],
      resolutionAttempted: choiceKeys("yesNo", YES_NO_OPTIONS),
      resolved: choiceKeys("yesNo", YES_NO_OPTIONS),
      preferences: ["next.intro", ...choiceKeys("preferences", PREFERENCE_OPTIONS)],
      comments: [],
    },
    sections: [
      {
        heading: "Top of the page",
        items: [
          item(
            "intro",
            "Introduction",
            "Use this form to tell the Organizing Team about anything at Limicon, online or in person, that may go against our Code of Conduct, or where someone was hurt, felt unsafe or had property damaged. You can report something that happened to you or to someone else.",
            true,
          ),
          item("emergency", "Emergency notice", "If anyone is in immediate danger, contact your local emergency services first. This form isn't watched around the clock.", true),
          item("factual", "Paragraph", "Describe what happened as factually as you can, rather than labeling anyone. It's fine not to know every detail.", true),
        ],
      },
      {
        heading: "Following up",
        slot: "followUp",
        untitled: true,
        items: [
          item("contactBy", "Question", INCIDENT_QUESTIONS.contactBy),
          ...choices("contactBy", CONTACT_OPTIONS),
          item("phone", "Question", INCIDENT_QUESTIONS.phone),
        ],
      },
      {
        heading: "When and where",
        slot: "whenWhere",
        untitled: true,
        items: [
          item("occurredOn", "Question", INCIDENT_QUESTIONS.occurredOn),
          item("occurredOn.help", "Hint", "If it happened more than once, give the most recent date."),
          item("occurredTime", "Question", INCIDENT_QUESTIONS.occurredTime),
          item("place", "Question", INCIDENT_QUESTIONS.place),
          ...choices("place", PLACE_OPTIONS),
          item("placeDetails", "Question", INCIDENT_QUESTIONS.placeDetails),
          item("placeDetails.help", "Hint", "Such as a session's title, or a link to a post."),
        ],
      },
      {
        heading: "What kind of incident",
        slot: "kind",
        untitled: true,
        items: [
          item("types", "Question", INCIDENT_QUESTIONS.types),
          item("types.help", "Hint", "Check all that apply. Many of these come from our Code of Conduct. It doesn't have to match one exactly.", true),
          ...choices("types", TYPE_OPTIONS),
        ],
      },
      {
        heading: "People involved",
        slot: "people",
        untitled: true,
        items: [
          item("people.intro", "Paragraph", "If you don't know someone's name, describe them in a way that helps us know who you mean.", true),
          item(
            "people.tags",
            "Paragraph",
            "To tag a member, type @ and start their name, then choose them from the list. Tags show the admins exactly who you mean. Nobody is told they were tagged.",
            true,
          ),
          item("affected", "Question", INCIDENT_QUESTIONS.affected),
          ...choices("affected", AFFECTED_OPTIONS),
          item("affectedNames", "Question", INCIDENT_QUESTIONS.affectedNames),
          item("affectedRoles", "Question", INCIDENT_QUESTIONS.affectedRoles),
          item("roles.help", "Hint under both role questions", "Check all that apply. Choose what they were doing when it happened, even if they have other roles at other times.", true),
          ...choices("role", OTHERS_ROLE_OPTIONS),
          item("othersNames", "Question", INCIDENT_QUESTIONS.othersNames),
          item("othersRoles", "Question", INCIDENT_QUESTIONS.othersRoles),
          item("witnesses", "Question", INCIDENT_QUESTIONS.witnesses),
          item("private", "Question", INCIDENT_QUESTIONS.private),
          item(
            "private.help",
            "Hint",
            "Every admin can read your report unless you tick this. If you do, the admins you tagged above won't see it or be told about it, and the other admins will. Tag everyone it should be hidden from.",
            true,
          ),
        ],
      },
      {
        heading: "What happened",
        slot: "happened",
        untitled: true,
        items: [
          item("description", "Question", INCIDENT_QUESTIONS.description),
          item("description.help", "Hint", "Share what you saw and heard, and the words people used if you remember them.", true),
          item("leadUp", "Question", INCIDENT_QUESTIONS.leadUp),
          item("askedToStop", "Question", INCIDENT_QUESTIONS.askedToStop),
          item(
            "askedToStop.help",
            "Hint",
            "Our Code of Conduct expects anyone asked to stop harassing behavior to stop right away. You don't need to have asked in order to report it.",
            true,
          ),
          ...choices("askedToStop", STOP_OPTIONS),
          item("actionTaken", "Question", INCIDENT_QUESTIONS.actionTaken),
          item("actionTaken.help", "Hint", "For example, a host stepped in or someone left."),
          item("evidence", "Question", INCIDENT_QUESTIONS.evidence, true),
        ],
      },
      {
        heading: "What happens next",
        slot: "next",
        untitled: true,
        items: [
          item("resolutionAttempted", "Question", INCIDENT_QUESTIONS.resolutionAttempted),
          item("resolved", "Question", INCIDENT_QUESTIONS.resolved),
          ...choices("yesNo", YES_NO_OPTIONS),
          item(
            "next.intro",
            "Paragraph",
            "The Organizing Team decides what to do under the Code of Conduct. We'll consider what you'd like, but may not be able to follow every request. Even if we don't name you, people may be able to guess who made the report.",
            true,
          ),
          item("preferences", "Question", INCIDENT_QUESTIONS.preferences),
          ...choices("preferences", PREFERENCE_OPTIONS),
          item("comments", "Question", INCIDENT_QUESTIONS.comments),
        ],
      },
    ],
  },
  stitchfest: {
    id: "stitchfest",
    title: "Stitchfest Application",
    summary: "Members fill it in to present their work at Stitchfest. Each application waits for an admin to approve it, then shows on the Stitchfest page.",
    memberPath: STITCHFEST_APPLY_PATH,
    whenShown:
      "Members open it from the Submit my application button on the Stitchfest page. Hide it to stop taking applications: the button goes, and the page and its approved applications stay.",
    sections: [
      {
        heading: "Top of the page",
        items: [item("intro", "Introduction", "Tell us about the work you'd like to present. Once the Organizing Team approves your application, it shows on the Stitchfest page.", true)],
      },
      {
        heading: "Your stitch",
        slot: "stitch",
        items: [
          item("title", "Question", "Stitch Title"),
          item("title.help", "Hint", "Short and memorable. People will use it to cast their vote."),
          optional(item("photo", "Question", "Photo")),
          item("photo.help", "Hint", "Without one, the Stitchfest page shows your profile picture."),
          item("description", "Question", "Stitch Description"),
          item(
            "description.help",
            "Hint",
            "Please describe in three sentences or less your work and/or the project, cause or effort you will be presenting.",
            true,
          ),
          item("lookingFor", "Question", "Looking for…"),
          item("lookingFor.help", "Hint", "Check all that apply."),
          ...choices("lookingFor", LOOKING_FOR_OPTIONS),
          optional(item("link", "Question", "Project link")),
        ],
      },
    ],
  },
  contact: {
    id: "contact",
    title: "Contact the Organizing Team",
    summary: "Anyone can write to the team with it, from the foot of the public website, and members from their menu. Letters go to the team inbox.",
    memberPath: "/contact",
    sections: [
      {
        heading: "The letter",
        slot: "letter",
        items: [
          item("eyebrow", "Line above the title", "A letter to the Organizing Team"),
          item("title", "Title, also on the button at the foot of the public website", "Contact the Organizing Team"),
          item("name", "Question", "From"),
          item("name.hint", "Hint", "your name"),
          item("email", "Question", "Write back to"),
          item("email.hint", "Hint", "your email address"),
          item("subject", "Question", "About"),
          item("subject.hint", "Hint", "choose a subject"),
          item("message", "Question", "Dear Organizing Team,"),
        ],
      },
      {
        heading: "Once it's sent",
        items: [item("sent", "Thank you", "Thanks, your letter is on its way. We'll write back to the email address you gave.", true)],
      },
    ],
  },
  "co-creation": {
    id: "co-creation",
    title: "Co-Creation Requests",
    summary: "Members who can't make a co-creation meeting send what they'd like brought up, from Help Shape Limicon on their dashboard.",
    memberPath: "/members/co-creation",
    sections: [
      {
        heading: "The form",
        slot: "form",
        items: [
          item("title", "Title", "Co-Creation Meeting Input"),
          item("body", "Question", "Your suggestions"),
          item("body.help", "Hint", "The Organizing Team will see your name with what you write.", true),
        ],
      },
      {
        heading: "Once it's sent",
        items: [item("sent", "Thank you", "Thank you. We’ll read your suggestions at the meeting.", true)],
      },
    ],
  },
};

/** A form's wording by key: what admins saved, or else the wording that ships with the app. */
export type Wording = Record<string, string>;

export function formItems(id: FormId): WordingItem[] {
  return FORMS[id].sections.flatMap((section) => section.items);
}

/** Whether admins may delete this built-in question of the form. */
export function isDeletable(id: FormId, key: string) {
  return Object.hasOwn(FORMS[id].deletable ?? {}, key);
}

/**
 * The texts members don't see once admins hid or deleted the questions keyed in `hidden`: those
 * questions, and the hints, choices and paragraphs that went with every question they belong to.
 */
export function goneItems(id: FormId, hidden: readonly string[]): Set<string> {
  const gone = new Set(hidden);
  const owners = new Map<string, string[]>();
  for (const [question, parts] of Object.entries(FORMS[id].deletable ?? {})) {
    for (const part of parts) owners.set(part, [...(owners.get(part) ?? []), question]);
  }
  for (const [part, questions] of owners) if (questions.every((question) => gone.has(question))) gone.add(part);
  return gone;
}

/** The form's wording, with `saved` over the original. Saved text for a key the form no longer has is dropped. */
export function wordingFor(id: FormId, saved: Record<string, unknown> | null | undefined): Wording {
  const wording: Wording = {};
  for (const { key, text } of formItems(id)) {
    const value = saved?.[key];
    wording[key] = typeof value === "string" && value.trim() ? value : text;
  }
  return wording;
}

/** Choices with their labels from the wording, under `prefix.choice`. */
export function relabel<T extends { key: string; label: string }>(options: readonly T[], wording: Wording, prefix: string): T[] {
  return options.map((option) => ({ ...option, label: wording[`${prefix}.${option.key}`] ?? option.label }));
}

/** Fills in `{edition}`. */
export function withEdition(text: string, edition: string) {
  return text.replaceAll(EDITION_TOKEN, edition);
}

export const WORDING_MAX = 2000;

/**
 * Reads the Forms editor's post: one field per key. Only text that differs from the original is
 * kept, so a later change to the original reaches every text nobody edited. A blank box is a
 * mistake, not a way to hide a question.
 */
export function checkWordingForm(
  id: FormId,
  form: { get(name: string): unknown },
): { ok: true; changed: Record<string, string> } | { ok: false; input: Wording; errors: Record<string, string> } {
  const input: Wording = {};
  const errors: Record<string, string> = {};
  const changed: Record<string, string> = {};
  for (const { key, text } of formItems(id)) {
    const raw = form.get(key);
    // Browsers send a line break as two characters.
    const value = (typeof raw === "string" ? raw : text).replace(/\r\n/g, "\n").trim();
    input[key] = value;
    if (!value) errors[key] = "Write something here, or choose Use the original.";
    else if ([...value].length > WORDING_MAX) errors[key] = `Keep this to ${WORDING_MAX.toLocaleString("en-US")} characters.`;
    else if (value !== text) changed[key] = value;
  }
  return Object.keys(errors).length > 0 ? { ok: false, input, errors } : { ok: true, changed };
}
