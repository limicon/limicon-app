# Deploying while the app is open

What happens to a tab that's open when a deploy goes live, the rules that keep it safe, and how it moves onto the new build. [`process-deploy.md`](process-deploy.md) covers how deploys run.

Status: draft, 2026-12-03.

## What a deploy does to an open tab

A deploy replaces the Worker for every request, including requests from tabs loaded before it. Cloudflare keeps no old versions running for them, apart from the minute or two the deploy takes to [reach every location](#while-a-deploy-spreads).

The tab keeps running its old JavaScript. React Router moves it onto the new build in two cases:

- **A route the tab hasn't visited yet.** The tab asks the server for that part of the route list, sees the build has changed, and loads the page whole.
- **Code the tab hasn't loaded yet.** The new build doesn't have the old build's files, so the tab gets [their copies](#while-a-deploy-spreads) and carries on with the old code. When there's no copy, the import fails and React Router reloads the page.

Nothing else is checked. Once a tab has visited a page, its loaders, actions and fetchers go to the new server with the old code's requests, and the old code shows what comes back. Chat and schedule tabs can stay open for days, across any number of deploys.

## While a deploy spreads

Cloudflare's locations switch to a new version at slightly different moments, and each request a page makes can go to a different one. So a page from the new version can ask a server still on the old one for a script or style it doesn't have, or the other way round. Cloudflare calls this [version skew](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/). Without the file, the page loads half-broken.

So CI copies each build's files under `/assets` into the `limicon-media` bucket, under `build/assets/`, before it deploys (`scripts/copy-build-files.mjs`). Cloudflare serves the files a version has. A request for one it doesn't have reaches the Worker, which serves the copy (`app/lib/build-files.ts`). Every version reads the same bucket, so old servers have the new files and new servers the old ones.

- **What isn't covered.** Files in `public/`, such as `/images`, have no copies: a new picture can be missing until the deploy has spread. Neither do builds deployed [by hand](process-deploy.md#deploying-by-hand).
- **If copying fails,** the deploy goes ahead without the copies, and the CI run shows the failed step.
- **Storage.** A build has about 5 MB of these files. Those that didn't change replace their earlier copies, so each deploy adds only the changed ones. Nothing deletes old copies. Each deploy sends every file again, so a copy's upload date is the last deploy that used it, and any older than a month or so can go.

## Compatibility rules

Each change must leave an old tab's requests either working as before or rejected, never accepted and misread.

1. **A name keeps its meaning.** Form fields, `intent` values, route params and loader fields never take a new meaning. A new meaning gets a new name.
2. **Actions reject what they don't recognize.** An unknown `intent` gets a 400, and a missing or malformed field fails validation. With rule 1, an old request either means what it always meant or is rejected.
3. **A rejection leads to Reload.** After a form, the error page offers Reload once it knows the tab is stale ([below](#moving-a-tab-onto-the-new-build)). Where members write, such as posts, comments, chat and feedback, a rejected action returns its error rather than throwing it, so the form stays on the page with its text.
4. **Keeping an old request shape working is optional.** It's worth it only when a rejection would cost someone their writing and rule 3 can't save it. Remove the old shape after a set time, not a number of deploys. How long tabs stay open is in the [open questions](#open-questions).

A loader that stops returning a field an old page reads can make that page fail to render. The error page then reloads it onto the new build ([below](#moving-a-tab-onto-the-new-build)).

Migrations aren't yet required to work with the code already live ([`process-deploy.md`](process-deploy.md#automatic-deploys)). These rules cover the app's requests, not the database.

## Spotting a new build

- **Build ID.** `vite.config.ts` stamps each build with the time it was made (`app/lib/build-id.ts`), the same in its browser and server code. The dev server and tests use `dev`.
- **`/version`** returns the live build. No sign-in is needed. A tab sends its own build as `?build=`, which the server ignores. It's there so Workers Logs show how old open tabs get.
- **Members pages** never call `/version`. The header checks `/members/alerts` every 20 seconds anyway, and that response carries the live build.
- **Other pages** check `/version` when the member comes back to the tab: on focus or when it becomes visible, at most every 10 minutes, never while hidden. A tab stops checking once it knows it's stale. The error page checks once when it appears.

The logic is in `app/lib/stale-tab.ts`, with tests beside it. The browser side is `app/components/use-stale-tab.ts`.

## Moving a tab onto the new build

Nothing reloads while someone might be typing.

- **The next page loads whole.** Once a tab is stale, an in-app navigation to another page becomes a full page load, which brings in the new build. Leaving a page discards its state anyway, so this costs one slower page change. React Router goes on loading the page in-app meanwhile, and its history changes are held back for up to 5 seconds, or Back would lead to the same page again. Form posts are left alone so their typed input stays on the page.
- **A cut-off navigation resumes.** A tab that doesn't know it's stale yet finds out when a page's code is missing, and React Router reloads the page it's on. While each page navigation loads, the tab remembers in `sessionStorage` where it's going, and after a reload within 10 seconds on the page it left, it goes on there. Only a reload resumes: a page opened by its address, a link from elsewhere or Back while a click was still loading leaves that click behind. A tap that met a deploy costs one full page load instead of looking like nothing happened.
- **Back to a page that was being left.** After a whole page load, Back can restore the old page from the browser's memory, still halfway through leaving. React Router would then either show an error under the address of the page the member just came back from, or finish leaving and take them there again. The tab reloads the restored page instead (`e2e/back-after-deploy.spec.ts`).
- **New-version banner.** A stale tab shows "A new version of the app is ready. Reload when you're ready." at the bottom of the screen. It doesn't block the page. A dismissal keeps it away for 8 hours. It mostly reaches people who stay on one page, such as a chat.
- **Error page.** It has nothing typed to lose, so on a stale tab it reloads by itself, once per old build (remembered in `sessionStorage`), and a page that keeps failing can't keep reloading. After that, or when the last thing sent was a form, it says a new version is out and offers Reload: a silent reload after a form could look as though it had saved. After a form it also warns that what was sent may not have been saved. A new `ErrorBoundary` gets this from `useStaleErrorPage` and `StaleErrorNotice`.

## Open questions

- **How long do stale tabs live?** Workers Logs record each `/version?build=` request. A few weeks of them would show whether rule 4 is ever needed, and for how long.
- **Returning errors on writing pages.** Rule 3's returned errors aren't in place yet: the community, updates, chat and alerts actions throw their 400s.
