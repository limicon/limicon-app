// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { NO_ADDITIONS, type AddedSection, type FormAdditions } from "~/lib/form-builder";
import { wordingFor } from "~/lib/form-wording";
import { show } from "../test/dom";
import { IncidentForm } from "./incident-form";

type Props = Parameters<typeof IncidentForm>[0];
const form = (props: Partial<Props> = {}) => show(
  <IncidentForm wording={wordingFor("incident", null)} additions={NO_ADDITIONS} conduct={null} conductUpdated={null} email="ada@x.org" zone="UTC" today="2030-01-01" errors={{}} {...props} />,
);
type Page = Awaited<ReturnType<typeof form>>;
const posted = (page: Page, name: string) => new FormData(page.container.querySelector("form")!).getAll(name);
const field = <T extends HTMLElement = HTMLInputElement>(page: Page, selector: string) => page.container.querySelector<T>(selector)!;

test("a phone number is asked for only by someone who'd like a call", async () => {
  const page = await form();
  expect(field(page, "[name=phone]")).toBeNull();
  await page.user.click(field(page, "[name=contactBy][value=phone]"));
  expect(field(page, "[name=phone]")).not.toBeNull();
  await page.user.click(field(page, "[name=contactBy][value=email]"));
  expect(field(page, "[name=phone]")).toBeNull();
});

test("writing in an Other box chooses Other, so what's written isn't left out", async () => {
  const page = await form();
  await page.user.type(field(page, "[name=placeOther]"), "The garden");
  expect(posted(page, "place")).toEqual(["other"]);
  await page.user.type(field(page, "[name=typesOther]"), "Noise");
  expect(posted(page, "typesOtherOn")).toEqual(["on"]);
});

test("a refused report puts the focus on what's wrong, and ties each problem to its question", async () => {
  const page = await form({ errors: { description: "Tell us what happened." } });
  expect(document.activeElement).toBe(page.getByRole("alert"));
  const description = field<HTMLTextAreaElement>(page, "#description");
  expect(description.getAttribute("aria-invalid")).toBe("true");
  expect(description.getAttribute("aria-describedby")).toContain(page.getByText("Tell us what happened.").id);
});

test("the console's preview can't send a report", async () => {
  const page = await form({ preview: true });
  await page.user.click(page.getByRole("button", { name: "Send report" }));
  field<HTMLFormElement>(page, "form").requestSubmit();
  await vi.waitFor(() => expect(page.sent).toEqual([]));
});

test("a section admins added shows once its answer is chosen, isn't sent while hidden, and keeps what was typed", async () => {
  const section: AddedSection = {
    id: "care", heading: "Aftercare", intro: "", showIf: { field: "contactBy", values: ["phone"] },
    questions: [{ id: "when", kind: "short", label: "When can we call?", help: "", required: false, options: [] }],
  };
  const additions: FormAdditions = { ...NO_ADDITIONS, slots: { followUp: { questions: [], sections: [section] } } };
  const page = await form({ additions });
  const { user, queryByRole, getByRole } = page;
  expect(queryByRole("group", { name: "Aftercare" })).toBeNull();
  await user.click(field(page, "[name=contactBy][value=phone]"));
  const answer = getByRole("textbox", { name: "When can we call?" }) as HTMLInputElement;
  await user.type(answer, "Evenings");
  expect(answer.closest("fieldset")!.disabled).toBe(false);
  await user.click(field(page, "[name=contactBy][value=email]"));
  // A disabled fieldset's answers aren't posted.
  expect(answer.closest("fieldset")!.disabled).toBe(true);
  await user.click(field(page, "[name=contactBy][value=phone]"));
  expect(answer.closest("fieldset")!.disabled).toBe(false);
  expect(posted(page, "added.when")).toEqual(["Evenings"]);
});
