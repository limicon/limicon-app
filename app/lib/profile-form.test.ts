import { describe, expect, test } from "vitest";

import { countWords, parseProfileForm, splitKeywords } from "./profile-form";

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}

describe("splitKeywords", () => {
  test("splits on commas and drops blanks and repeats, keeping the first spelling", () => {
    expect(splitKeywords(["Permaculture", "deep  listening, permaculture,, #Facilitation "])).toEqual([
      "Permaculture",
      "deep listening",
      "Facilitation",
    ]);
  });
});

describe("parseProfileForm", () => {
  test("reads a full profile", () => {
    const { edit, errors } = parseProfileForm(form([
      ["firstName", " Ada "], ["lastName", "Lovelace"], ["headline", "Weaving  numbers"], ["location", ""],
      ["bio", "  I wrote the first program.  \r\n\r\n\r\n\r\nAnd notes on the engine. \n"],
      ["businessName", "Engines Ltd"], ["title", "Analyst"], ["title", ""], ["title", "Writer"],
      ["showEmail", "on"], ["showRsvps", "on"], ["showActivity", "on"], ["allowMessages", "on"],
      ["musicKey", "music/3f2a1b4c-0000-4000-8000-000000000001.mp3"],
      ["linkPlatform", "website"], ["linkValue", "ada.example"],
      ["linkPlatform", "instagram"], ["linkValue", ""],
      ["skill", "Maths"], ["skillDraft", "poetry, maths"], ["interest", "Looms"], ["interestDraft", ""],
      ["projectKeywords", "engine, notes"], ["projectDescription", "The first program."],
      ["projectKeywords", ""], ["projectDescription", ""],
    ]));
    expect(errors).toEqual({});
    expect(edit).toEqual({
      firstName: "Ada", lastName: "Lovelace", avatarKey: null, headline: "Weaving numbers",
      bio: "I wrote the first program.\n\nAnd notes on the engine.", location: null,
      businessName: "Engines Ltd", titles: ["Analyst", "Writer"], showEmail: true, showRsvps: true, showActivity: true,
      musicKey: "music/3f2a1b4c-0000-4000-8000-000000000001.mp3", background: null,
      links: [{ platform: "website", value: "ada.example" }],
      skills: ["Maths", "poetry"], interests: ["Looms"],
      projects: [{ keywords: "engine, notes", description: "The first program.", link: null }],
    });
  });

  test("leaves RSVPs off the profile unless the box is ticked", () => {
    expect(parseProfileForm(form([["firstName", "Ada"]])).edit.showRsvps).toBe(false);
  });

  test("marks each problem beside its field", () => {
    const { errors } = parseProfileForm(form([
      ["firstName", ""], ["avatarKey", "../secret.png"], ["musicKey", "voice/3f2a1b4c-0000-4000-8000-000000000001.mp3"],
      ["linkPlatform", "linkedin"], ["linkValue", "https://evil.example/ada"],
      ["linkPlatform", "website"], ["linkValue", "javascript:alert(1)"],
      ["projectKeywords", ""], ["projectDescription", "No keywords"],
      ["skillDraft", "x".repeat(41)], ["backgroundKind", "photo"],
    ]));
    expect(Object.keys(errors).sort()).toEqual(["avatarKey", "background", "firstName", "link-0", "link-1", "musicKey", "project-0", "skills"]);
  });

  test("allows at most ten links", () => {
    const entries: [string, string][] = [["firstName", "Ada"]];
    for (let i = 0; i < 11; i++) entries.push(["linkPlatform", "website"], ["linkValue", `site${i}.example`]);
    expect(parseProfileForm(form(entries)).errors.links).toBe("Add up to 10 links.");
  });

  test("takes a full web address for a project's link, and nothing else", () => {
    const project = (link: string) => parseProfileForm(form([["firstName", "Ada"], ["projectKeywords", "Looms"], ["projectDescription", ""], ["projectLink", link]]));
    expect(project("looms.example/plans").edit.projects).toEqual([{ keywords: "Looms", description: "", link: "looms.example/plans" }]);
    expect(project("looms.example/plans").errors).toEqual({});
    expect(project("").edit.projects[0]!.link).toBeNull();
    expect(project("javascript:alert(1)").errors["project-0"]).toMatch(/full web address/);
    // A page from before projects had links posts without the field.
    expect(parseProfileForm(form([["firstName", "Ada"], ["projectKeywords", "Looms"]])).edit.projects[0]!.link).toBeNull();
  });

  test("leaves a blank bio out, and allows up to 1,000 words", () => {
    expect(parseProfileForm(form([["firstName", "Ada"], ["bio", " \n "]])).edit.bio).toBeNull();
    expect(parseProfileForm(form([["firstName", "Ada"], ["bio", "word ".repeat(1000)]])).errors.bio).toBeUndefined();
    expect(parseProfileForm(form([["firstName", "Ada"], ["bio", "word ".repeat(1001)]])).errors.bio).toBe("Your bio can be up to 1,000 words.");
  });
});

describe("countWords", () => {
  test("counts words across spaces and line breaks", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  One two\n\nthree  ")).toBe(3);
  });
});
