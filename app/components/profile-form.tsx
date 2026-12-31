import { useState } from "react";
import { Form, Link, useNavigation } from "react-router";

import { boxLegend, card, dangerButton, FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ImageUploadField } from "~/components/image-upload-field";
import { KeywordInput } from "~/components/keyword-input";
import { ProfileBackgroundField } from "~/components/profile-background-field";
import { ProfileMusicField } from "~/components/profile-music";
import { Icon } from "~/components/profile-ui";
import { GripDots, useReorder } from "~/components/use-reorder";
import { Words } from "~/components/words";
import { countWords, LIMITS, type ProfileEdit, type ProfileErrors, type ProfileQuestion } from "~/lib/profile-form";
import { MAX_LINKS, PLATFORMS, platformById } from "~/lib/profile-links";
import type { RegistrationWording } from "~/lib/registration-wording";
import { moveItem } from "~/lib/reorder";

let nextRow = 0;
const withKeys = <T,>(items: T[]) => items.map((item) => ({ ...item, key: nextRow++ }));

const label = "font-medium";
const help = "text-sm opacity-80";
const fieldset = `${card} grid gap-5`;
const legend = `${boxLegend} text-xl`;

/** Marks the questions someone registering must answer. */
const REQUIRED = <span className="font-normal opacity-80"> (required)</span>;

/** The bio box, with a word count that turns into a warning past the limit. */
function BioField({ initial, error, mark }: { initial: string; error?: string; mark: React.ReactNode }) {
  const [words, setWords] = useState(() => countWords(initial));
  const over = words > LIMITS.bioWords;
  const limit = LIMITS.bioWords.toLocaleString("en-US");
  return (
    <div>
      <label htmlFor="bio" className={label}>Bio{mark}</label>
      <p id="bio-help" className={help}>
        Tell members about yourself: your story, what brings you to Limicon, what you hope for. Up to {limit} words. Leave a
        blank line between paragraphs.
      </p>
      <textarea id="bio" name="bio" defaultValue={initial} rows={8} maxLength={LIMITS.bio} onChange={(event) => setWords(countWords(event.target.value))}
        aria-invalid={error || over ? true : undefined} aria-describedby={["bio-help", "bio-count", error && "bio-error"].filter(Boolean).join(" ")}
        className={inputClass} />
      <p id="bio-count" className={`mt-1 text-sm ${over ? "font-medium text-[#B3261E] dark:text-[#F2B8B5]" : "opacity-80"}`}>
        {words.toLocaleString("en-US")} of {limit} words{over && ". Shorten your bio to save it."}
      </p>
      <FieldError id="bio-error" message={error} />
    </div>
  );
}

/**
 * The profile editor. `setup` is while it's the last step of registering, with that step's `wording` and
 * the questions admins require there; the console's registration preview shows it too. Someone
 * returning may skip it unless a required question has no answer yet (`canSkip`).
 */
