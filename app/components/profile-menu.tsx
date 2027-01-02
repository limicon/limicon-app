import { useId } from "react";
import { Form, Link } from "react-router";

import { openContact } from "~/components/contact-letter";
import { Avatar } from "~/components/profile-ui";
import { openShare } from "~/components/share-limicon";
import { usePopover } from "~/components/use-popover";
import { STITCHFEST_PATH } from "~/lib/stitchfest";

/**
 * The signed-in member's picture, top right of every Members page. It holds only what the side menu
 * doesn't, so nothing is listed twice: the member's profile, Settings, the phone app, Accessibility,
 * the tour, their experience, the Incident Report when it's shown, and Sign out. `noSideMenu` adds
 * the side menu's items that nothing else on the page leads to, for Immersive's home. Escape, a
 * click elsewhere or following a link closes it.
 */
export function ProfileMenu({ me, tone = "light", onChangeExperience, incident, noSideMenu }: { me: { id: string; name: string; avatarKey: string | null }; tone?: "light" | "dark"; onChangeExperience?: () => void; incident?: boolean; noSideMenu?: boolean }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const menuId = useId();

  const item = "block px-4 py-2 font-medium hover:bg-brand-15383f/10 focus-visible:bg-brand-15383f/10 dark:hover:bg-white/10";
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Your account: ${me.name}`}
        onClick={() => setOpen(!open)}
        className={`block rounded-full ring-offset-2 hover:ring-2 focus-visible:ring-2 ${tone === "dark" ? "ring-2 ring-warm-f3e6d7/70 ring-offset-brand-15383f hover:ring-warm-f3e6d7" : "ring-brand-15383f dark:ring-brand-8cc7d3 dark:ring-offset-brand-0b1417"}`}
      >
        <Avatar name={me.name} avatarKey={me.avatarKey} className="size-10 text-sm" />
      </button>
      {open && (
        <div
          id={menuId}
          className="absolute right-0 z-20 mt-2 w-56 overflow-hidden rounded-lg border border-brand-c9dadc bg-white py-1 text-brand-15383f shadow-lg dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0"
        >
          <p className="truncate border-b border-brand-c9dadc px-4 py-2 text-sm opacity-80 dark:border-brand-24363b">{me.name}</p>
          <ul>
            <li><Link to={`/members/people/${me.id}`} className={item}>View Profile</Link></li>
            <li><Link to="/members/profile" className={item}>Edit Profile</Link></li>
            {noSideMenu && <li><Link to="/members/people" className={item}>Members</Link></li>}
            {noSideMenu && <li><Link to={STITCHFEST_PATH} className={item}>Stitchfest</Link></li>}
            <li><Link to="/members/settings" className={item}>Settings</Link></li>
            <li><Link to="/members/settings#phone-app" className={item}>Get the phone app</Link></li>
            <li><Link to="/members/accessibility" className={item}>Accessibility</Link></li>
            <li><Link to="/members?tour" className={item} onClick={() => setOpen(false)}>Take the tour</Link></li>
            {onChangeExperience && (
              <li>
                <button
                  type="button"
                  className={`${item} w-full text-left`}
                  onClick={() => {
                    setOpen(false);
                    onChangeExperience();
                  }}
                >
                  Change my experience
                </button>
              </li>
            )}
            {noSideMenu && (
              <>
                <li>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className={`${item} w-full text-left`}
                    onClick={() => {
                      setOpen(false);
                      openContact();
                    }}
                  >
                    Contact
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className={`${item} w-full text-left`}
                    onClick={() => {
                      setOpen(false);
                      openShare();
                    }}
                  >
                    Share Limicon
                  </button>
                </li>
              </>
            )}
            {incident && (
              <li className="mt-1 border-t border-brand-c9dadc pt-1 dark:border-brand-24363b">
                <Link to="/members/incident" className={item}>Incident Report</Link>
              </li>
            )}
            <li className="mt-1 border-t border-brand-c9dadc pt-1 dark:border-brand-24363b">
              <Form method="post" action="/sign-out">
                <button type="submit" className={`${item} w-full text-left`}>Sign out</button>
              </Form>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
