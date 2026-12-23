/** Plain names for the form fields Insights lists, whose keys are the form's own. */
const SESSION_FIELDS: Record<string, string> = {
  title: "Title", description: "Description", imageKey: "Photo", sessionTypes: "Session types", experience: "What to expect", date: "Date", start: "Start time",
  lengthMinutes: "Length", timeZone: "Time zone", meetingLink: "Meeting link", recorded: "Whether it's recorded", recordingAudience: "Who gets the recording",
  aiPermissions: "What the AI assistant may do", coHosts: "Co-hosts", repeat: "Repeating", repeatUntil: "Last repeat date", extraDates: "Other dates",
  repeatTitles: "Other dates' titles", repeatDescriptions: "Other dates' descriptions",
};
const FEEDBACK_FIELDS: Record<string, string> = {
  participantCount: "How many attended", hadTensions: "Whether tensions arose", tensions: "Which tensions", tensionsDescription: "Describing the tensions",
  wantsSupport: "Whether they'd like support", howItWent: "How it went", organizerFeedback: "Feedback for the organizers", voiceNote: "Voice note",
  takeaway: "One takeaway", feedBack: "What to feed back", attractedRepelled: "Attracted or repelled by", oneWord: "One word",
  files: "Files", recordingLink: "Link to the recording", recordingFiles: "Recording files", recording: "The recording",
};
const NAMES: Record<string, string> = { firstName: "First name", lastName: "Last name", added: "Questions admins added" };

/** A field's name on the form, from the form's own wording where it's given; its key when nothing names it. */
export function fieldLabel(key: string, wording: { key: string; label: string }[] = []): string {
  return wording.find((field) => field.key === key)?.label ?? SESSION_FIELDS[key] ?? FEEDBACK_FIELDS[key] ?? NAMES[key] ?? key;
}
