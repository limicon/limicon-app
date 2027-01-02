// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { NO_ADDITIONS } from "~/lib/form-builder";
import { wordingFor } from "~/lib/form-wording";
import { BLANK_SESSION, type SessionFormInput } from "~/lib/session-form";
import { show } from "../test/dom";
import { SessionEditor } from "./session-editor";

// The description's editor is its own component; here it's a plain box that posts under the same name.
vi.mock("./rich-text-editor", () => ({
  RichTextEditor: ({ name, label }: { name: string; label: string }) => <textarea name={name} aria-label={label} />,
}));

const zones = ["America/New_York", "Europe/Paris", "UTC"];
beforeEach(() => {
  vi.stubGlobal("confirm", () => true);
});

async function editor(initial: Partial<SessionFormInput> = {}, props: Partial<Parameters<typeof SessionEditor>[0]> = {}) {
  const page = await show(
    <SessionEditor initial={{ ...BLANK_SESSION, timeZone: "UTC", ...initial }} status="new" year={2030} timeZones={zones} hostId="h" lastDay="2030-05-31" {...props} />,
    // No other session is at the time chosen.
    { loads: { "/members/host/overlaps": () => ({ key: "", sessions: [] }) } },
  );
  const posted = (name: string) => new FormData(page.container.querySelector("form")!).getAll(name);
  const button = (name: string | RegExp) => page.getByRole("button", { name }) as HTMLButtonElement;
  return { ...page, posted, button, set: (label: string | RegExp, value: string) => fireEvent.change(page.getByLabelText(label), { target: { value } }) };
}

test("a new session starts in the host's own time zone, and an existing one keeps its own", async () => {
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "Europe/Paris" } as Intl.ResolvedDateTimeFormatOptions);
  const fresh = await editor();
  expect(fresh.posted("timeZone")).toEqual(["Europe/Paris"]);
  fresh.unmount();
  const draft = await editor({}, { status: "draft" });
  expect(draft.posted("timeZone")).toEqual(["UTC"]);
  draft.unmount();
  // So does a copy of an earlier session.
  expect((await editor({}, { keepTimeZone: true })).posted("timeZone")).toEqual(["UTC"]);
});

test("session types are chosen by their words or their boxes, and the list stays open for more", async () => {
  const { user, posted, button, getByText, getByRole, queryByRole } = await editor();
  await user.click(button(/Choose session types/));
  await user.click(getByText("In-Person", { selector: "label span" }));
  expect(posted("sessionTypes")).toEqual(["in_person"]);
  await user.click(getByRole("checkbox", { name: /Practice/ }));
  expect(posted("sessionTypes").sort()).toEqual(["in_person", "practice"]);

  await user.keyboard("{Escape}");
  expect(queryByRole("checkbox", { name: /Practice/ })).toBeNull();
  expect(document.activeElement).toBe(button(/In-Person/));
  // Closed, the list still posts what's chosen.
  expect(posted("sessionTypes")).toHaveLength(2);
});

test("an in-person session asks where, and any other for its meeting link", async () => {
  const online = await editor({ sessionTypes: ["practice"] });
  expect(online.queryByLabelText(/City/)).toBeNull();
  online.getByLabelText(/link/i, { selector: "#meetingLink" });
  online.unmount();
  const there = await editor({ sessionTypes: ["in_person"] });
  there.getByLabelText(/City/);
  expect(there.container.querySelector("#meetingLink")).toBeNull();
});

test("who can see the recording and what AI may do are asked only once there's a yes", async () => {
  const { user, posted, container } = await editor();
  const pick = (name: string, value: string) => user.click(container.querySelector(`input[name=${name}][value=${value}]`)!);
  expect(posted("recordingAudience")).toEqual([]);
  await pick("recorded", "yes");
  expect(posted("recordingAudience")).toEqual(["members"]);
  await pick("recorded", "no");
  expect(posted("recordingAudience")).toEqual([]);

  expect(container.querySelector("input[name=aiPermissions]")).toBeNull();
  await pick("aiAllowed", "yes");
  expect(container.querySelector("input[name=aiPermissions]")).not.toBeNull();
});

