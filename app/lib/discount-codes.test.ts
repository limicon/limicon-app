import { describe, expect, test } from "vitest";

import { checkDiscountCodeForm, discountedPrice, normalizeCode } from "./discount-codes";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("discountedPrice", () => {
  test("takes off a percentage or an amount, never below zero", () => {
    expect(discountedPrice(5000, null)).toBe(5000);
    expect(discountedPrice(5000, { kind: "percent", value: 50 })).toBe(2500);
    expect(discountedPrice(2500, { kind: "percent", value: 33 })).toBe(1675);
    expect(discountedPrice(5000, { kind: "percent", value: 100 })).toBe(0);
    expect(discountedPrice(5000, { kind: "amount", value: 1050 })).toBe(3950);
    expect(discountedPrice(2500, { kind: "amount", value: 5000 })).toBe(0);
  });

  test("is free when less than Stripe can charge is left", () => {
    expect(discountedPrice(2500, { kind: "amount", value: 2450 })).toBe(50);
    expect(discountedPrice(2500, { kind: "amount", value: 2451 })).toBe(0);
  });
});

describe("checkDiscountCodeForm", () => {
  test("reads 50 and % as half off, with no limit unless its box is ticked", () => {
    expect(checkDiscountCodeForm(form({ code: " spring-27 ", amount: "50", kind: "percent", maxUses: "3" }))).toEqual({
      ok: true,
      values: { code: "SPRING-27", kind: "percent", value: 50, maxUses: null },
    });
  });

  test("reads $ as dollars, and the number of uses when its box is ticked", () => {
    expect(checkDiscountCodeForm(form({ code: "TENOFF", amount: "10.50", kind: "amount", limited: "on", maxUses: "3" }))).toEqual({
      ok: true,
      values: { code: "TENOFF", kind: "amount", value: 1050, maxUses: 3 },
    });
  });

  test("refuses missing or impossible values, and keeps what was entered", () => {
    const result = checkDiscountCodeForm(form({ code: "half off", amount: "150", kind: "percent", limited: "on", maxUses: "" }));
    expect(result).toMatchObject({ ok: false, input: { code: "half off", amount: "150", kind: "percent", limited: true } });
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["amount", "code", "maxUses"]);

    for (const [amount, kind] of [["0", "percent"], ["12.5", "percent"], ["", "amount"], ["0", "amount"], ["-5", "amount"]] as const) {
      expect(checkDiscountCodeForm(form({ code: "OK", amount, kind })), `${amount} ${kind}`).toMatchObject({ ok: false, errors: { amount: expect.any(String) } });
    }
    for (const maxUses of ["0", "1.5", "lots"]) {
      expect(checkDiscountCodeForm(form({ code: "OK", amount: "5", kind: "amount", limited: "on", maxUses })).ok, maxUses).toBe(false);
    }
  });
});

test("normalizeCode ignores case and the spaces around a code", () => {
  expect(normalizeCode("  half-Off ")).toBe("HALF-OFF");
  expect(normalizeCode(null)).toBe("");
});
