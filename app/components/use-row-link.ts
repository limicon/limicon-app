import type { MouseEvent } from "react";
import { useNavigate } from "react-router";

import { rowClick } from "~/lib/row-link";

/** A table row's onClick that goes to the page its title links to. The link itself serves the keyboard and screen readers. */
export function useRowLink() {
  const navigate = useNavigate();
  return (to: string) => (event: MouseEvent<HTMLTableRowElement>) => {
    const target = event.target as Element;
    const does = rowClick({
      target,
      row: event.currentTarget.contains(target),
      newTab: event.metaKey || event.ctrlKey,
      selecting: window.getSelection()?.isCollapsed === false,
    });
    if (does === "open") void navigate(to);
    if (does === "new-tab") window.open(to, "_blank", "noopener");
  };
}
