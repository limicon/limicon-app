import { describe, expect, test } from "vitest";

import { cleanEvent, readBrowserEvent, refusedFields } from "./analytics";

const SESSION = "11111111-1111-4111-8111-111111111111";
const post = (event: object) => readBrowserEvent(JSON.stringify(event));

describe("an event from the browser", () => {
  test("keeps what the catalogue names and drops the rest", () => {
    expect(post({ name: "page_viewed", route: "/members/schedule/:sessionId", session: SESSION, props: { width: "small", view: "dreamy", query: "my secret" }, profile_id: "x" }))
      .toEqual({ name: "page_viewed", route: "/members/schedule/:sessionId", sessionId: SESSION, props: { width: "small", view: "dreamy" } });
  });

  test("says which session only on a page about one", () => {
    expect(post({ name: "page_viewed", route: "/members", session: SESSION, props: { width: "large" } })?.sessionId).toBeNull();
  });

  test("is refused when it isn't one a browser may send, or its page or details are unknown", () => {
    for (const event of [
      { name: "signed_in", props: {} },
      { name: "made_up", props: {} },
      { name: "constructor", props: {} },
      { name: "page_viewed", props: { width: "small" } },
      { name: "page_viewed", route: "/members/people/ada", props: { width: "small" } },
      { name: "page_viewed", route: "/admin", props: { width: "small" } },
      { name: "page_viewed", route: "/members", props: { width: "390px" } },
      { name: "experience_chosen", props: { view: "dreamy" } },
    ]) expect(post(event), JSON.stringify(event)).toBeNull();
    expect(readBrowserEvent("not json")).toBeNull();
    expect(readBrowserEvent("null")).toBeNull();
  });
});

test("a refused form's fields are its keys, with added questions counted together", () => {
  const fields = refusedFields({ title: "Add a title.", email: undefined, "3f2a-question": "Answer this." }, { "3f2a-question": "Answer this." });
  expect(fields).toEqual(["title", "added"]);
  expect(cleanEvent("form_rejected", { form: "session", fields })?.props).toEqual({ form: "session", fields });
});
