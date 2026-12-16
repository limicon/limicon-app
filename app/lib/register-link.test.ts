import { describe, expect, it } from "vitest";

import { isRegisterLink } from "./register-link";

const origin = "https://limicon.org";

describe("isRegisterLink", () => {
  it("matches this site's /tickets, relative or full", () => {
    expect(isRegisterLink("/tickets", origin)).toBe(true);
    expect(isRegisterLink("https://limicon.org/tickets/", origin)).toBe(true);
  });

  it("leaves other pages, later steps and other sites alone", () => {
    expect(isRegisterLink("/faq", origin)).toBe(false);
    expect(isRegisterLink("/tickets?step=contact#ticket", origin)).toBe(false);
    expect(isRegisterLink("https://example.com/tickets", origin)).toBe(false);
    expect(isRegisterLink("mailto:team@limicon.org", origin)).toBe(false);
  });
});