export function ProfileForm({ profile, email, userId, setup, wording, errors = {}, preview = false }: {
  profile: ProfileEdit;
  email: string | null;
  userId: string;
  setup: { returning: boolean; canSkip: boolean; required: ProfileQuestion[] } | null;
  wording: RegistrationWording | null;
  errors?: ProfileErrors;
  /** Shows the fields without letting anyone use them. */
  preview?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  const [titles, setTitles] = useState(() => withKeys((profile.titles.length ? profile.titles : [""]).map((value) => ({ value }))));
  const [links, setLinks] = useState(() => withKeys(profile.links));
  const [projects, setProjects] = useState(() => withKeys(profile.projects));
  const reorder = useReorder<HTMLOListElement>("column", projects.length, (from, to) => setProjects((current) => moveItem(current, from, to)));
  // The returning attendees' introduction offers to skip, so it waits until they can.
  const intro = setup && (setup.returning && !setup.canSkip
    ? "Before you continue, please answer the questions marked (required)."
    : wording?.[setup.returning ? "profile.returning" : "profile.intro"]);
  const mark = (key: ProfileQuestion) => setup?.required.includes(key) && REQUIRED;
  const describe = (id: string, hint?: string) => [hint, errors[id] && `${id}-error`].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-3xl font-semibold">{setup && wording ? wording[setup.returning ? "profile.returningTitle" : "profile.title"] : "Edit your profile"}</h1>
        {intro && <p className="mt-2 max-w-[68ch]"><Words text={intro} /></p>}
        {setup?.canSkip && (
          <Form method="post" className="mt-4">
            <button type="submit" name="intent" value="skip" disabled={busy} className={secondaryButton}>{wording?.["profile.skip"]}</button>
          </Form>
        )}
        <p className="mt-2 max-w-[68ch]">Other Limicon members see your profile. It's never shown to the public.</p>
      </header>
      {Object.keys(errors).length > 0 && <Notice tone="problem">Some fields need a change. They're marked below.</Notice>}

      <Form method="post" className="grid gap-8" noValidate inert={preview}>
        <fieldset className={fieldset}>
          <legend className={legend}>Picture, background and music</legend>
          <div>
            <p className={label}>Profile picture{mark("avatarKey")}</p>
            <ImageUploadField
              name="avatarKey"
              initialKey={profile.avatarKey}
              label="Your profile picture"
              endpoint="/upload/photo"
              uploadLabel="Upload a picture"
              help={null}
              previewClassName="size-32 rounded-full"
              crop="circle"
            />
            <FieldError id="avatarKey-error" message={errors.avatarKey} />
          </div>
          <div>
            <p className={label}>Background{mark("background")}</p>
            <p className={help}>A banner across the top of your profile, behind your picture: a photo of your own, a solid color or a gradient.</p>
            <div className="mt-2">
              <ProfileBackgroundField initial={profile.background} error={errors.background} />
            </div>
          </div>
          <div>
            <p className={label}>Music{mark("musicKey")}</p>
            <p id="music-help" className={help}>
              Add a song that plays when members open your profile. They can mute it with the speaker button at the top right.
              Some browsers wait for a click before playing sound. Use an MP3, M4A or WAV file, up to 10 MB, and only music you
              have the right to share, such as your own.
            </p>
            <div className="mt-2">
              <ProfileMusicField initialKey={profile.musicKey} error={errors.musicKey} />
            </div>
          </div>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>About you</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="firstName" className={label}>First name{setup && REQUIRED}</label>
              <input id="firstName" name="firstName" defaultValue={profile.firstName} required maxLength={LIMITS.name} autoComplete="given-name"
                aria-invalid={errors.firstName ? true : undefined} aria-describedby={describe("firstName")} className={inputClass} />
              <FieldError id="firstName-error" message={errors.firstName} />
            </div>
            <div>
              <label htmlFor="lastName" className={label}>Last name{mark("lastName")}</label>
              <input id="lastName" name="lastName" defaultValue={profile.lastName} maxLength={LIMITS.name} autoComplete="family-name"
                aria-invalid={errors.lastName ? true : undefined} aria-describedby={describe("lastName")} className={inputClass} />
              <FieldError id="lastName-error" message={errors.lastName} />
            </div>
          </div>
          <div>
            <label htmlFor="headline" className={label}>Headline{mark("headline")}</label>
            <p id="headline-help" className={help}>A line about you, in your own words. Up to {LIMITS.headline} characters.</p>
            <input id="headline" name="headline" defaultValue={profile.headline ?? ""} maxLength={LIMITS.headline}
              aria-invalid={errors.headline ? true : undefined} aria-describedby={describe("headline", "headline-help")} className={inputClass} />
            <FieldError id="headline-error" message={errors.headline} />
          </div>
          <BioField initial={profile.bio ?? ""} error={errors.bio} mark={mark("bio")} />
          <div>
            <label htmlFor="location" className={label}>Location{mark("location")}</label>
            <p id="location-help" className={help}>As much or as little as you like, such as a city or region.</p>
            <input id="location" name="location" defaultValue={profile.location ?? ""} maxLength={LIMITS.location}
              aria-invalid={errors.location ? true : undefined} aria-describedby={describe("location", "location-help")} className={inputClass} />
            <FieldError id="location-error" message={errors.location} />
          </div>
          <div>
            <p id="titles-label" className={label}>Professional titles{mark("titles")}</p>
            <p id="titles-help" className={help}>Up to {LIMITS.titles}, such as "Facilitator" or "Regenerative designer".</p>
            <ul className="mt-2 grid gap-2" aria-labelledby="titles-label">
              {titles.map((title, i) => (
                <li key={title.key} className="flex gap-2">
                  <input name="title" defaultValue={title.value} maxLength={LIMITS.title} aria-label={`Title ${i + 1}`}
                    aria-describedby={describe("titles", "titles-help")} className={inputClass} />
                  {titles.length > 1 && (
                    <button type="button" className={dangerButton} onClick={() => confirm(`Remove title ${i + 1}?`) && setTitles(titles.filter((t) => t.key !== title.key))}
                      aria-label={`Remove title ${i + 1}`}>Remove</button>
                  )}
                </li>
              ))}
            </ul>
            {titles.length < LIMITS.titles && (
              <button type="button" className={`${secondaryButton} mt-2`} onClick={() => setTitles([...titles, ...withKeys([{ value: "" }])])}>
                Add another title
              </button>
            )}
            <FieldError id="titles-error" message={errors.titles} />
          </div>
          <div>
            <label htmlFor="businessName" className={label}>Business name{mark("businessName") || <span className="font-normal opacity-80"> (optional)</span>}</label>
            <p id="businessName-help" className={help}>{mark("businessName") ? "It shows on your profile." : "Leave it blank and your profile won't mention one."}</p>
            <input id="businessName" name="businessName" defaultValue={profile.businessName ?? ""} maxLength={LIMITS.businessName}
              aria-invalid={errors.businessName ? true : undefined} aria-describedby={describe("businessName", "businessName-help")} className={inputClass} />
            <FieldError id="businessName-error" message={errors.businessName} />
          </div>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>Contact and links</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="showEmail" defaultChecked={profile.showEmail} className="mt-1 size-4" />
            <span>
              <span className={label}>Show my email address on my profile</span>
              <span className={`block wrap-anywhere ${help}`}>Members will see {email ?? "your email"} and an Email button.</span>
            </span>
          </label>
          <p className={help}>
            You can also change this, and who can message you or find you under All members, in <Link to="/members/settings" className="underline">Settings</Link>.
          </p>

          <div>
            <p id="links-label" className={label}>Links{mark("links")}</p>
            <p id="links-help" className={help}>
              Up to {MAX_LINKS}: your website and your pages elsewhere. Choose where each goes, then type its address, @handle or
              username. For any other site, choose "Website" and type the full address. Your first website also gets a "Visit
              website" button.
            </p>
            {links.length > 0 && (
              <ul className="mt-3 grid gap-3" aria-labelledby="links-label">
                {links.map((link, i) => {
                  const platform = platformById(link.platform) ?? PLATFORMS[0]!;
                  const error = errors[`link-${i}`];
                  return (
                    <li key={link.key} className="grid gap-2 sm:grid-cols-[15rem_1fr_auto] sm:items-start">
                      <div className="flex items-center gap-2">
                        <Icon name={platform.icon} className="size-5 shrink-0" />
                        <select name="linkPlatform" value={link.platform} aria-label={`Link ${i + 1}: where it goes`} className={inputClass}
                          onChange={(event) => setLinks(links.map((l) => (l.key === link.key ? { ...l, platform: event.target.value } : l)))}>
                          {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <input name="linkValue" value={link.value} placeholder={platform.placeholder} maxLength={300}
                          aria-label={`Link ${i + 1}: ${platform.id === "website" ? "address" : "address or username"}`}
                          aria-invalid={error ? true : undefined} aria-describedby={error ? `link-${i}-error` : undefined} className={inputClass}
                          onChange={(event) => setLinks(links.map((l) => (l.key === link.key ? { ...l, value: event.target.value } : l)))} />
                        <FieldError id={`link-${i}-error`} message={error} />
                      </div>
                      <button type="button" className={dangerButton} onClick={() => confirm(`Remove link ${i + 1}?`) && setLinks(links.filter((l) => l.key !== link.key))}
                        aria-label={`Remove link ${i + 1}`}>Remove</button>
                    </li>
                  );
                })}
              </ul>
            )}
            {links.length < MAX_LINKS ? (
              <button type="button" className={`${secondaryButton} mt-3`} aria-describedby="links-help"
                onClick={() => setLinks([...links, ...withKeys([{ platform: links.length ? "linkedin" : "website", value: "" }])])}>
                Add a link
              </button>
            ) : (
              <p className={`${help} mt-3`}>You've added the most links a profile can have.</p>
            )}
            <FieldError id="links-error" message={errors.links} />
          </div>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>Skills and interests</legend>
          <p className={help}>Each one becomes a keyword. Members can choose a keyword to find everyone who shares it. Drag them into the order you'd like.</p>
          <KeywordInput name="skill" label="Skills" help="What you're good at or could offer others, such as facilitation or grant writing."
            initial={profile.skills} error={errors.skills} mark={mark("skills")} />
          <KeywordInput name="interest" label="Interests" help="What you're curious about or care for, such as permaculture or deep listening."
            initial={profile.interests} error={errors.interests} mark={mark("interests")} />
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>Projects{mark("projects")}</legend>
          <p className={help}>What you're working on now. Up to {LIMITS.projects}.{projects.length > 1 && " Drag them into the order you'd like."}</p>
          {projects.length > 0 && <ol ref={reorder.list} className="grid gap-5">
          {projects.map((project, i) => {
            const error = errors[`project-${i}`];
            return (
              <li key={project.key} {...reorder.item(i)} className={`grid gap-3 rounded-lg border border-brand-c9dadc p-4 dark:border-brand-24363b ${reorder.dragging === i ? "opacity-70 ring-2 ring-brand-1f6f86" : ""}`}>
                {projects.length > 1 && (
                  <button {...reorder.handle(i, `project ${i + 1}`)} className="inline-flex cursor-grab touch-none items-center gap-1 justify-self-start rounded-lg px-2 py-1 text-sm font-medium opacity-80 hover:bg-black/5 dark:hover:bg-white/10">
                    <GripDots /> Drag to move
                  </button>
                )}
                <div>
                  <label htmlFor={`project-${i}-keywords`} className={label}>Project {i + 1}: a few keywords</label>
                  <p id={`project-${i}-help`} className={help}>Separate them with commas, such as "community garden, food sovereignty".</p>
                  <input id={`project-${i}-keywords`} name="projectKeywords" defaultValue={project.keywords} maxLength={LIMITS.projectKeywords}
                    aria-invalid={error ? true : undefined} aria-describedby={[`project-${i}-help`, error && `project-${i}-error`].filter(Boolean).join(" ")}
                    className={inputClass} />
                </div>
                <div>
                  <label htmlFor={`project-${i}-description`} className={label}>Tell members about it</label>
                  <textarea id={`project-${i}-description`} name="projectDescription" defaultValue={project.description} rows={5}
                    maxLength={LIMITS.projectDescription} className={inputClass} />
                </div>
                <div>
                  <label htmlFor={`project-${i}-link`} className={label}>Link <span className="font-normal opacity-80">(optional)</span></label>
                  <p id={`project-${i}-link-help`} className={help}>Where members can explore it, such as its website.</p>
                  <input id={`project-${i}-link`} name="projectLink" defaultValue={project.link ?? ""} maxLength={300} inputMode="url" placeholder="https://example.com"
                    aria-describedby={[`project-${i}-link-help`, error && `project-${i}-error`].filter(Boolean).join(" ")} className={inputClass} />
                </div>
                <FieldError id={`project-${i}-error`} message={error} />
                <div>
                  <button type="button" className={dangerButton} onClick={() => confirm(`Remove project ${i + 1}?`) && setProjects(projects.filter((p) => p.key !== project.key))}>
                    Remove project {i + 1}
                  </button>
                </div>
              </li>
            );
          })}
          </ol>}
          {reorder.announcement}
          {projects.length < LIMITS.projects && (
            <div>
              <button type="button" className={secondaryButton} onClick={() => setProjects([...projects, ...withKeys([{ keywords: "", description: "", link: null }])])}>
                Add a project
              </button>
            </div>
          )}
          <FieldError id="projects-error" message={errors.projects} />
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>RSVPs and activity</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="showRsvps" defaultChecked={profile.showRsvps} className="mt-1 size-4" />
            <span>
              <span className={label}>Show my RSVPs on my profile</span>
              <span className={`block ${help}`}>
                Members will see the sessions you've RSVP'd to. You can also change this in Settings.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="showActivity" defaultChecked={profile.showActivity} className="mt-1 size-4" />
            <span>
              <span className={label}>Show my recent activity on my profile</span>
              <span className={`block ${help}`}>Members will see your latest posts and comments in Community Discussions and in Announcements. When this is off, they can
                still see them where you posted them. You can also change this in Settings.</span>
            </span>
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : setup && wording ? wording.continue : "Save profile"}</button>
          {!setup && <Link to={`/members/people/${userId}`} className="underline">Cancel</Link>}
          {setup?.canSkip && (
            <button type="submit" name="intent" value="skip" formNoValidate disabled={busy} className={secondaryButton}>{wording?.["profile.skip"]}</button>
          )}
        </div>
      </Form>
    </div>
  );
}
