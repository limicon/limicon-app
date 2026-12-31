import { describe, expect, test } from "vitest";

import { checkApplication, checkStitchfestTimes, lookingForText, STITCH_DESCRIPTION_WORDS, STITCH_TITLE_MAX, withStitchfest } from "./stitchfest";

function formOf(values: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) for (const each of [value].flat()) form.append(name, each);
  return form;
}

const good = { title: " River quilt ", photo: "", description: "A quilt about the river.", lookingFor: ["funding", "other"], lookingForOther: " A venue ", link: "quilt.example.org" };
const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("withStitchfest", () => {
  const stitchfest = { to: "/members/stitchfest" };
  const host = { to: "/members/feedback/host" };
  const adventure = { to: "/members/forms/choose-your-own-adventure" };
  const other = { to: "/members/forms/volunteer" };

  test("goes right under Choose Your Own Adventure", () => {
    expect(withStitchfest([host, adventure, other], stitchfest)).toEqual([host, adventure, stitchfest, other]);
  });

  test("goes last while that form is hidden", () => {
    expect(withStitchfest([host, other], stitchfest)).toEqual([host, other, stitchfest]);
    expect(withStitchfest([], stitchfest)).toEqual([stitchfest]);
  });
});

describe("checkApplication", () => {
  test("tidies a good application, and needs no photo or link", () => {
    expect(checkApplication(formOf(good))).toMatchObject({
      errors: {},
      value: { title: "River quilt", imageKey: null, lookingFor: ["funding", "other"], lookingForOther: "A venue", projectLink: "https://quilt.example.org/" },
    });
    expect(checkApplication(formOf({ ...good, link: "" }))).toMatchObject({ errors: {}, value: { projectLink: null } });
  });

  test("needs a title, a description and at least one thing they're looking for", () => {
    expect(Object.keys(checkApplication(formOf({})).errors).sort()).toEqual(["description", "lookingFor", "title"]);
  });

  test("keeps the title and the description short, counting the description in words", () => {
    expect(checkApplication(formOf({ ...good, title: "x".repeat(STITCH_TITLE_MAX + 1) })).errors).toHaveProperty("title");
    expect(checkApplication(formOf({ ...good, description: words(STITCH_DESCRIPTION_WORDS) })).errors).toEqual({});
    expect(checkApplication(formOf({ ...good, description: words(STITCH_DESCRIPTION_WORDS + 1) })).errors.description).toContain("It has 101");
  });

  test("Other needs its text, which is dropped when Other isn't checked", () => {
    expect(checkApplication(formOf({ ...good, lookingForOther: " " })).errors).toEqual({ lookingForOther: expect.any(String) });
    expect(checkApplication(formOf({ ...good, lookingFor: "funding" })).value.lookingForOther).toBeNull();
  });

  test("refuses a photo that isn't an upload, a link that can't be a web page, and choices it doesn't have", () => {
    expect(checkApplication(formOf({ ...good, photo: "../secret.pdf", link: "javascript:alert(1)" })).errors).toEqual({ photo: expect.any(String), link: expect.any(String) });
    expect(checkApplication(formOf({ ...good, lookingFor: "fame" })).errors).toHaveProperty("lookingFor");
  });

  test("ignores the questions admins hid", () => {
    expect(checkApplication(formOf({ ...good, photo: "bad", link: "bad" }), ["photo", "link"])).toMatchObject({ errors: {}, value: { imageKey: null, projectLink: null } });
  });
});

test("what someone is looking for reads in the form's order, with their own words for Other", () => {
  expect(lookingForText(["other", "collaborators"], "A venue")).toBe("Collaborators, A venue");
});

describe("checkStitchfestTimes", () => {
  const when = { date: "2027-03-20", startTime: "13:00", endTime: "15:00", timeZone: "America/Toronto" };

  test("reads the times in their zone, with or without an end", () => {
    expect(checkStitchfestTimes(formOf(when))).toEqual({ ok: true, value: { startsAt: new Date("2027-03-20T17:00:00Z"), endsAt: new Date("2027-03-20T19:00:00Z"), timeZone: "America/Toronto" } });
    expect(checkStitchfestTimes(formOf({ ...when, endTime: "" }))).toMatchObject({ ok: true, value: { endsAt: null } });
  });

  test("a blank date and times means it isn't set yet", () => {
    expect(checkStitchfestTimes(formOf({ timeZone: "America/Toronto" }))).toEqual({ ok: true, value: { startsAt: null, endsAt: null, timeZone: null } });
  });

  test("says what's missing or impossible", () => {
    const errors = (change: Record<string, string>) => {
      const checked = checkStitchfestTimes(formOf({ ...when, ...change }));
      return checked.ok ? [] : Object.keys(checked.errors);
    };
    expect(errors({ date: "" })).toEqual(["date"]);
    expect(errors({ date: "2027-02-30", startTime: "" })).toEqual(["date", "startTime"]);
    expect(errors({ timeZone: "Mars/Base" })).toEqual(["timeZone"]);
    expect(errors({ endTime: "12:00" })).toEqual(["endTime"]);
    expect(errors({ date: "2027-03-14", startTime: "02:30", endTime: "" })).toEqual(["startTime"]);
  });
});
