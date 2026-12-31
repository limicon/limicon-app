import { data, Link } from "react-router";

import { formatWhen, primaryButton, secondaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { ProfileMusicButton } from "~/components/profile-music";
import { Avatar, Icon, KeywordChip } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { BANNER_CLASS, backgroundStyle } from "~/lib/profile-background";
import { linkUrl, platformById, webAddress } from "~/lib/profile-links";
import { fullTimeRange } from "~/lib/format-time";
import { getProfileView, listProfileRsvps, listRecentActivity, type ProfileRsvp } from "~/lib/profiles.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/profile";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.profile.name ?? "Profile"} · Members · Limicon` }];
}

/** Any member may open a current member's profile. Profiles are never public. */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const profile = await getProfileView(db, params.profileId);
  if (!profile) throw data("Profile not found", { status: 404 });
  const userId = services.viewer!.userId;
  const [activity, rsvps, viewerZone] = await Promise.all([
    listRecentActivity(db, profile.id),
    listProfileRsvps(db, profile.id),
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  return { profile, activity, rsvps, zone: viewerZone.zone, isOwn: profile.id === userId };
}

const sectionHeading = "text-xl font-semibold";

/** Sessions linking to their pages, with times in the viewer's zone. */
function RsvpList({ rsvps, zone }: { rsvps: ProfileRsvp[]; zone: string }) {
  return (
    <ul className="mt-2 grid gap-3">
      {rsvps.map((rsvp) => (
        <li key={rsvp.sessionId}>
          <Link to={`/members/schedule/${rsvp.sessionId}`} className="font-medium underline">{rsvp.title}</Link>
          <p className="text-sm opacity-80">{fullTimeRange(rsvp.startsAt, rsvp.endsAt, zone)}</p>
        </li>
      ))}
    </ul>
  );
}

export default function ProfilePage({ loaderData }: Route.ComponentProps) {
  const { profile, activity, rsvps, zone, isOwn } = loaderData;
  const upcoming = rsvps.filter((rsvp) => !rsvp.past);
  const past = rsvps.filter((rsvp) => rsvp.past);
  const links = profile.links
    .map((link) => ({ ...link, url: linkUrl(link.platform, link.value), platform: platformById(link.platform) }))
    .filter((link) => link.url && link.platform);
  const website = links.find((link) => link.platform!.id === "website");
  // The first website has its own Visit website button, so it doesn't repeat as an icon.
  const iconLinks = links.filter((link) => link !== website);
  const projectKeywords = (keywords: string) => keywords.split(",").map((k) => k.trim()).filter(Boolean);

  return (
    <article>
      {/* The member's banner. The text stays below it, so it reads on any photo or color. */}
      {profile.background && (
        <div aria-hidden="true" className={BANNER_CLASS} style={backgroundStyle(profile.background)} />
      )}
      <header className={`relative flex flex-col gap-5 sm:flex-row sm:items-start ${profile.musicKey ? "sm:pr-16" : ""} ${profile.background ? "mt-4 px-2 sm:px-6" : ""}`}>
        {profile.musicKey && (
          <ProfileMusicButton key={`${profile.id} ${profile.musicKey}`} musicKey={profile.musicKey} className="absolute top-0 right-0" />
        )}
        <Avatar name={profile.name} avatarKey={profile.avatarKey}
          className={profile.background
            ? "-mt-12 size-24 text-3xl ring-4 ring-brand-f4f7f7 sm:-mt-20 sm:size-32 sm:text-4xl dark:ring-brand-0b1417"
            : "size-32 text-4xl"} />
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold">{profile.name}</h1>
          {profile.headline && <p className="mt-1 text-lg">{profile.headline}</p>}
          {(profile.titles.length > 0 || profile.businessName) && (
            <p className="mt-2 flex items-start gap-2 opacity-90">
              <Icon name="business" className="mt-1 size-4 shrink-0 opacity-70" />
              <span>
                {profile.titles.join(" · ")}
                {profile.titles.length > 0 && profile.businessName && <span className="opacity-70"> at </span>}
                {profile.businessName && <span className="font-medium">{profile.businessName}</span>}
              </span>
            </p>
          )}
          {profile.location && (
            <p className="mt-1 flex items-start gap-2 opacity-90">
              <Icon name="location" className="mt-1 size-4 shrink-0 opacity-70" />
              {profile.location}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {isOwn ? (
              <Link to="/members/profile" className={primaryButton}>Edit your profile</Link>
            ) : (
              profile.allowMessages && (
                <Link to={`/members/chats/${profile.id}`} className={`${primaryButton} inline-flex items-center gap-2`}>
                  <Icon name="message" className="size-4" /> Message
                </Link>
              )
            )}
            {profile.email && (
              <a href={`mailto:${profile.email}`} className={`${secondaryButton} inline-flex items-center gap-2`}>
                <Icon name="email" className="size-4" /> Email
              </a>
            )}
            {website && (
              <a href={website.url!} target="_blank" rel="noopener noreferrer nofollow" className={`${secondaryButton} inline-flex items-center gap-2`}>
                <Icon name="website" className="size-4" /> Visit website
              </a>
            )}
          </div>

          {iconLinks.length > 0 && (
            <ul aria-label="Links" className="mt-4 flex flex-wrap gap-1">
              {iconLinks.map((link, i) => (
                <li key={i}>
                  <a
                    href={link.url!}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="group relative grid size-10 place-items-center rounded-full hover:bg-brand-15383f/10 dark:hover:bg-white/10"
                  >
                    <Icon name={link.platform!.icon} className="size-6" />
                    {/* Its name, for anyone who doesn't know the icon: shown on hover or focus, and always read aloud. */}
                    <span className="pointer-events-none absolute top-full left-1/2 z-10 mt-1 -translate-x-1/2 rounded-lg bg-brand-15383f px-2 py-1 text-xs font-semibold whitespace-nowrap text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
                      {link.platform!.id === "website" ? `Website: ${new URL(link.url!).hostname}` : link.platform!.label}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      {profile.bio && (
        <section aria-labelledby="bio-heading" className="mt-10 border-t border-brand-c9dadc pt-6 dark:border-brand-24363b">
          <h2 id="bio-heading" className={sectionHeading}>Bio</h2>
          <div className="mt-3 grid max-w-[68ch] gap-4">
            {profile.bio.split(/\n{2,}/).map((paragraph, i) => <p key={i} className="whitespace-pre-line"><LinkedText text={paragraph} /></p>)}
          </div>
        </section>
      )}

      {(profile.skills.length > 0 || profile.interests.length > 0) && (
        <section aria-labelledby="skills-heading" className="mt-10 border-t border-brand-c9dadc pt-6 dark:border-brand-24363b">
          <h2 id="skills-heading" className={sectionHeading}>Skills and interests</h2>
          <p className="mt-1 text-sm opacity-75">Choose one to see who else shares it.</p>
          {profile.skills.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Skills</h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {profile.skills.map((k) => <li key={k.key}><KeywordChip keyword={k.keyword} /></li>)}
              </ul>
            </>
          )}
          {profile.interests.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Interests</h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {profile.interests.map((k) => <li key={k.key}><KeywordChip keyword={k.keyword} /></li>)}
              </ul>
            </>
          )}
        </section>
      )}

      {profile.projects.length > 0 && (
        <section aria-labelledby="projects-heading" className="mt-10 border-t border-brand-c9dadc pt-6 dark:border-brand-24363b">
          <h2 id="projects-heading" className={sectionHeading}>Projects</h2>
          <ul className="mt-4 grid grid-cols-1 gap-6">
            {profile.projects.map((project, i) => (
              <li key={i}>
                <ul aria-label="Project keywords" className="flex flex-wrap gap-2">
                  {projectKeywords(project.keywords).map((k) => <li key={k}><KeywordChip keyword={k} /></li>)}
                </ul>
                {project.description && <p className="mt-2 max-w-[68ch] break-words whitespace-pre-line"><LinkedText text={project.description} /></p>}
                {project.link && webAddress(project.link) && (
                  <a href={webAddress(project.link)!} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-flex max-w-full items-center gap-1.5 font-medium underline">
                    <Icon name="website" className="size-4 shrink-0" />
                    <span className="truncate">Explore this project: {new URL(webAddress(project.link)!).hostname.replace(/^www\./, "")}</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {profile.showRsvps && (
        <section aria-labelledby="rsvps-heading" className="mt-10 border-t border-brand-c9dadc pt-6 dark:border-brand-24363b">
          <h2 id="rsvps-heading" className={sectionHeading}>RSVPs</h2>
          {rsvps.length === 0 && (
            <p className="mt-2 opacity-80">{isOwn ? "You haven't" : `${profile.name} hasn't`} RSVP'd to any sessions yet.</p>
          )}
          {upcoming.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Upcoming</h3>
              <RsvpList rsvps={upcoming} zone={zone} />
            </>
          )}
          {past.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Past</h3>
              <RsvpList rsvps={past} zone={zone} />
            </>
          )}
        </section>
      )}

      {profile.showActivity && (
      <section aria-labelledby="activity-heading" className="mt-10 border-t border-brand-c9dadc pt-6 dark:border-brand-24363b">
        <h2 id="activity-heading" className={sectionHeading}>Recent activity</h2>
        {activity.length === 0 ? (
          <p className="mt-2 opacity-80">{isOwn ? "You haven't" : `${profile.name} hasn't`} posted or commented in Community Discussions yet.</p>
        ) : (
          <ul className="mt-4 grid gap-4">
            {activity.map((item, i) => (
              <li key={i}>
                <p>
                  {item.place === "community" ? (
                    <>
                      {item.kind === "post" ? "Posted in " : "Commented on a post in "}
                      <Link to={`/members/community?post=${item.postId}`} className="font-medium underline">Community Discussions</Link>
                      {item.kind === "post" && <>: “{item.postTitle.length >= 120 ? `${item.postTitle}…` : item.postTitle}”</>}
                    </>
                  ) : (
                    <>
                      {item.kind === "post" ? "Posted " : "Commented on "}
                      <Link to={`/members/updates#post-${item.postId}`} className="font-medium underline">{item.postTitle}</Link>
                      {" in Announcements"}
                    </>
                  )}
                  <span className="text-sm opacity-70"> · {formatWhen(item.at, { dateStyle: "medium", timeZone: zone })}</span>
                </p>
                {item.excerpt && (
                  <blockquote className="mt-1 line-clamp-3 border-l-2 border-brand-9db5b9 pl-3 opacity-90">{item.excerpt}</blockquote>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}
    </article>
  );
}
