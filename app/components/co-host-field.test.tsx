// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { CoHostField } from "./co-host-field";

type Match = { id: string; name: string; hint: string };
const sam: Match = { id: "s", name: "Sam Ash", hint: "sam@x.org" };
const samantha: Match = { id: "t", name: "Samantha Wu", hint: "wu@x.org" };

/** The member search, each request answered when the test says. */
function stubSearch() {
  const waiting: { q: string; answer: (people: Match[]) => void }[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string) =>
    new Promise((resolve) => {
      waiting.push({ q: new URL(url, "http://x").searchParams.get("q")!, answer: (people) => resolve(Response.json({ people })) });
    })));
  const answer = async (q: string, people: Match[]) => {
    await vi.waitFor(() => expect(waiting.map((w) => w.q)).toContain(q));
    waiting.find((w) => w.q === q)!.answer(people);
  };
  return { waiting, answer };
}

async function field(initial: { id: string; name: string }[] = [], excludeIds: string[] = []) {
  const page = await show(
    <form>
      <label htmlFor="coHosts">Co-hosts</label>
      <CoHostField initial={initial} excludeIds={excludeIds} describedBy="help" />
    </form>,
  );
  const input = page.getByRole("combobox", { name: "Co-hosts" }) as HTMLInputElement;
  const posted = () => new FormData(page.container.querySelector("form")!).getAll("coHosts").map((v) => JSON.parse(String(v)).id);
  return { ...page, input, posted };
}

test("a name typed becomes a co-host only once chosen from the matches, by Enter, a comma or a click", async () => {
  const search = stubSearch();
  const { user, input, posted, findByRole, queryByRole } = await field();
  await user.type(input, "@sam");
  expect(posted()).toEqual([]);
  await search.answer("sam", [sam, samantha]);
  await findByRole("option", { name: /Samantha/ });
  await user.keyboard("{ArrowDown}{Enter}");
  expect(posted()).toEqual(["t"]);
  expect(input.value).toBe("");

  // Someone already chosen isn't offered again.
  search.waiting.length = 0;
  await user.type(input, "sam a");
  await search.answer("sam a", [sam, samantha]);
  await findByRole("option", { name: /Sam Ash/ });
  expect(queryByRole("option", { name: /Samantha/ })).toBeNull();
  await user.keyboard(",");
  expect(posted()).toEqual(["t", "s"]);
});

test("Enter waits for the matches to the whole name, rather than adding someone matching its first letters", async () => {
  const search = stubSearch();
  const { user, input, posted, findByRole, findByText } = await field();
  await user.type(input, "sam");
  await search.answer("sam", [samantha, sam]);
  await findByRole("option", { name: /Samantha/ });
  await user.type(input, " ash{Enter}");
  expect(posted()).toEqual([]);
  await findByText("Still searching. Try again in a moment.");
  await search.answer("sam ash", [sam]);
  await vi.waitFor(() => expect(document.querySelectorAll("[role=option]")).toHaveLength(1));
  await user.keyboard("{Enter}");
  expect(posted()).toEqual(["s"]);
});

test("typing a name a second time searches again, rather than saying no one has it", async () => {
  const search = stubSearch();
  const { user, input, queryByText, findByRole } = await field();
  await user.type(input, "sam");
  await search.answer("sam", [sam]);
  await findByRole("option", { name: /Sam Ash/ });
  await user.keyboard("{Escape}");
  search.waiting.length = 0;
  await user.type(input, "sam");
  expect(queryByText(/No registered member matches/)).toBeNull();
  await search.answer("sam", [sam]);
  await findByRole("option", { name: /Sam Ash/ });
});

test("says when no member matches, and when a name was typed but not chosen", async () => {
  const search = stubSearch();
  const { user, input, posted, findAllByText, findByText } = await field([], ["s"]);
  await user.type(input, "sam");
  // The host matches, but can't also be a co-host.
  await search.answer("sam", [sam]);
  await findAllByText(/No registered member matches “sam”/);
  await user.keyboard("{Enter}");
  await findByText(/Co-hosts need a Limicon ticket/);
  await user.tab();
  await findByText(/“sam” wasn't added/);
  expect(posted()).toEqual([]);
});

test("taking a co-host off asks first", async () => {
  const { user, posted, getByRole, input } = await field([sam, samantha]);
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  await user.click(getByRole("button", { name: "Remove Sam Ash" }));
  expect(posted()).toEqual(["s", "t"]);
  confirm.mockReturnValue(true);
  await user.click(getByRole("button", { name: "Remove Sam Ash" }));
  expect(posted()).toEqual(["t"]);
  expect(document.activeElement).toBe(input);
});
