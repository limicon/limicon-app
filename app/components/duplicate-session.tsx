import { Link } from "react-router";

/** Opens a new session's form filled in from an ended one, for hosts who want to hold it again. */
export function DuplicateSession({ sessionId, title }: { sessionId: string; title: string }) {
  return (
    <Link
      to={`/members/host/new?from=${sessionId}`}
      className="inline-block rounded-lg border border-brand-15383f px-4 py-2 font-semibold dark:border-brand-8cc7d3"
      aria-label={`Duplicate ${title}`}
    >
      Duplicate
    </Link>
  );
}
