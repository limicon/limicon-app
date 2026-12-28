/**
 * The words on the registration steps, from the email to the welcome tour, that admins edit in the
 * registration preview (docs/feature-tickets.md → The preview and its wording). Each text has a key
 * that never changes and the wording that ships with the app; only what admins changed is stored.
 * The form's own questions are in app/lib/registration-form.ts, and tickets' names and prices in
 * `ticket_tiers`. Shared by server and page code.
 */
import type { Privilege } from "~/lib/admin-roles";
import { WORDING_MAX } from "~/lib/form-wording";
import { PROFILE_QUESTIONS, type ProfileQuestion } from "~/lib/profile-form";
import { PAYMENT_ACCOUNT_NAME } from "~/lib/tickets";
import { TOUR_STOPS } from "~/lib/tour-stops";

/** The preview's steps, each with the versions of its page that different people see. The first is the usual one. */
export const PREVIEW_STEPS = [
  { id: "email", label: "Email", versions: [["new", "Entering their email"], ["sent", "After asking for the link"], ["closed", "Registration closed"]] },
  {
    id: "contact",
    label: "Details and ticket",
    versions: [["new", "First Limicon"], ["returning", "Returning attendee"], ["comp", "Free ticket"], ["comp-returning", "Free ticket, returning attendee"], ["mistakes", "Something left out"], ["unpriced", "No tickets set up"]],
  },
  { id: "questions", label: "Questions", versions: [["new", "Buying a ticket"], ["comp", "Free ticket"], ["mistakes", "Something left out"]] },
  {
    id: "payment",
    label: "Payment",
    versions: [
      ["ready", "Ready to pay"], ["coupon", "Coupon for half off"], ["free", "Nothing to pay"], ["cancelled", "Left checkout without paying"],
      ["processing", "Payment still processing"], ["not-selling", "Ticket sales not open"], ["unpriced", "No tickets set up"],
    ],
  },
  { id: "thanks", label: "Thank you", versions: [["paid", "Just paid"], ["free", "Nothing to pay"], ["already", "Already has a ticket"], ["again", "Paid twice by mistake"]] },
  { id: "profile", label: "Profile", versions: [["new", "First Limicon"], ["returning", "Returning attendee"]] },
  { id: "tour", label: "Welcome and tour", versions: [["all", "Every card"]] },
] as const satisfies readonly { id: string; label: string; versions: readonly (readonly [string, string])[] }[];
export type PreviewStep = (typeof PREVIEW_STEPS)[number]["id"];

/** Editing the wording takes either: it's part of the website and of the event's registration. */
export const mayEditRegistration = (privileges: ReadonlySet<Privilege>) => privileges.has("website") || privileges.has("settings");

/** The names the editor posts the profile questions' Required boxes under, as "yes" or "no". */
export const requiredName = (key: ProfileQuestion) => `required.${key}`;

/** The profile questions admins ticked as required, from what's saved. None are until they do. */
export function requiredQuestions(saved: unknown): ProfileQuestion[] {
  const choices = (saved ?? {}) as Record<string, unknown>;
  return PROFILE_QUESTIONS.map((q) => q.key).filter((key) => Object.hasOwn(choices, key) && choices[key] === true);
}

/** The Required boxes that changed, by question. */
export function checkRequired(form: { get(name: string): unknown }): Partial<Record<ProfileQuestion, boolean>> {
  return Object.fromEntries(
    PROFILE_QUESTIONS.flatMap(({ key }) => {
      const value = form.get(requiredName(key));
      return value === "yes" || value === "no" ? [[key, value === "yes"]] : [];
    }),
  );
}

/** Where the page that opened Edit is, for the way back to it. */
export const EDITOR_BACK = {
  website: { to: "/admin/website", label: "Website" },
  tickets: { to: "/tickets", label: "Registration" },
  profile: { to: "/members/profile", label: "Registration" },
} as const;

/** The address of the registration pages in the console, at a step and version, with the wording open to edit. */
export function registrationEditor(from: keyof typeof EDITOR_BACK, step?: PreviewStep, version?: string) {
  const query = new URLSearchParams({ from, edit: "1", ...(step && { step }), ...(version && { version }) });
  return `/admin/limicon/registration?${query}`;
}

export type RegistrationText = {
  key: string;
  /** What the text is, for the editor. */
  label: string;
  /** The wording that ships with the app. */
  text: string;
  /** Edited in a box of several lines. */
  long?: true;
  /** May be left blank, which takes it off the page. */
  optional?: true;
  /** The versions of the step's page that show it. Without any, they all do. */
  on?: string[];
  /** Under the box, when there's more to know. */
  note?: string;
};

