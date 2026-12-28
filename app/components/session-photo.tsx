import { sessionPhoto } from "~/lib/photos";

/**
 * A session's square picture on the schedule: its photo, its host's profile picture, its
 * event's image, or Limicon's logo (app/lib/photos.ts). `className` sets its size.
 */
export function SessionPhoto({
  session,
  className,
  noLimicon = false,
}: {
  session: { title: string; imageKey: string | null; hostAvatarKey: string | null; hostName: string | null; eventImageKey: string | null };
  className: string;
  /** Shows nothing instead of Limicon's own pictures, its event's image and its logo, as on Liminal Calendar. */
  noLimicon?: boolean;
}) {
  const photo = sessionPhoto(session);
  if (noLimicon && (photo.kind === "event" || photo.kind === "logo")) return null;
  return (
    <img
      src={photo.src}
      alt={photo.alt}
      data-photo={photo.kind}
      loading="lazy"
      decoding="async"
      width={192}
      height={192}
      className={`${className} shrink-0 rounded-lg border border-brand-c9dadc bg-brand-0b1417 object-cover dark:border-brand-24363b`}
    />
  );
}
