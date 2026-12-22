// @vitest-environment happy-dom
import { act, fireEvent, render } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { newSection, type PageMeta, type Section } from "~/lib/site-pages";
import { show, type Sent } from "../test/dom";
import { PageEditor } from "./page-editor";

const meta: PageMeta = { title: "About", slug: "about", menuLabel: "About", inMenu: true, published: true };
const sections = [newSection("image", "one"), newSection("steps", "two"), newSection("buttons", "three")];
const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => vi.useRealTimers());

async function editor(props: Partial<Parameters<typeof PageEditor>[0]> = {}, answer?: (sent: Sent) => unknown) {
  const page = await show(
    <PageEditor meta={meta} sections={sections} isHome={false} event={null} cancelHref="/about" {...props} />,
    { answer: answer ?? (() => ({ draftSavedAt: "2030-01-02T03:04:00Z" })) },
  );
  await wait();
  const click = (name: string | RegExp, at = 0) => fireEvent.click(page.getAllByRole("button", { name })[at]!);
  /** What was posted, as its intent and the page's title and the order of its sections. */
  const posts = () => page.sent.map(({ fields }) => {
    const { intent, page: body } = Object.fromEntries(fields);
    const doc = body ? (JSON.parse(body) as { meta: PageMeta; sections: Section[] }) : null;
    return doc ? `${intent}: ${doc.meta.title}, ${doc.sections.map((s) => s.id).join(" ")}` : intent;
  });
  // The page's settings hold its title. A new page opens on them.
  if (!props.isNew) click("Page");
  const title = () => page.getByRole("textbox", { name: "Title" }) as HTMLInputElement;
  const retitle = (text: string) => fireEvent.change(title(), { target: { value: text } });
  return { ...page, click, posts, title, retitle };
}

test("sections move, copy and go, and the work saves itself once the editor pauses", async () => {
  const { click, posts, getAllByRole, getByText } = await editor();
  expect((getAllByRole("button", { name: /Move this image section up/ })[0] as HTMLButtonElement).disabled).toBe(true);
  click(/Move this image section down/);
  await wait(1000);
  click(/Move this image section down/);
  await wait(1000);
  expect(posts()).toEqual([]);
  await wait(500);
  expect(posts()).toEqual(["save-draft: About, two three one"]);
  getByText(/Draft saved/);

  click(/Remove/);
  await wait(1500);
  expect(posts().at(-1)).toBe("save-draft: About, three one");
  click(/Copy/);
  await wait(1500);
  const [first, copy, last] = posts().at(-1)!.split(", ")[1]!.split(" ");
  expect([first, last]).toEqual(["three", "one"]);
  // The copy is a section of its own.
  expect(copy).not.toBe("three");
});