const EDITION = "{edition}";
const EMAIL = "{email}";
const EXPERIENCE = "{experience}";

/** What each `{word}` becomes, for the editor. */
export const TOKENS: Record<string, string> = {
  [EDITION]: "the event, such as Limicon 2027",
  [EMAIL]: "the address they typed",
  [EXPERIENCE]: "the look they chose, such as Dreamy",
};

/** Every text, by the preview step whose Edit wording lists it. Texts on several steps are listed under the first. */
export const REGISTRATION_TEXTS: Record<PreviewStep, RegistrationText[]> = {
  email: [
    { key: "title", label: "Title, on every step up to payment", text: `Register for ${EDITION}`, on: ["new", "closed"] },
    {
      key: "email.intro",
      label: "Introduction",
      long: true,
      on: ["new"],
      text: "Enter your email, and we'll send you a link to confirm it's yours. If you've been to Limicon before, use the same email as last time. If you've already started registering, this takes you back to where you left off.",
    },
    { key: "email.button", label: "Button", text: "Email me a link", on: ["new"] },
    { key: "sent.title", label: "Title once the link is sent", text: "Check Your Email", on: ["sent"] },
    { key: "sent.text", label: "Message once the link is sent", long: true, on: ["sent"], text: `We sent a link to ${EMAIL}. Open it to confirm your email and carry on registering.` },
    { key: "closed.text", label: "The registration page while registration is closed", long: true, on: ["closed"], text: "Registration isn't open yet. Once it is, this is where you'll register and choose a ticket." },
    { key: "closed.title", label: "Pop-up on the website while registration is closed: title", on: ["closed"], text: "Registration hasn't opened yet" },
    { key: "closed.list", label: "Pop-up on the website: above the mailing list box", long: true, on: ["closed"], text: "Sign up for our mailing list to be notified when it does." },
  ],
  contact: [
    { key: "contact.intro", label: "Introduction", long: true, optional: true, on: ["new", "unpriced"], text: "Tell us how to reach you, and choose your ticket. You'll pay in a later step." },
    { key: "returning.hello", label: "Greeting, in bold, for returning attendees", optional: true, on: ["returning", "comp-returning"], text: "Welcome back!" },
    {
      key: "contact.returning",
      label: "Introduction for returning attendees",
      long: true,
      on: ["returning"],
      text: "We've filled in your details from last time. Is anything out of date? Update it here. If not, just choose your ticket and continue.",
    },
    {
      key: "contact.comp",
      label: "Introduction for people with a free ticket",
      long: true,
      optional: true,
      on: ["comp"],
      text: "You have a free ticket, so there's nothing to pay. Before you go into the Members area, tell us how to reach you. Next, you'll answer a few questions and accept the agreements.",
    },
    {
      key: "contact.compReturning",
      label: "Introduction for returning attendees with a free ticket",
      long: true,
      on: ["comp-returning"],
      text: "We've filled in your details from last time. Is anything out of date? Update it here. If not, just continue. Your ticket is free, so there's nothing to pay.",
    },
    { key: "mistakes", label: "When something's missing, here and on Questions", long: true, on: ["mistakes"], text: "Some answers need fixing. They're marked below." },
    { key: "about.heading", label: "First section's heading", text: "About you" },
    { key: "about.firstName", label: "First name", text: "First name" },
    { key: "about.lastName", label: "Last name", text: "Last name" },
    { key: "about.email", label: "Under their email", long: true, optional: true, text: "The email on your account. Limicon writes to you here." },
    { key: "tickets.heading", label: "Tickets heading", text: "Choose your ticket", on: ["new", "returning", "mistakes", "unpriced"] },
    {
      key: "tickets.points",
      label: "Above the tickets",
      long: true,
      optional: true,
      on: ["new", "returning", "mistakes", "unpriced"],
      note: "Each line is a bullet point.",
      text: [
        "Every ticket gives the same access. Pick what you can afford.",
        "Limicon aims to be financially accessible. If you can't pay, email team@limicon.org for a discount code. You can enter it before you pay.",
        "If you'd like to give more than the highest tier, get in touch.",
        "Your card statement will show \"Transdisciplinary Lead East York\".",
      ].join("\n"),
    },
    { key: "tickets.missing", label: "When no ticket is chosen", text: "Choose a ticket.", on: ["mistakes"] },
    { key: "tickets.none", label: "Before any tickets are set up", long: true, on: ["unpriced"], text: "Tickets aren't priced yet. You can carry on, and choose one once they are." },
    { key: "continue", label: "Button, here and on Questions and Profile", text: "Save and continue" },
  ],
  questions: [
    { key: "questions.intro", label: "Introduction", long: true, optional: true, on: ["new"], text: "Tell us what you hope for from Limicon, and read and accept the agreements. Payment comes next." },
    { key: "questions.comp", label: "Introduction for people with a free ticket", long: true, optional: true, on: ["comp"], text: "Tell us what you hope for from Limicon, and read and accept the agreements. Your profile comes next." },
  ],
  payment: [
    { key: "payment.heading", label: "Heading", text: "Payment" },
    { key: "payment.change", label: "Link back to the tickets", text: "Change your ticket", on: ["ready", "coupon", "free", "cancelled", "processing", "not-selling"] },
    { key: "payment.coupon", label: "Coupon box", text: "Coupon code", on: ["ready", "coupon", "free", "cancelled"] },
    { key: "payment.apply", label: "Coupon button", text: "Apply", on: ["ready", "coupon", "free", "cancelled"] },
    { key: "payment.button", label: "Button to Stripe", text: "Continue to payment", on: ["ready", "coupon", "cancelled"] },
    {
      key: "payment.stripe",
      label: "Under the button",
      long: true,
      optional: true,
      on: ["ready", "coupon", "cancelled"],
      text: `You'll pay on Stripe's secure page, then come back here. Limicon takes payments through ${PAYMENT_ACCOUNT_NAME}'s Stripe account, so you'll see that name on Stripe's page and your receipt.`,
    },
    { key: "payment.free", label: "Button when there's nothing to pay", text: "Complete registration", on: ["free"] },
    { key: "payment.cancelled", label: "After leaving checkout", long: true, on: ["cancelled"], text: "You left checkout before paying, so nothing was charged. You can try again when you're ready." },
    {
      key: "payment.processing",
      label: "While a payment is processing",
      long: true,
      on: ["processing"],
      text: "Your payment is still processing, so there's no need to pay again. You'll be registered as soon as it clears. If you don't hear from us, email team@limicon.org.",
    },
    { key: "payment.notSelling", label: "Before ticket sales open", long: true, on: ["not-selling"], text: "Your answers are saved. Ticket sales aren't open yet. Once they are, come back here to pay." },
    { key: "payment.unpriced", label: "Before any tickets are set up", long: true, on: ["unpriced"], text: "Your answers are saved. Tickets aren't priced yet. Once they are, come back here to choose one and pay." },
  ],
  thanks: [
    { key: "thanks.title", label: "Title", text: "Thank You!", on: ["paid", "free"] },
    { key: "thanks.paid", label: "After paying", long: true, on: ["paid"], text: `You're registered for ${EDITION}. Your ticket is paid, and Stripe will email your receipt from ${PAYMENT_ACCOUNT_NAME}.` },
    { key: "thanks.free", label: "When there was nothing to pay", long: true, on: ["free"], text: `You're registered for ${EDITION}. There was nothing to pay.` },
    { key: "thanks.next", label: "What's next", long: true, optional: true, on: ["paid", "free"], note: "The page goes on to the profile by itself after 5 seconds.", text: "Next, set up your profile. We'll take you there in a few seconds." },
    { key: "thanks.button", label: "Button", text: "Continue now", on: ["paid", "free"] },
    { key: "registered.title", label: "Title for someone who already has a ticket", text: "You're Registered", on: ["already", "again"] },
    { key: "registered.lead", label: "First line, in bold", text: `You already have a ticket for ${EDITION}.`, on: ["already", "again"] },
    { key: "registered.text", label: "Message", long: true, on: ["already"], text: "There's nothing more to buy. Everything is in the Members area." },
    { key: "registered.again", label: "Message if they paid a second time", long: true, on: ["again"], text: "You were just charged for a second one, which you don't need. Email team@limicon.org and we'll refund it." },
    { key: "registered.button", label: "Button", text: "Go to the Members area", on: ["already", "again"] },
  ],
  profile: [
    { key: "profile.title", label: "Title", text: "Set up your profile", on: ["new"] },
    {
      key: "profile.intro",
      label: "Introduction",
      long: true,
      optional: true,
      on: ["new"],
      text: "This is the last step of registering. Introduce yourself to other members, starting with your bio. You only need your first name to continue, and you can add to your profile at any time.",
    },
    { key: "profile.returningTitle", label: "Title for returning attendees", text: "Welcome back! Is your profile up to date?", on: ["returning"] },
    {
      key: "profile.returning",
      label: "Introduction for returning attendees",
      long: true,
      optional: true,
      on: ["returning"],
      text: "Here's what we have for you. Would you like to update anything? Make your changes and save them, or skip this step.",
    },
    { key: "profile.skip", label: "Button to skip", text: "Skip", on: ["returning"] },
  ],
  tour: [
    { key: "welcome.title", label: "Welcome, after the profile", text: "Welcome to Limicon" },
    { key: "welcome.question", label: "Above the Simple, Dreamy and Immersive slider", text: "How would you like to experience the site?" },
    { key: "tour.ask.title", label: "Offering the tour: title", text: `${EXPERIENCE} it is!` },
    { key: "tour.ask.text", label: "Offering the tour", long: true, text: "Would you like a quick tour? It takes about a minute, and you can take it again any time from your profile menu." },
    { key: "tour.ask.yes", label: "Button to take it", text: "Take the tour" },
    { key: "tour.ask.no", label: "Button to pass", text: "No thanks, show me who's here" },
    ...TOUR_STOPS.flatMap((stop, i): RegistrationText[] => [
      { key: `tour.${stop.id}.title`, label: `Card ${i + 1}: title`, text: stop.title },
      { key: `tour.${stop.id}.text`, label: `Card ${i + 1}`, long: true, text: stop.text },
    ]),
    { key: "tour.finish", label: "Last card's button", text: "See who's here" },
  ],
};

