# Testing

How limicon-app is tested: the test pyramid, and what kinds of test to write for this app.

## The test pyramid

The "test pyramid" is the industry standard model for automated test coverage.
At the bottom of the pyramid are many small fast tests.
At the top of the pyramid are few big slow tests.

The layers go like this, from bottom to top:
-  Unit tests: Side-effect-free in-process logic tests. Average runtime: .1-1ms
-  Integration (aka functional) tests: Can call the database (backend) or manipulate DOM (frontend). Average runtime: 10-50ms
-  Acceptance (aka "end-to-end") tests: Drives through user-level actions, exercises the full stack. Average runtime: 1-2s
-  Extra tests: Perf suites, test-data refreshing suites, fuzzing, etc. Average runtime: 1-5m

Unit and integration tests get written and run often, in TDD cycles and during development.
Acceptance tests (and all lower layers) must run and pass for any code going to main. (This exempts safe docs-only changes.)
Extra tests get run only on-demand or on a regular cadence (e.g. weekly).

## Our test heuristics

We start by aiming for at least 50% unit tests, with <40% integration tests and <10% acceptance tests.
Try to avoid "testing the database" or "testing the browser" - those products have their own tests. Our tests focus on our logic and our usage of these products.
Try to make business logic testable less by mocking and more by dependency injection. Functional (as in FP, functional programming) code is very testable.
We use Vitest for the lower layers of the pyramid, and Playwright for browser-based e2e tests.
Our suites (groups of tests, independently runnable) shall aim towards: "server", "client", and "e2e", plus any extra suites.
Only the middleware may import `cloudflare:workers`; everything else gets handed context/arguments. Vitest swaps that import for `app/test/cloudflare-workers.ts`, so the real middleware runs in the route tests too.
Some teams put unit tests in a dedicated suite with DB/DOM access disabled. We allow them to be mixed with integration tests.

### Which layer a test belongs in

| What you're testing | Where |
|---|---|
| A rule, a calculation, reading a form | A unit test beside the module in `app/lib/` |
| A query, or who may see or change a row | A database test, `app/lib/*.server.test.ts`, with `inRolledBackTransaction` |
| What a page or endpoint answers: guards, loaders, actions, redirects, what the page says | A route test, `app/routes/**/*.test.ts`, with `connectTestApp` (`app/test/app.ts`) |
| What a component does when clicked and typed in | A component test, `app/components/*.test.tsx`, with `show` (`app/test/dom.tsx`) |
| Hydration, layout, live updates, real navigation, several people at once | `e2e/` |

A route test sends a request through the real route table, middleware, action, loaders and server rendering, on a transaction that rolls back. It takes about 10 ms where the same check in a browser takes seconds, so reach for `e2e/` only when a browser is the point. Errors and React's rendering warnings fail the test.

`npm run test:coverage` writes a report to `coverage/`. A gap there is a question to ask, not a number to raise.

### Writing tests for this app

- **New routes.** `app/routes/access.test.ts` lists who may open every address, and fails until a new one is added.
- **"Are you sure?" boxes.** Playwright dismisses a browser `confirm()` unless told otherwise, so the action never happens. Accept it just before the click: `page.once("dialog", (dialog) => dialog.accept())`. The app's own pop-ups are page elements instead; find those with `getByRole("dialog")`.
- **Clicks before the page's scripts load.** Until React hydrates the page, pop-ups don't open, and an ordinary submit button posts its form without running its `onClick`. Where a test depends on either, wait first: `page.locator("html[data-hydrated]").waitFor()`. `ConfirmButton` stays off until then, and Playwright waits for a button to turn on before clicking it.
- **Comment boxes with @mentions** (`MentionTextarea`) have the role `combobox`, not `textbox`.
- **Signing in.** `signIn` gives the browser a session without opening a page, so go to the page you want next. `signInByEmail` goes through the emailed link, for tests of signing in itself.
- **Only the test's own data.** Tests run side by side, those in one file included, and a page that lists everything shows them each other's content. A file whose tests share a setting opts out with `test.describe.configure({ mode: "default" })`. Narrow the page with the test's own search text or account, such as `?q=${run}` or `?view=mine`.
- **Counts of everyone's rows.** The local database is shared, so an e2e run or a dev server can commit rows between a database test's before and after counts. Call `holdSnapshot(tx)` first in the test's transaction to keep them out. Such a test can't also notify admins or members: that locks each person's profile, which Postgres refuses once another run has deleted one of them. Insert the rows to count directly, and test the notifying separately.
- **Text that differs between the server and the browser.** React reports it as a page error (#418 in a build) and rebuilds the page in the browser, which can still pass a test's other checks. To catch it, collect `page.on("pageerror")` messages and expect none, as the time zone test in `e2e/schedule.spec.ts` does.
- **New tables.** Add a row for each to `supabase/tests/rls-backstop.test.ts`. CI's database starts empty, so leaving one out fails there, yet can pass locally if earlier runs left rows behind.

### Reliability

Every test failure must be taken seriously, investigated, and speedily fixed in order to maintain overall integrity of the tests.
Every test should be written so that it will fail spuriously less than 1 in 100,000 runs. (And that's good enough while we're under 2,000 total tests. This is conceptual napkin math, that in practice means "no spurious failures allowed".)