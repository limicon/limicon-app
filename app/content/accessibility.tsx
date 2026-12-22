import type { ReactNode } from "react";

import { TEAM_EMAIL } from "~/lib/contact";

/**
 * The Accessibility page's text (PUB-5): what this site does, then how to adjust the tools,
 * browsers and devices people join Limicon with. Shown on the public site and in the Members area.
 *
 * "This website" lists only what has been checked in the app. Update it when that changes, and
 * keep it to features: Limicon hasn't publicly committed to an accessibility standard.
 */

const zoomHelp = (article: string) => `https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=${article}`;
const meetHelp = (answer: string) => `https://support.google.com/meet/answer/${answer}`;
const macHelp = (page: string) => `https://support.apple.com/guide/mac-help/${page}/mac`;
const iphoneHelp = (page: string) => `https://support.apple.com/guide/iphone/${page}/ios`;
const windowsHelp = (page: string) => `https://support.microsoft.com/en-us/accessibility/windows/${page}`;
const androidHelp = (answer: string) => `https://support.google.com/accessibility/android/answer/${answer}`;
const miroHelp = (article: string) => `https://help.miro.com/hc/en-us/articles/${article}`;

/** One tip: what it's called, where to read more, and what it does. */
type Tip = { name: string; href?: string; text: ReactNode };

const ZOOM: Tip[] = [
  { name: "Live captions", href: zoomHelp("KB0059762"), text: "Choose Show captions in the meeting controls. If it isn't there, ask the host to turn on automated captions." },
  { name: "Caption and chat size", href: zoomHelp("KB0058202"), text: "On a computer, open Settings, then Accessibility, to change the size of captions and chat. On a phone, they follow your phone's own text size." },
  { name: "Caption color and position", href: zoomHelp("KB0060612"), text: "The same Accessibility settings change the captions' colors, move them, keep them always on and stop GIFs from playing by themselves." },
  { name: "Keyboard shortcuts", href: zoomHelp("KB0067050"), text: "Mute, raise your hand, open the chat and more without a mouse. You can change the shortcuts in Zoom's settings." },
  { name: "Screen readers", href: "https://www.zoom.com/en/accessibility/", text: "Zoom works with screen readers, and its Accessibility settings let you choose which alerts are read aloud." },
  { name: "Pin and rearrange videos", href: "https://www.zoom.com/en/accessibility/", text: "Pin the people you want to see, such as the host or a sign language interpreter, and drag videos into the order that suits you." },
];

const MEET: Tip[] = [
  { name: "Live captions", href: meetHelp("15077804"), text: "Turn on captions at the bottom of the meeting, or press C. Only you see them, so you don't need the host to do anything." },
  { name: "Translated captions", href: meetHelp("10964115"), text: "Read captions in another language. This depends on the account the meeting was made with." },
  { name: "Transcripts", href: meetHelp("12849897"), text: "A written record of what was said. Only some paid Google accounts have it, so ask the host before the session." },
  { name: "Screen readers", href: meetHelp("15738543"), text: "How to use Meet with a screen reader." },
  { name: "Keyboard shortcuts", href: "https://support.google.com/a/users/answer/9896256", text: "Control your microphone, camera, captions and chat from the keyboard." },
  { name: "Push to talk", href: meetHelp("16175468"), text: "Turn it on in Meet's audio settings, then hold the space bar to talk and let go to mute, like a walkie-talkie. It may not work with a screen reader on Windows." },
  { name: "Hide distracting videos", href: meetHelp("7501121"), text: "Point at someone's video, choose More options, then Don't watch. It changes only what you see." },
  { name: "Pair with an interpreter", href: meetHelp("14074665"), text: "Pair tiles keeps you and your sign language interpreter on screen together." },
];

const MIRO: Tip[] = [
  { name: "Zoom in and out", href: miroHelp("11997028019858-Keyboard-navigation-while-working-on-boards"), text: "Press Ctrl (Command on a Mac) with + or −. The arrow keys move you around the board." },
  { name: "Screen readers", href: miroHelp("4403828752274-How-to-access-Miro-boards-with-assistive-technologies"), text: "How to explore a board with NVDA, JAWS or VoiceOver. A computer's browser works best." },
  { name: "Motion and board color", href: miroHelp("19506114302354-Overview-of-Miro-Accessibility"), text: "Limit animations, change a board's background color and turn off single-key shortcuts." },
];

