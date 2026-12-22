/** What an error page says when a deploy has replaced the tab's code (`useStaleErrorPage`). */
export function StaleErrorNotice({ stale, reloading, afterSubmission }: { stale: boolean; reloading: boolean; afterSubmission: boolean }) {
  if (reloading) return <p className="mt-4">Loading the new version of the app…</p>;
  if (!stale) return null;
  const reload = (
    <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
      Reload
    </button>
  );
  // The form is gone with the page it was on. "Anything", since pages also save in the background.
  if (afterSubmission) {
    return (
      <p className="mt-4">
        A new version of the app is out, and anything you just sent may not have been saved. {reload}, then check before
        sending it again.
      </p>
    );
  }
  return (
    <p className="mt-4">
      A new version of the app is out, and this page is still running the old one. {reload} to try again on the new version.
    </p>
  );
}
