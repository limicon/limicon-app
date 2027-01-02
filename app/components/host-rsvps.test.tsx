// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { HostRsvps } from "./host-rsvps";

const person = (id: string, name: string, status: "registered" | null, attended = false) => ({ id, name, status, attended, hasProfile: true });
const HOUR = 3_600_000;

/** `answers` maps the start of a request ("GET ?emails=1", "POST", "GET /members/host/people") to what it gets. */
function stub(answers: Record<string, (body?: FormData) => Response | Promise<Response>>) {
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const request = `${init.method ?? "GET"} ${url.replace("/members/schedule/s1/rsvps", "")}`.trim();
    const match = Object.keys(answers).sort((a, b) => b.length - a.length).find((start) => request.startsWith(start));
    return answers[match!]!(init.body as FormData);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const buttons = (startsAt: Date) => show(<HostRsvps sessionId="s1" title="Dreaming" startsAt={startsAt} />);

test("View RSVPs lists who's going, with nothing to tick before the session", async () => {
  stub({ GET: () => Response.json({ attendees: [person("a", "Ada", "registered"), person("b", "Bo", "registered")] }) });
  const { user, getByRole, findByRole, queryByRole } = await buttons(new Date(Date.now() + 48 * HOUR));
  await user.click(getByRole("button", { name: "View RSVPs for Dreaming" }));
  await findByRole("heading", { name: "Going (2)" });
  expect(queryByRole("checkbox")).toBeNull();
  expect(queryByRole("searchbox")).toBeNull();
});

test("a tick that doesn't save is taken back, without taking back one saved meanwhile", async () => {
  let fail!: () => void;
  stub({
    GET: () => Response.json({ attendees: [person("a", "Ada", "registered"), person("b", "Bo", "registered")] }),
    POST: (body) => body!.get("profileId") === "a"
      ? new Promise((resolve) => (fail = () => resolve(new Response(null, { status: 500 }))))
      : Response.json({ ok: true }),
  });
  const { user, getByRole, findByRole, findByText } = await buttons(new Date(Date.now() - HOUR));
  await user.click(getByRole("button", { name: /View RSVPs/ }));
  const ada = await findByRole("checkbox", { name: "Ada came to Dreaming" }) as HTMLInputElement;
  const bo = getByRole("checkbox", { name: "Bo came to Dreaming" }) as HTMLInputElement;
  await user.click(ada);
  await user.click(bo);
  expect([ada.checked, bo.checked]).toEqual([true, true]);
  fail();
  await findByText("That didn't save. Please try again.");
  expect([ada.checked, bo.checked]).toEqual([false, true]);
});

test("someone who came without an RSVP is found by name and added as having come, or taken back off if that fails", async () => {
  const posted: [unknown, unknown][] = [];
  let ok = false;
  stub({
    GET: () => Response.json({ attendees: [person("a", "Ada", "registered", true)] }),
    "GET /members/host/people": () => Response.json({ people: [{ id: "a", name: "Ada", hint: "ada@x.org" }, { id: "c", name: "Cy", hint: "cy@x.org" }] }),
    POST: (body) => {
      posted.push([body!.get("profileId"), body!.get("attended")]);
      return new Response(null, { status: ok ? 200 : 500 });
    },
  });
  const { user, getByRole, findByRole, findByText, queryByRole } = await buttons(new Date(Date.now() - HOUR));
  await user.click(getByRole("button", { name: /View RSVPs/ }));
  await user.type(await findByRole("searchbox", { name: "Add someone who came" }), "c");
  // Ada is ticked already, so only Cy can be added.
  await user.click(await findByRole("button", { name: "Add" }));
  await findByText("That didn't save. Please try again.");
  expect(queryByRole("heading", { name: /Came without an RSVP/ })).toBeNull();
  ok = true;
  await user.click(await findByRole("button", { name: "Add" }));
  await findByRole("heading", { name: "Came without an RSVP (1)" });
  expect(posted).toEqual([["c", "1"], ["c", "1"]]);
});

test("an admin gets View RSVPs alone, and can't mark themselves", async () => {
  stub({
    GET: () => Response.json({ attendees: [person("a", "Ada", "registered"), person("me", "Mo", "registered")], viewerId: "me" }),
    "GET /members/host/people": () => Response.json({ people: [{ id: "me", name: "Mo", hint: "" }, { id: "c", name: "Cy", hint: "" }] }),
  });
  const { user, getByRole, findByRole, findAllByRole, queryByRole } = await show(<HostRsvps viewOnly sessionId="s1" title="Dreaming" startsAt={new Date(Date.now() - HOUR)} />);
  expect(queryByRole("button", { name: /Email RSVPs/ })).toBeNull();
  await user.click(getByRole("button", { name: /View RSVPs/ }));
  await findByRole("checkbox", { name: "Ada came to Dreaming" });
  expect(queryByRole("checkbox", { name: "Mo came to Dreaming" })).toBeNull();
  await user.type(getByRole("searchbox"), "o");
  expect(await findAllByRole("button", { name: "Add" })).toHaveLength(1);
});

test("notes who joined early until they're unticked", async () => {
  stub({
    GET: () => Response.json({ attendees: [{ ...person("a", "Ada", "registered", true), minutesEarly: 8 }, { ...person("b", "Bo", "registered", true), minutesEarly: null }] }),
    POST: () => Response.json({ ok: true }),
  });
  const { user, getByRole, findByText, getAllByText, queryByText } = await buttons(new Date(Date.now() - HOUR));
  await user.click(getByRole("button", { name: /View RSVPs/ }));
  await findByText("Joined 8 minutes early");
  expect(getAllByText(/^Joined \d/)).toHaveLength(1);
  await user.click(getByRole("checkbox", { name: "Ada came to Dreaming" }));
  expect(queryByText("Joined 8 minutes early")).toBeNull();
});

test("a search answered late doesn't replace the results for what's typed now", async () => {
  const slow: Record<string, (r: Response) => void> = {};
  const fetch = stub({ GET: () => Response.json({ attendees: [] }) });
  const { user, getByRole, findByRole, findByText, queryByText } = await buttons(new Date(Date.now() - HOUR));
  await user.click(getByRole("button", { name: /View RSVPs/ }));
  const box = await findByRole("searchbox");
  fetch.mockImplementation((url) => new Promise((resolve) => (slow[url.split("q=")[1]!] = resolve)));
  await user.type(box, "cy");
  slow.cy!(Response.json({ people: [{ id: "c", name: "Cy", hint: "" }] }));
  await findByText("Cy");
  slow.c!(Response.json({ people: [{ id: "x", name: "Cecil", hint: "" }] }));
  await new Promise((resolve) => setTimeout(resolve));
  expect(queryByText("Cecil")).toBeNull();
});

test("Email RSVPs offers the addresses to copy, and says when there's no one or they can't be had", async () => {
  let answer = () => Response.json({ emails: [] as string[] });
  stub({ "GET ?emails=1": () => answer() });
  const { user, getByRole, findByText, findByRole, queryByRole } = await buttons(new Date());
  const email = () => user.click(getByRole("button", { name: "Email RSVPs for Dreaming" }));
  await email();
  await findByText(/No one is going yet/);
  expect(queryByRole("button", { name: "Copy addresses" })).toBeNull();

  answer = () => new Response(null, { status: 500 });
  await email();
  await findByText(/couldn't get the addresses/);

  // Too many to fit in a link, so nothing tries to open.
  const many = Array.from({ length: 200 }, (_, i) => `person${i}@example.org`);
  answer = () => Response.json({ emails: many });
  await email();
  await user.click(await findByRole("button", { name: "Copy addresses" }));
  await findByText("✓ Copied");
  expect(await navigator.clipboard.readText()).toBe(many.join(", "));
});
