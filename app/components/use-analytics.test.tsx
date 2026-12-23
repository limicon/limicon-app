// @vitest-environment happy-dom
import { act, render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import "../test/dom";

const sent: Record<string, any>[] = [];
let phone = false;
beforeEach(() => {
  sent.length = 0;
  vi.resetModules();
  document.documentElement.dataset.analytics = "";
  vi.stubGlobal("matchMedia", () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }));
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_: string, body: string) => sent.push(JSON.parse(body)) > 0 });
});
afterEach(() => {
  delete document.documentElement.dataset.analytics;
  vi.unstubAllGlobals();
});

const ID = "11111111-1111-4111-8111-111111111111";

/** A Members area whose member chose `experience`, opened on its home page. */
async function open(experience: string | null) {
  const { usePageViews } = await import("./use-analytics");
  const Root = () => {
    usePageViews();
    return <Outlet />;
  };
  const router = createMemoryRouter(
    [{ path: "/", element: <Root />, children: [{
      id: "routes/members/layout", path: "members", loader: () => ({ experience, settingUp: false }), element: <Outlet />,
      children: [{ index: true, element: <p>home</p> }, { path: "people/:profileId", element: <p>someone</p> }, { path: "feedback/:kind/:sessionId", element: <p>form</p> }],
    }] }],
    { initialEntries: ["/members"], hydrationData: { loaderData: { "routes/members/layout": { experience, settingUp: false } } } },
  );
  await act(async () => void render(<RouterProvider router={router} />));
  return router;
}

test("the same choice counts as what each screen shows: Immersive on a computer, Dreamy on a phone", async () => {
  phone = false;
  await open("immersive");
  expect(sent).toEqual([{ name: "page_viewed", route: "/members", props: { width: expect.stringMatching(/medium|large/), view: "immersive" } }]);
  sent.length = 0;
  vi.resetModules();
  phone = true;
  await open("immersive");
  expect(sent[0]!.props).toEqual({ width: "small", view: "dreamy" });
});

test("a member who hasn't chosen counts under no view, a search isn't a new page, and nobody's page is named", async () => {
  phone = true;
  const router = await open(null);
  await act(() => router.navigate("/members?q=secret"));
  await act(() => router.navigate(`/members/people/${ID}`));
  expect(sent.map((event) => [event.route, event.props])).toEqual([["/members", { width: "small" }], ["/members/people/:profileId", { width: "small" }]]);
  expect(JSON.stringify(sent)).not.toContain(ID);
});

test("a form about a session says which form it is", async () => {
  phone = true;
  const router = await open(null);
  await act(() => router.navigate(`/members/feedback/harvest/${ID}`));
  expect(sent.at(-1)).toEqual({ name: "page_viewed", route: "/members/feedback/:kind/:sessionId", session: ID, props: { width: "small", form: "harvest" } });
});

test("nothing is sent while statistics are off", async () => {
  delete document.documentElement.dataset.analytics;
  await open("dreamy");
  expect(sent).toEqual([]);
});