const BROWSER: Tip[] = [
  { name: "Make pages bigger", href: "https://support.google.com/chrome/answer/96810", text: "In any browser, press Ctrl (Command on a Mac) with + to zoom in, − to zoom out and 0 to go back." },
  { name: "Chrome's reading mode", href: "https://support.google.com/chrome/answer/14218344", text: "Shows just a page's words, in a size, font and color you choose. Safari, Firefox and Edge have their own version, called Reader or Immersive Reader." },
  { name: "Chrome's Live Caption", href: "https://support.google.com/chrome/answer/10538231", text: "Captions speech in any video or audio playing in Chrome on a computer, including session recordings." },
];

const MAC: Tip[] = [
  { name: "VoiceOver", href: "https://support.apple.com/guide/voiceover/welcome/mac", text: "The built-in screen reader. Press Command and F5 to turn it on or off." },
  { name: "Bigger text and icons", href: macHelp("mchld786f2cd"), text: "In apps, menus and the desktop." },
  { name: "Zoom", href: macHelp("mchl779716b8"), text: "Magnifies all or part of the screen." },
  { name: "Display colors", href: macHelp("mchl11ddd4b3"), text: "More contrast, inverted colors and color filters." },
  { name: "Live Captions", href: macHelp("mchldd11f4fd"), text: "Captions for calls, videos and people near you, on Macs that support it." },
  { name: "Voice Control", href: macHelp("mh40719"), text: "Use your Mac by speaking." },
  { name: "Dictation", href: macHelp("mh40584"), text: "Speak instead of typing." },
  { name: "Full Keyboard Access", href: macHelp("mchlc06d1059"), text: "Reach everything on screen without a mouse." },
  { name: "Keyboard shortcuts", href: "https://support.apple.com/en-us/102650", text: "Apple's full list." },
  { name: "On-screen keyboard", href: macHelp("mchlc74c1c9f"), text: "Type with a mouse or another pointing device." },
  { name: "Mouse and trackpad", href: macHelp("unac899"), text: "Change the speed, or move the pointer with the keyboard or your head." },
  { name: "Switch Control and more", href: macHelp("mchl654a7cc7"), text: "All of the Mac's features for mobility." },
];

const WINDOWS: Tip[] = [
  { name: "All of Windows' features", href: windowsHelp("discover-windows-accessibility-features"), text: "Microsoft's overview, and a good place to start." },
  { name: "Narrator", href: windowsHelp("narrator/complete-guide-to-narrator"), text: "The built-in screen reader. Press Windows key, Ctrl and Enter to turn it on or off." },
  { name: "NVDA", href: "https://www.nvaccess.org/download/", text: "A free screen reader that many people use instead of Narrator." },
  { name: "Bigger text", href: windowsHelp("make-windows-easier-to-see"), text: "Make only the text larger, or everything on screen." },
  { name: "Magnifier", href: windowsHelp("magnifier/use-magnifier-to-make-things-on-the-screen-easier-to-see"), text: "Press Windows key and + to zoom in." },
  { name: "Contrast themes", href: windowsHelp("change-color-contrast-in-windows"), text: "Stronger, simpler colors." },
  { name: "Color filters", href: windowsHelp("use-color-filters-in-windows"), text: "For color blindness or light sensitivity." },
  { name: "Live captions", href: windowsHelp("use-live-captions-to-better-understand-audio"), text: "Captions for any sound on your PC, in Windows 11. Press Windows key, Ctrl and L." },
  { name: "Voice access", href: windowsHelp("voice-access/use-voice-access-to-control-your-pc-author-text-with-your-voice"), text: "Use your PC by speaking, in Windows 11." },
  { name: "Voice typing", href: windowsHelp("use-voice-typing-to-talk-instead-of-type-on-your-pc"), text: "Speak instead of typing. Press Windows key and H." },
  { name: "Keyboard shortcuts", href: windowsHelp("keyboard-shortcuts-in-windows"), text: "Microsoft's full list." },
  { name: "On-screen keyboard", href: windowsHelp("use-the-on-screen-keyboard-osk-to-type"), text: "Type with a mouse or another pointing device." },
  { name: "Touch gestures", href: "https://support.microsoft.com/en-us/windows/hardware/input-devices/touch-gestures-for-windows", text: "For touchscreens and touchpads." },
];

