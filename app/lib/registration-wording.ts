/**
 * The words on the registration steps, from the contact details to the welcome tour, that admins edit in the
 * registration preview (docs/feature-tickets.md → The preview and its wording). Each text has a key
 * that never changes and the wording that ships with the app; only what admins changed is stored.
 * The form's own questions are in app/lib/registration-form.ts, and tickets' names and prices in
 * `ticket_tiers`. Shared by server and page code.
 */
import type { Privilege } from "~/lib/admin-roles";
import { WORDING_MAX } from "~/lib/form-wording";
import { PAYMENT_ACCOUNT_NAME } from "~/lib/tickets";
import { TOUR_STOPS } from "~/lib/tour-stops";

/** The preview's steps, each with the versions of its page that different people see. The first is the usual one. */
export const PREVIEW_STEPS = [
  { id: "start", label: "New or returning", versions: [["new", "Asking whether they're new"], ["returning", "Signing in"], ["sent", "After asking for the email"], ["closed", "Registration closed"]] },
  {
    id: "contact",
    label: "Contact info",
    versions: [["new", "First Limicon"], ["returning", "Returning attendee"], ["comp", "Free ticket"], ["mistakes", "Something left out"]],
  },
  { id: "questions", label: "Questions", versions: [["new", "Everyone"], ["mistakes", "Something left out"]] },
  { id: "tickets", label: "Tickets", versions: [["new", "Buying a ticket"], ["comp", "Free ticket"], ["mistakes", "Something left out"], ["unpriced", "No tickets set up"]] },
  {
    id: "payment",
    label: "Payment",
    versions: [
      ["ready", "Ready to pay"], ["coupon", "Coupon for half off"], ["free", "Nothing to pay"], ["cancelled", "Left checkout without paying"],
      ["processing", "Payment still processing"], ["not-selling", "Ticket sales not open"], ["unpriced", "No tickets set up"],
    ],
  },
  { id: "connect", label: "Connect your email", versions: [["paid", "Just paid"], ["sent", "After asking for the email"], ["free", "Nothing to pay"], ["signed-in", "Already signed in"]] },
  { id: "thanks", label: "Thank you, with an account", versions: [["paid", "Just paid"], ["free", "Nothing to pay"], ["already", "Already has a ticket"], ["again", "Paid twice by mistake"]] },
  { id: "tour", label: "Welcome and tour", versions: [["all", "Every card"]] },
] as const satisfies readonly { id: string; label: string; versions: readonly (readonly [string, string])[] }[];
export type PreviewStep = (typeof PREVIEW_STEPS)[number]["id"];
/** Where the preview opens: the first step everyone has. */
export const FIRST_PREVIEW_STEP: PreviewStep = "contact";

/** Editing the wording takes either: it's part of the website and of the event's registration. */
export const mayEditRegistration = (privileges: ReadonlySet<Privilege>) => privileges.has("website") || privileges.has("settings");

