import { expect, test } from "vitest";

import { hashSecret, isSecret, newSecret, onAppOrigin, onLiminalOrigin, readCookie, separateLiminalOrigin } from "./liminal-handoff";

test("secrets are random, well formed, and hashed the same way every time", async () => {
  const a = newSecret();
  expect(isSecret(a)).toBe(true);
  expect(newSecret()).not.toBe(a);
  expect(isSecret("short")).toBe(false);
  expect(isSecret(`${a.slice(0, 42)}!`)).toBe(false);
  expect(await hashSecret(a)).toBe(await hashSecret(a));
  expect(await hashSecret(a)).toMatch(/^[0-9a-f]{64}$/);
});

test("there's a sign-in to hand over only once Liminal has its own address", () => {
  const app = "https://limicon.org";
  expect(separateLiminalOrigin("https://limicon.org/liminal", app)).toBeNull();
  expect(separateLiminalOrigin("https://liminalcalendar.com/liminal", app)).toBe("https://liminalcalendar.com");
  expect(onLiminalOrigin("https://liminalcalendar.com/liminal/sign-in", "https://liminalcalendar.com/liminal", app)).toBe(true);
  expect(onLiminalOrigin("https://limicon.org/liminal/sign-in", "https://liminalcalendar.com/liminal", app)).toBe(false);
  expect(onLiminalOrigin("https://limicon.org/liminal/sign-in", "https://limicon.org/liminal", app)).toBe(false);
  expect(onAppOrigin("https://limicon.org/liminal/handoff", app)).toBe(true);
  expect(onAppOrigin("https://evil.example/liminal/handoff", app)).toBe(false);
});

test("reads one cookie by its exact name", () => {
  expect(readCookie("a=1; liminal_handoff=x%2Dy; b=2", "liminal_handoff")).toBe("x-y");
  expect(readCookie("xliminal_handoff=1", "liminal_handoff")).toBeNull();
  expect(readCookie(null, "liminal_handoff")).toBeNull();
});