const IPHONE: Tip[] = [
  { name: "Where to start", href: iphoneHelp("iph3e2e4367"), text: "Apple's overview of what's there and how to turn it on." },
  { name: "Vision", href: iphoneHelp("iph732dc028d"), text: "VoiceOver, Zoom, larger text and display colors." },
  { name: "Hearing", href: iphoneHelp("iphb210be03a"), text: "Live Captions, hearing devices and sound alerts." },
  { name: "Mobility", href: iphoneHelp("iph76d37ce7d"), text: "Voice Control, AssistiveTouch and Switch Control." },
  { name: "Speech", href: iphoneHelp("iph8b6c223ac"), text: "Type to speak, and Personal Voice." },
  { name: "Cognitive", href: iphoneHelp("iph0ede5b8d6"), text: "Simpler screens and fewer distractions." },
];

const ANDROID: Tip[] = [
  { name: "Where to start", href: androidHelp("6006564"), text: "Google's overview of what's there." },
  { name: "TalkBack", href: androidHelp("6283677"), text: "The built-in screen reader." },
  { name: "Text and display", href: androidHelp("11183305"), text: "Bigger text, more contrast and color correction." },
  { name: "Live Caption", href: androidHelp("9350862"), text: "Captions for videos, calls and audio messages, on phones that have it." },
  { name: "Voice Access", href: androidHelp("6151848"), text: "Use your phone by speaking." },
];

const CONTENTS = [
  { id: "website", label: "This website" },
  { id: "sessions", label: "Before a session" },
  { id: "zoom", label: "Zoom" },
  { id: "google-meet", label: "Google Meet" },
  { id: "miro", label: "Miro" },
  { id: "browser", label: "Your browser" },
  { id: "computer", label: "Your computer" },
  { id: "phone", label: "Your phone or tablet" },
  { id: "help", label: "Get help" },
];

const link = "underline underline-offset-2";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10 grid gap-3">
      {/* Focusable, so following a contents link moves the keyboard and screen reader here too. */}
      <h2 id={id} tabIndex={-1} className="scroll-mt-20 text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Tips({ tips }: { tips: Tip[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5">
      {tips.map((tip) => (
        <li key={tip.name}>
          <strong>{tip.href ? <a href={tip.href} className={link}>{tip.name}</a> : tip.name}:</strong> {tip.text}
        </li>
      ))}
    </ul>
  );
}

function Device({ title, path, tips }: { title: string; path: ReactNode; tips: Tip[] }) {
  return (
    <div className="grid content-start gap-2">
      <h3 className="text-xl font-semibold">{title}</h3>
      <p>{path}</p>
      <Tips tips={tips} />
    </div>
  );
}

