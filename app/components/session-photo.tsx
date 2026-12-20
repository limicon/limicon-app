import { sessionPhoto } from "~/lib/photos";

/**
 * A session's square picture on the schedule: its photo, its host's profile picture, or
 * Limicon's logo (app/lib/photos.ts). `className` sets its size.
 */
export function SessionPhoto({
  session,
  className,
  noLogo = false,
}: {
  session: { title: string; imageKey: string | null; hostAvatarKey: string | null; hostName: string | null };
  className: string;
  /** Shows nothing instead of Limicon's logo, as on Liminal Calendar. */
  noLogo?: boolean;
}) {
  const photo = sessionPhoto(session);
  if (noLogo && photo.kind === "logo") return null;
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
