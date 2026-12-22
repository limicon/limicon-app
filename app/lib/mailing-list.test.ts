import { describe, expect, it } from "vitest";

import { parseSignup } from "./mailing-list";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};

describe("parseSignup", () => {
  it("tidies the address and name, and the name is optional", () => {
    expect(parseSignup(form({ email: " Ada@Example.org ", name: " Ada \n L " }))).toEqual({ ok: true, value: { email: "ada@example.org", name: "Ada L" } });
    expect(parseSignup(form({ email: "ada@example.org" }))).toEqual({ ok: true, value: { email: "ada@example.org", name: null } });
  });

  it("needs a real-looking address", () => {
    expect(parseSignup(form({}))).toEqual({ ok: false, errors: { email: "Enter your email address." } });
    expect(parseSignup(form({ email: "ada" }))).toMatchObject({ ok: false, errors: { email: expect.stringMatching(/such as/) } });
  });

  it("takes names, but not links, since campaigns greet people by name", () => {
    for (const name of ["J.R. Smith", "Dr. Ada", "Zoë O'Neil-Lee", "李小龍", "Ada (she)"]) expect(parseSignup(form({ email: "a@b.co", name })), name).toMatchObject({ ok: true });
    for (const name of ["https://evil.example/claim", "evil.example", "Ada evil.co", "a@evil.example", "//evil", "<b>Ada</b>"]) {
      expect(parseSignup(form({ email: "a@b.co", name })), name).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    }
  });

  it("caps the name", () => {
    expect(parseSignup(form({ email: "a@b.co", name: "x".repeat(101) }))).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
  });
});
