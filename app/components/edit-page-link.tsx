import { Link } from "react-router";

/** The way from a page of the site to editing it, at the bottom right, for admins; a pencil on phones. */
export function EditPageLink({ to, onClick, raised = false }: {
  to: string;
  onClick?: () => void;
  /** Higher on phones, clear of the registration steps along the bottom. */
  raised?: boolean;
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      aria-label="Edit this page"
      title="Edit this page"
      className={`lc-edit-page fixed right-4 bottom-4 z-30 rounded-lg bg-warm-2a1e14 px-5 py-3 font-semibold max-md:right-2 ${raised ? "max-md:bottom-28" : ""} max-md:grid max-md:size-11 max-md:place-items-center max-md:p-0 max-md:text-xl text-warm-f3e6d7 shadow-lg hover:bg-warm-3d2c1e`}
    >
      <span aria-hidden="true">✎<span className="max-md:hidden"> Edit this page</span></span>
    </Link>
  );
}
