import { useSyncExternalStore, type ComponentProps } from "react";

const neverChanges = () => () => {};

/** False in the server's HTML and while React hydrates it; true from then on. */
function useHydrated() {
  return useSyncExternalStore(neverChanges, () => true, () => false);
}

/**
 * A submit button that asks "are you sure" first. Before React takes over the page, a submit
 * button would post its form without asking, so this one stays off until then. A null `message`
 * makes it an ordinary submit button, for one that switches between, say, Publish and Unpublish.
 */
export function ConfirmButton({
  message,
  disabled,
  ...props
}: Omit<ComponentProps<"button">, "type" | "onClick"> & { message: string | null }) {
  const hydrated = useHydrated();
  return (
    <button
      {...props}
      type="submit"
      disabled={disabled || (message !== null && !hydrated)}
      onClick={(event) => {
        if (message !== null && !window.confirm(message)) event.preventDefault();
      }}
    />
  );
}
