import { Link } from "react-router";

import { ICONS, type IconName } from "~/lib/icons";
import { mediaUrl } from "~/lib/media";

/** One of the profile icons, sized by `className` and colored by the text color. Decorative. */
export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  const icon = ICONS[name];
  return (
    <svg viewBox={`0 0 ${icon.width} 512`} className={className} fill="currentColor" aria-hidden="true" focusable="false">
      <path d={icon.path} />
    </svg>
  );
}

/** A member's round picture, or their initials when they haven't added one. */
export function Avatar({ name, avatarKey, className }: { name: string; avatarKey: string | null; className: string }) {
  if (avatarKey) {
    return <img src={mediaUrl(avatarKey)} alt="" loading="lazy" className={`${className} shrink-0 rounded-full border border-brand-c9dadc object-cover dark:border-brand-24363b`} />;
  }
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <span aria-hidden="true" className={`${className} grid shrink-0 place-items-center rounded-full bg-brand-15383f font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f`}>
      {initials || "?"}
    </span>
  );
}

/** A small, quiet "admin" beside the name of someone who holds the Admin role, in Community and wherever members are searched. */
export function AdminTag() {
  return <span className="ml-1.5 text-xs font-normal whitespace-nowrap opacity-60">admin</span>;
}

/** A keyword chip that opens the directory filtered to everyone sharing it. */
export function KeywordChip({ keyword }: { keyword: string }) {
  return (
    <Link
      to={`/members/people?keyword=${encodeURIComponent(keyword.toLowerCase())}`}
      className="inline-block rounded-full bg-brand-e1eef0 px-3 py-1 text-sm font-medium text-brand-15383f hover:bg-brand-c9dfe3 dark:bg-brand-1c3238 dark:text-brand-e3eef0 dark:hover:bg-brand-24414a"
    >
      {keyword}
    </Link>
  );
}