/** Texts listed under an earlier step that also show on this one, with the versions of it they show on. */
const SHARED: Partial<Record<PreviewStep, [key: string, on?: string[]][]>> = {
  contact: [["title"]],
  questions: [["title"], ["mistakes", ["mistakes"]], ["continue"]],
  payment: [["title"]],
  profile: [["continue"]],
};

/** Everything the preview's Edit wording offers on a step. */
export function textsOn(step: PreviewStep): RegistrationText[] {
  const shared = (SHARED[step] ?? []).map(([key, on]) => ({ ...BY_KEY.get(key)!, on }));
  return [...shared, ...REGISTRATION_TEXTS[step]];
}

const ALL = Object.values(REGISTRATION_TEXTS).flat();
const BY_KEY = new Map(ALL.map((item) => [item.key, item]));

/** The wording by key: what admins saved, or else what ships with the app. */
export type RegistrationWording = Record<string, string>;

/** The wording with `saved` over the original. A saved blank counts only where the text may be left out. */
export function registrationWording(saved: Record<string, unknown> | null | undefined): RegistrationWording {
  return Object.fromEntries(
    ALL.map(({ key, text, optional }) => {
      const value = saved?.[key];
      return [key, typeof value === "string" && (optional || value.trim()) ? value : text];
    }),
  );
}

