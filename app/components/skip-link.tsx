/**
 * The first thing Tab reaches on every page: past the menu, straight to the page's own content, for
 * people using a keyboard or a screen reader. Hidden until it has focus. It moves focus to the page's
 * `<main>`; before React takes over, the browser follows the link to the layouts' `#content`.
 */
export function SkipLink() {
  return (
    <a
      href="#content"
      className="skip-link"
      onClick={(event) => {
        const main = document.querySelector<HTMLElement>("main");
        if (!main) return;
        event.preventDefault();
        // Focusable only while it holds focus, so clicking the page's text later doesn't focus it.
        main.tabIndex = -1;
        main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
        main.focus();
      }}
    >
      Skip to main content
    </a>
  );
}