/** Where the page that opened Edit is, for the way back to it. */
export const EDITOR_BACK = {
  website: { to: "/admin/website", label: "Website" },
  tickets: { to: "/tickets", label: "Registration" },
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
  start: [
    { key: "title", label: "Title, on every step up to payment", text: `Register for ${EDITION}`, on: ["new", "returning", "closed"] },
    { key: "start.question", label: "Question", text: "Are you new to Limicon, or a returning member?", on: ["new"] },
    { key: "start.text", label: "Under the question", long: true, optional: true, on: ["new"], text: "If you've been before, sign in and we'll fill in your details from last time." },
    { key: "start.new", label: "Button for new people", text: "I'm new", on: ["new"] },
    { key: "start.returning", label: "Button for returning members", text: "I'm a returning member", on: ["new"] },
    { key: "start.signIn", label: "Signing in", long: true, on: ["returning"], text: "Enter the email on your Limicon account, and we'll send you a link to sign in. Then you can carry on registering." },
    { key: "start.button", label: "Button to sign in", text: "Email me a sign-in link", on: ["returning"] },
    { key: "start.without", label: "Link to register without signing in", text: "I don't have an account", on: ["returning"] },
    { key: "sent.title", label: "Title once an email is sent", text: "Check Your Email", on: ["sent"] },
    { key: "start.sent", label: "Message once the email is sent", long: true, on: ["sent"], text: `We sent an email to ${EMAIL}. Open the link in it to sign in and carry on registering, or type its 6-digit code here.` },
    { key: "sent.code", label: "Box for the code", text: "6-digit code", on: ["sent"] },
    { key: "sent.verify", label: "Button for the code", text: "Verify", on: ["sent"] },
    { key: "sent.again", label: "Link back to the email box", text: "Use a different email, or send it again", on: ["sent"] },
    { key: "closed.text", label: "The registration page while registration is closed", long: true, on: ["closed"], text: "Registration isn't open yet. Once it is, this is where you'll register and choose a ticket." },
    { key: "closed.title", label: "Pop-up on the website while registration is closed: title", on: ["closed"], text: "Registration hasn't opened yet" },
    { key: "closed.list", label: "Pop-up on the website: above the mailing list box", long: true, on: ["closed"], text: "Sign up for our mailing list to be notified when it does." },
  ],
  contact: [
    { key: "details.intro", label: "Introduction", long: true, optional: true, on: ["new"], text: "Tell us who you are and how to reach you." },
    { key: "details.account", label: "Before the link to sign in", text: "Already have an account?", optional: true, on: ["new"] },
    { key: "details.signIn", label: "Link to sign in", text: "Sign in", on: ["new"] },
    { key: "returning.hello", label: "Greeting, in bold, for returning attendees", optional: true, on: ["returning"], text: "Welcome back!" },
    {
      key: "details.returning",
      label: "Introduction for returning attendees",
      long: true,
      on: ["returning"],
      text: "We've filled in your details from last time. Is anything out of date? Update it here. If not, just continue.",
    },
    {
      key: "details.comp",
      label: "Introduction for people with a free ticket",
      long: true,
      optional: true,
      on: ["comp"],
      text: "You have a free ticket, so there's nothing to pay. Before you go into the Members area, tell us how to reach you. Next, you'll answer two questions and accept the agreements.",
    },
    { key: "mistakes", label: "When something's missing, here and on Questions and Tickets", long: true, on: ["mistakes"], text: "Some answers need fixing. They're marked below." },
    { key: "about.heading", label: "First section's heading", text: "About you" },
    { key: "about.firstName", label: "First name", text: "First name" },
    { key: "about.lastName", label: "Last name", text: "Last name" },
    { key: "about.email", label: "Under their email, for people signed in", long: true, optional: true, on: ["returning", "comp"], text: "The email on your account. Limicon writes to you here." },
    { key: "continue", label: "Button, here and on Questions and Tickets", text: "Save and continue" },
  ],
  questions: [
    { key: "asked.intro", label: "Introduction", long: true, optional: true, on: ["new"], text: "Next, tell us a little about you and Limicon. Then you'll choose your ticket." },
  ],
  tickets: [
    { key: "tickets.intro", label: "Introduction", long: true, optional: true, on: ["new", "unpriced"], text: "Choose your ticket, and read and accept the agreements. Payment comes next." },
    { key: "tickets.comp", label: "Introduction for people with a free ticket", long: true, optional: true, on: ["comp"], text: "Your ticket is free, so there's nothing to choose or pay. Read and accept the agreements, and you're in." },
    { key: "tickets.heading", label: "Heading", text: "Tickets", on: ["new", "mistakes", "unpriced"] },
    {
      key: "tickets.points",
      label: "Above the tickets",
      long: true,
      optional: true,
      on: ["new", "mistakes", "unpriced"],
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
    {
      key: "payment.email",
      label: "Under that, for people without an account",
      long: true,
      optional: true,
      on: ["ready", "coupon", "cancelled"],
      text: "Stripe asks for an email address, for your receipt. After you pay, you'll connect the one for your Limicon account here.",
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
  connect: [
    { key: "connect.title", label: "Title", text: "Connect Your Email Address", on: ["paid", "free", "signed-in"] },
    { key: "connect.paid", label: "First line, after paying", on: ["paid", "signed-in"], text: "Your payment went through. Thank you!" },
    { key: "connect.free", label: "First line, when there was nothing to pay", on: ["free"], text: "There's nothing to pay. Your ticket is yours once you verify your email address." },
    {
      key: "connect.text",
      label: "What to do",
      long: true,
      on: ["paid", "free"],
      text: "Enter your email address and we'll send you a message to verify it. Once it's verified, your Limicon account will be created and you can access the Members area.",
    },
    { key: "connect.button", label: "Button", text: "Send verification email", on: ["paid", "free"] },
    {
      key: "connect.sent",
      label: "Message once the email is sent",
      long: true,
      on: ["sent"],
      text: `We sent an email to ${EMAIL}. Open the link in it to verify your address, or type its 6-digit code here. If you don't see it, check your spam folder.`,
    },
    {
      key: "connect.account",
      label: "For someone already signed in",
      long: true,
      on: ["signed-in"],
      text: `You're signed in as ${EMAIL}. Connect your ticket to this account to open the Members area. To use another address, sign out first.`,
    },
    { key: "connect.accountButton", label: "Button for someone already signed in", text: "Connect my ticket", on: ["signed-in"] },
  ],
  thanks: [
    { key: "thanks.title", label: "Title", text: "Thank You!", on: ["paid", "free"] },
    { key: "thanks.paid", label: "After paying", long: true, on: ["paid"], text: `You're registered for ${EDITION}. Your ticket is paid, and Stripe will email your receipt from ${PAYMENT_ACCOUNT_NAME}.` },
    { key: "thanks.free", label: "When there was nothing to pay", long: true, on: ["free"], text: `You're registered for ${EDITION}. There was nothing to pay.` },
    { key: "thanks.onward", label: "What's next", long: true, optional: true, on: ["paid", "free"], note: "The page goes on to the Members area by itself after 5 seconds.", text: "Next is the Members area. We'll take you there in a few seconds." },
    { key: "thanks.button", label: "Button", text: "Continue now", on: ["paid", "free"] },
    { key: "registered.title", label: "Title for someone who already has a ticket", text: "You're Registered", on: ["already", "again"] },
    { key: "registered.lead", label: "First line, in bold", text: `You already have a ticket for ${EDITION}.`, on: ["already", "again"] },
    { key: "registered.text", label: "Message", long: true, on: ["already"], text: "There's nothing more to buy. Everything is in the Members area." },
    { key: "registered.again", label: "Message if they paid a second time", long: true, on: ["again"], text: "You were just charged for a second one, which you don't need. Email team@limicon.org and we'll refund it." },
    { key: "registered.button", label: "Button", text: "Go to the Members area", on: ["already", "again"] },
  ],
  tour: [
    { key: "welcome.title", label: "Welcome, once they're registered", text: "Welcome to Limicon" },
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
  tickets: [["title"], ["mistakes", ["mistakes"]], ["continue"]],
  payment: [["title"]],
  connect: [["sent.title", ["sent"]], ["sent.code", ["sent"]], ["sent.verify", ["sent"]], ["sent.again", ["sent"]]],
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

/** Only the texts on the steps a page shows, to keep what it loads small. */
export function wordingOf(wording: RegistrationWording, ...steps: PreviewStep[]): RegistrationWording {
  return Object.fromEntries(steps.flatMap(textsOn).map(({ key }) => [key, wording[key]!]));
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