export const ORIGINAL_WORDING: RegistrationWording = registrationWording(null);

/** Only the steps a page shows, to keep what it loads small. */
export function wordingOf(wording: RegistrationWording, ...steps: PreviewStep[]): RegistrationWording {
  return Object.fromEntries(steps.flatMap((step) => REGISTRATION_TEXTS[step]).map(({ key }) => [key, wording[key]!]));
}

/** Fills in `{edition}` and the like. */
export function fillIn(text: string, values: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (token, name: string) => (Object.hasOwn(values, name) ? values[name]! : token));
}

/** The `{words}` the original has, which the editor explains. */
export const tokensIn = (item: RegistrationText) => Object.keys(TOKENS).filter((token) => item.text.includes(token));

/**
 * Reads the preview's post, which has only the texts that were edited. `texts` are those to store,
 * and `originals` those put back as they shipped, so a later change to the original reaches them.
 */
export function checkRegistrationWording(
  form: Iterable<[string, unknown]>,
): { ok: true; texts: Record<string, string>; originals: string[] } | { ok: false; errors: Record<string, string> } {
  const texts: Record<string, string> = {};
  const originals: string[] = [];
  const errors: Record<string, string> = {};
  for (const [key, raw] of form) {
    const item = BY_KEY.get(key);
    if (!item || typeof raw !== "string") continue;
    // Browsers send a line break as two characters.
    const value = raw.replace(/\r\n/g, "\n").trim();
    const unknown = value.match(/\{\w+\}/g)?.find((token) => !item.text.includes(token));
    if (!value && !item.optional) errors[key] = "Write something here, or choose Use the original.";
    else if ([...value].length > WORDING_MAX) errors[key] = `Keep this to ${WORDING_MAX.toLocaleString("en-US")} characters.`;
    else if (unknown) errors[key] = `${unknown} can't be filled in here. Take it out, or write the words themselves.`;
    else if (value === item.text) originals.push(key);
    else texts[key] = value;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, texts, originals };
}
