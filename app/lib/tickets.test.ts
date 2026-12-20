import { describe, expect, it } from "vitest";

import { ticketLabel } from "./tickets";

describe("ticketLabel", () => {
  it("adds ticket to a tier's name", () => {
    expect(ticketLabel("Supporter")).toBe("Supporter ticket");
  });

  it("doesn't double a name that already ends in ticket", () => {
    expect(ticketLabel("Test ticket")).toBe("Test ticket");
    expect(ticketLabel("Sliding Scale Ticket ")).toBe("Sliding Scale Ticket");
  });

  it("only looks at the whole last word", () => {
    expect(ticketLabel("Biticket")).toBe("Biticket ticket");
  });
});