test("a repeat with no end date needs the session to continue beyond Limicon, and asks to make it so", async () => {
  const { user, posted, set, getByRole, queryByLabelText } = await editor({ date: "2030-05-01", start: "10:00" });
  set("Does this session repeat?", "weekly");
  // Weekly repeats stop at the event's last day unless the host says sooner.
  expect(posted("repeatUntil")).toEqual(["2030-05-31"]);
  await user.click(getByRole("checkbox", { name: "No end date" }));
  expect(posted("repeatNoEnd")).toEqual([]);
  await user.click(getByRole("button", { name: /^Yes/ }));
  expect(posted("repeatNoEnd")).toEqual(["on"]);
  expect(posted("yearRound")).toEqual(["on"]);
  expect(queryByLabelText("Repeat until")).toBeNull();

  // Without the box, the dates end with Limicon again.
  await user.click(getByRole("checkbox", { name: /beyond/i }));
  expect(posted("repeatNoEnd")).toEqual([]);
  expect(posted("repeatUntil")).toEqual(["2030-05-31"]);
});

test("a saved session asks whether it repeats unless it has other dates, in the admins' words", async () => {
  const wording = { ...wordingFor("host-session", null), "repeat.label": "Will it happen again?", "repeat.weekly": "Each week" };
  const single = await editor({}, { status: "published", canRepeat: true, wording });
  single.set("Will it happen again?", "weekly");
  single.getByRole("option", { name: "Each week" });
  expect(single.posted("repeat")).toEqual(["weekly"]);
  single.unmount();
  expect((await editor({}, { status: "published", canRepeat: false })).posted("repeat")).toEqual([]);
});

test("other dates are added and removed by the host, each keeping its own date and time", async () => {
  const { user, posted, set, button, getByLabelText, container } = await editor({ date: "2030-05-01", start: "10:00" });
  set("Does this session repeat?", "custom");
  set("Date 2", "2030-05-03");
  fireEvent.change(container.querySelector("[name=extraStarts]")!, { target: { value: "11:00" } });
  await user.click(button("+ Add another date"));
  set("Date 3", "2030-05-05");
  await user.click(button("+ Add another date"));
  set("Date 4", "2030-05-07");
  await user.click(button("Remove date 3"));
  expect(posted("extraDates")).toEqual(["2030-05-03", "2030-05-07"]);
  // A new date starts at the last one's time.
  expect(posted("extraStarts")).toEqual(["11:00", "11:00"]);
  expect((getByLabelText("Date 3") as HTMLInputElement).value).toBe("2030-05-07");

  await user.click(getByLabelText(/All sessions have the same title/));
  expect(posted("repeatTitles")).toEqual(["", ""]);
});

test("a published session can be saved only once something changed, and undoing the change turns Save off", async () => {
  const { user, button, getByLabelText } = await editor({ title: "Dreaming" }, { status: "published" });
  expect(button(/Saved/).disabled).toBe(true);
  const title = getByLabelText(/title/i, { selector: "#title" });
  await user.type(title, "!");
  await vi.waitFor(() => expect(button("Save changes").disabled).toBe(false));
  await user.type(title, "{Backspace}");
  await vi.waitFor(() => expect(button(/Saved/).disabled).toBe(true));
});

test("a session sent back with problems can be saved again straight away", async () => {
  const { button, getByText, getByLabelText } = await editor({ title: "" }, { status: "draft", errors: { title: "Give it a title." } });
  expect(button("Save draft").disabled).toBe(false);
  expect(getByLabelText(/title/i, { selector: "#title" }).getAttribute("aria-describedby")).toBe(getByText("Give it a title.").id);
});

test("publishing and saving a draft say which they are, and Delete asks first", async () => {
  const { user, sent, button, getByRole } = await editor({ title: "Dreaming" }, { status: "draft", deleteBy: "host" });
  await user.click(button("Delete"));
  const dialog = getByRole("dialog", { name: "Delete this session?" });
  expect(sent).toEqual([]);
  await user.click([...dialog.querySelectorAll("button")].find((b) => b.type === "submit")!);
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  await user.click(button("Publish to the calendar"));
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  const intents = sent.map((post) => new Set(post.fields.filter(([name]) => name === "intent").map(([, value]) => value)));
  expect(intents).toEqual([new Set(["delete"]), new Set(["publish"])]);
});

test("a question admins hid keeps the answer the session already has", async () => {
  const { posted, queryByLabelText } = await editor(
    { intention: "To rest", experience: ["quiet"], imageKey: "photos/a.jpg" },
    { status: "published", additions: { ...NO_ADDITIONS, hidden: ["intention.label", "experience.label", "photo.label"] } },
  );
  expect(queryByLabelText(/intention/i)).toBeNull();
  expect([posted("intention"), posted("experience"), posted("imageKey")]).toEqual([["To rest"], ["quiet"], ["photos/a.jpg"]]);
});