/** `onContact` opens the Contact the Organizing Team letter where the page has it; without it, the link opens it on the home page. */
export function AccessibilityGuide({ onContact }: { onContact?: () => void }) {
  const contact = (words: string) => (
    <a
      href="/#contact"
      className={link}
      onClick={onContact && ((event) => {
        event.preventDefault();
        onContact();
      })}
    >
      {words}
    </a>
  );
  return (
    <div className="leading-relaxed">
      <p>
        We want everyone to be able to take part in Limicon. This page covers what our website does to help, and how to
        set up the tools you'll use to join. If something here doesn't meet your needs, {contact("contact the Organizing Team")}{" "}
        and we'll work it out with you.
      </p>

      <nav aria-labelledby="on-this-page" className="mt-6">
        <h2 id="on-this-page" className="text-xl font-semibold">On This Page</h2>
        <ul className="mt-2 flex list-none flex-wrap justify-start gap-x-6 gap-y-2 pl-0">
          {CONTENTS.map((item) => (
            <li key={item.id}><a href={`#${item.id}`} className={`${link} inline-block py-1`}>{item.label}</a></li>
          ))}
        </ul>
      </nav>

      <Section id="website" title="This Website">
        <Tips
          tips={[
            { name: "Screen readers", text: "Most pages have headings and landmarks to jump between, and buttons, form fields and menus have names. Messages such as a sent form or an error are announced." },
            { name: "Keyboard", text: "You can use menus, forms and pop-ups without a mouse. Press Tab when a page opens for a link that skips past the menu. Escape closes menus and pop-ups, and lists you can drag into order also move with the arrow keys." },
            { name: "Less motion", text: "If your device is set to reduce motion, our moving backgrounds and effects stop. Search your device's settings for “reduce motion” (“animation effects” on Windows)." },
            { name: "Zoom and small screens", text: "Pages rearrange to fit phones and enlarged text, and nothing stops you from zooming in." },
            { name: "Light and dark", text: "The Members area follows your device's light or dark setting." },
            { name: "A simpler look", text: "Members choose how the Members area looks. Simple has a plain background, and every look has the same pages. Switch any time with Change my experience, under your picture." },
            { name: "No password to remember", text: "Sign in with a link we email you. There are no puzzles to solve." },
            { name: "Your time zone", text: "Members see session times in their own time zone, and can change it in Settings." },
          ]}
        />
        <p>
          We're still improving. Photos, files and recordings that members share may not have descriptions or captions.
          If any part of the site is hard to use, {contact("tell us")}. It helps to say which page you were on and what device,
          browser or assistive technology you use.
        </p>
      </Section>

      <Section id="sessions" title="Before a Session">
        <ul className="list-disc space-y-2 pl-5">
          <li>Try the features you need ahead of time, and give yourself a few extra minutes to join.</li>
          <li>
            <strong>Tell the host what helps you.</strong> We ask hosts to turn on captions, but they may need a reminder at
            the start.
          </li>
          <li>If you need something arranged, such as materials ahead of time or space for an interpreter, ask the host or us as early as you can.</li>
          <li>You can take breaks, keep your camera off or use the chat instead of speaking. If a session needs something different, the host can tell you.</li>
        </ul>
      </Section>

      <Section id="zoom" title="Zoom"><Tips tips={ZOOM} /></Section>
      <Section id="google-meet" title="Google Meet"><Tips tips={MEET} /></Section>
      <Section id="miro" title="Miro">
        <p>Your computer's and browser's own accessibility settings work in Miro too.</p>
        <Tips tips={MIRO} />
      </Section>
      <Section id="browser" title="Your Browser"><Tips tips={BROWSER} /></Section>

      <Section id="computer" title="Your Computer">
        <p>These aren't full lists. Settings can move or change names between versions, so search your settings if you can't find one.</p>
        <div className="grid gap-8 md:grid-cols-2">
          <Device title="Mac" path={<>Open the Apple menu, then System Settings, then Accessibility.</>} tips={MAC} />
          <Device title="Windows" path={<>Open Start, then Settings, then Accessibility (Ease of Access in Windows 10). Or press Windows key and U.</>} tips={WINDOWS} />
        </div>
        <p>
          <strong>Chromebook:</strong> see Google's guide to{" "}
          <a href="https://support.google.com/accessibility/answer/177893" className={link}>Chromebook accessibility features</a>.
        </p>
      </Section>

      <Section id="phone" title="Your Phone or Tablet">
        <div className="grid gap-8 md:grid-cols-2">
          <Device title="iPhone and iPad" path={<>Open Settings, then Accessibility.</>} tips={IPHONE} />
          <Device title="Android" path={<>Open Settings, then Accessibility. Names vary by phone maker.</>} tips={ANDROID} />
        </div>
      </Section>

      <Section id="help" title="Get Help">
        <p>
          Not sure where to start, which settings to use or how to use them? {contact("Contact the Organizing Team")} or email{" "}
          <a href={`mailto:${TEAM_EMAIL}?subject=Accessibility%20Assistance`} className={link}>{TEAM_EMAIL}</a>.
        </p>
        <p>
          If trouble using technology limits your independence or quality of life, consider an evaluation with an
          occupational therapist (OT) or an assistive technology professional (ATP). They can recommend software and
          features, set up your devices and teach you to use them.
        </p>
      </Section>
    </div>
  );
}
