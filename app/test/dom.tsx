/**
 * Renders components in a simulated browser page, for what they do when clicked and typed in. A test
 * file that uses it starts with `// @vitest-environment happy-dom`. There's no layout or real
 * navigation here; tests that need those belong in `e2e/`.
 */
import { cleanup, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, vi } from "vitest";

/** What the forms and fetchers on the page sent, in order, as their method, address and fields. */
export type Sent = { method: string; path: string; fields: [string, string][] };

beforeEach(() => {
  // React reports what it finds wrong with a page, such as a missing key, through console.error.
  vi.spyOn(console, "error");
});

afterEach(() => {
  cleanup();
  const complaints = vi.mocked(console.error).mock.calls;
  vi.restoreAllMocks();
  expect(complaints).toEqual([]);
});

/**
 * Renders `element` at `path`, inside a router. Anything it posts is kept in `sent` and answered
 * with what `answer` returns. `loads` answers what it fetches, by address.
 */
export async function show(element: ReactElement, { path = "/", answer = () => ({ ok: true }) as unknown, loads = {} }: { path?: string; answer?: (sent: Sent) => unknown; loads?: Record<string, () => unknown> } = {}) {
  const sent: Sent[] = [];
  const Stub = createRoutesStub([
    ...Object.entries(loads).map(([address, loader]) => ({ path: address, loader })),
    {
      path: "*",
      Component: () => element,
      action: async ({ request }) => {
        const url = new URL(request.url);
        const fields = [...(await request.formData())].map(([name, value]) => [name, typeof value === "string" ? value : value.name] as [string, string]);
        const post = { method: request.method, path: url.pathname + url.search, fields };
        sent.push(post);
        return answer(post);
      },
    },
  ]);
  const user = userEvent.setup();
  const screen = render(<Stub initialEntries={[path]} />);
  return { ...screen, user, sent };
}