test("undo takes back a burst of typing in one step, and redo brings it back", async () => {
  const { click, retitle, title, getByRole } = await editor();
  retitle("About u");
  retitle("About us");
  await wait(800);
  retitle("About us all");
  click("Undo");
  expect(title().value).toBe("About us");
  click("Undo");
  expect(title().value).toBe("About");
  expect((getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
  click("Redo");
  click("Redo");
  expect(title().value).toBe("About us all");
});

test("undoing back to how the page opened is saved too, so the draft doesn't keep what was undone", async () => {
  const { click, posts, queryByText } = await editor();
  click(/Move this image section down/);
  await wait(1500);
  click("Undo");
  await wait(1500);
  expect(posts()).toEqual(["save-draft: About, two one three", "save-draft: About, one two three"]);

  // Undone before it was saved, there's nothing to save.
  click(/Move this image section down/);
  click("Undo");
  await wait(1500);
  expect(posts()).toHaveLength(2);
  expect(queryByText("Saving…")).toBeNull();
});

test("publishing takes the place of a save still waiting, which would leave a draft behind", async () => {
  let publish!: (value: unknown) => void;
  const { click, posts, retitle } = await editor({}, ({ fields }) =>
    fields[0]![1] === "save-page" ? new Promise((resolve) => (publish = resolve)) : { draftSavedAt: null });
  retitle("About us");
  click("Publish");
  await wait(3000);
  expect(posts()).toEqual(["save-page: About us, one two three"]);

  // Refused, such as for an address already taken: the work is saved as a draft after all.
  publish({ errors: { slug: "Taken" } });
  await wait();
  await wait(1500);
  expect(posts().at(-1)).toBe("save-draft: About us, one two three");
});

test("leaving the editor saves what it hadn't yet", async () => {
  const saved: string[] = [];
  const Stub = createRoutesStub([
    {
      path: "/edit",
      Component: () => <PageEditor meta={meta} sections={sections} isHome={false} event={null} cancelHref="/about" />,
      action: async ({ request }) => {
        saved.push(JSON.parse(String((await request.formData()).get("page"))).meta.title);
        return { draftSavedAt: null };
      },
    },
    { path: "/about", Component: () => <p>The page</p>, loader: () => new Promise((resolve) => setTimeout(() => resolve(null), 200)) },
  ]);
  const page = render(<Stub initialEntries={["/edit"]} />);
  await wait();
  fireEvent.click(page.getByRole("button", { name: "Page" }));
  fireEvent.change(page.getByRole("textbox", { name: "Title" }), { target: { value: "About us" } });
  fireEvent.click(page.getByRole("link", { name: /Close/ }));
  await wait(200);
  page.getByText("The page");
  expect(saved).toEqual(["About us"]);
});

test("Discard goes back to the published page and saves nothing over it", async () => {
  const draft = { meta: { ...meta, title: "Half an idea" }, sections, savedAt: "2030-01-01T00:00:00Z", savedBy: "Ada" };
  const { click, posts, title, retitle, queryByRole, getByText } = await editor({ draft });
  getByText(/unpublished changes Ada made/);
  expect(title().value).toBe("Half an idea");
  retitle("Half an idea more");
  click("Discard");
  await wait();
  expect(title().value).toBe("About");
  expect(queryByRole("button", { name: "Discard" })).toBeNull();
  await wait(3000);
  expect(posts()).toEqual(["discard-draft"]);
});

test("a new page isn't saved until it's published, and takes its address from its title until one is typed", async () => {
  const { retitle, posts, sent, click, getByLabelText } = await editor({ isNew: true, meta: { ...meta, title: "", slug: "" } });
  retitle("Our Team");
  await wait(3000);
  expect(posts()).toEqual([]);
  const address = getByLabelText(/address/i) as HTMLInputElement;
  expect(address.value).toBe("our-team");
  fireEvent.change(address, { target: { value: "team" } });
  retitle("Our Whole Team");
  click("Publish");
  await wait();
  expect(JSON.parse(sent[0]!.fields[1]![1]).meta).toMatchObject({ title: "Our Whole Team", slug: "team" });
});

test("the arrow keys, Delete, copy and paste work on the element selected in a free layout", async () => {
  const canvas = newSection("canvas", "free") as Extract<Section, { type: "canvas" }>;
  const { click, sent } = await editor({ sections: [{ ...canvas, elements: [] }] });
  const elements = async () => {
    await wait(1500);
    return (JSON.parse(sent.at(-1)!.fields[1]![1]).sections[0] as typeof canvas).elements;
  };
  click("Box");
  const [added] = await elements();
  expect(added).toMatchObject({ kind: "shape" });
  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  fireEvent.keyDown(document.body, { key: "ArrowUp", shiftKey: true });
  expect((await elements())[0]).toMatchObject({ at: { desktop: { x: added!.at.desktop.x + 1, y: added!.at.desktop.y - 10 } } });

  fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
  fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
  const pasted = await elements();
  expect(new Set(pasted.map((e) => e.id)).size).toBe(2);
  // The copy is what's selected now.
  fireEvent.keyDown(document.body, { key: "Delete" });
  expect((await elements()).map((e) => e.id)).toEqual([added!.id]);
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  expect(await elements()).toHaveLength(2);
});
