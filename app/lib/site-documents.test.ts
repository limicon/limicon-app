import { expect, test } from "vitest";

import { policyPath, policySlug } from "./site-documents";

test("policySlug makes an address the table accepts from any title", () => {
  expect(policySlug("Refund & Transfer Policy")).toBe("refund-transfer-policy");
  expect(policySlug("Politique d'accessibilité")).toBe("politique-d-accessibilite");
  expect(policySlug("Refund Policy", 2)).toBe("refund-policy-2");
  for (const title of ["2027 Recording Policy", "???", "政策", "Long ".repeat(24), "x".repeat(120)]) {
    for (const attempt of [1, 2, 100]) expect(policySlug(title, attempt)).toMatch(/^[a-z][a-z0-9-]{0,39}$/);
  }
});

test("policyPath keeps the built-in policies' addresses", () => {
  expect(policyPath("privacy")).toBe("/privacy");
  expect(policyPath("conduct")).toBe("/conduct");
  expect(policyPath("host-guidelines")).toBe("/members/host/guidelines");
  expect(policyPath("refund-policy")).toBe("/policies/refund-policy");
});
