import { expect, test } from "vitest";

import { checkRegistrationWording, fillIn, ORIGINAL_WORDING, PREVIEW_STEPS, REGISTRATION_TEXTS, registrationWording, textsOn } from "./registration-wording";

test("every text has a key of its own and shows on a version its step has", () => {
  const all = Object.values(REGISTRATION_TEXTS).flat();
  expect(new Set(all.map((item) => item.key)).size).toBe(all.length);
  for (const step of PREVIEW_STEPS) {
    const versions = step.versions.map(([id]) => id as string);
    for (const item of textsOn(step.id)) {
      expect(item.text, `${step.id}: ${item.key}`).toBeTruthy();
      for (const on of item.on ?? []) expect(versions, item.key).toContain(on);
    }
  }
});

test("a saved blank takes off an optional text, and never a needed one", () => {
  const wording = registrationWording({ "thanks.onward": "", "thanks.title": " ", "details.signIn": "Send it", gone: "x" });
  expect(wording["thanks.onward"]).toBe("");
  expect(wording["thanks.title"]).toBe(ORIGINAL_WORDING["thanks.title"]);
  expect(wording["details.signIn"]).toBe("Send it");
  expect(wording).not.toHaveProperty("gone");
});

test("saving keeps what changed, puts back originals and refuses mistakes", () => {
  expect(checkRegistrationWording([["thanks.title", " Hooray!\r\nYes "], ["continue", ORIGINAL_WORDING.continue!], ["thanks.onward", ""], ["other", "x"]])).toEqual({
    ok: true,
    texts: { "thanks.title": "Hooray!\nYes", "thanks.onward": "" },
    originals: ["continue"],
  });
  const wrong = checkRegistrationWording([["thanks.title", " "], ["continue", "Go, {email}"], ["details.intro", "x".repeat(2001)]]);
  expect(wrong.ok === false && Object.keys(wrong.errors)).toEqual(["thanks.title", "continue", "details.intro"]);
});

test("fills in only the words it knows", () => {
  expect(fillIn("{edition} and {toString}", { edition: "Limicon $& 2027" })).toBe("Limicon $& 2027 and {toString}");
});
