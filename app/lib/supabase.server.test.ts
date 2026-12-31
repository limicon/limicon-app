import { afterEach, expect, test, vi } from "vitest";

import { createSupabaseClient } from "./supabase.server";

afterEach(() => vi.unstubAllGlobals());

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The cookies signing in at `address` sets, with Supabase answering a session. */
async function cookiesAt(address: string) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  vi.stubGlobal("fetch", async () => Response.json({
    access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "u", exp: expires })}.c2ln`,
    refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: expires, user: { id: "u" },
  }));
  const headers = new Headers();
  const client = createSupabaseClient(new Request(address), headers, { url: "http://supabase.test", publishableKey: "k" });
  const { error } = await client.auth.verifyOtp({ token_hash: "t", type: "email" });
  expect(error).toBeNull();
  // The client saves the session just after it answers.
  await vi.waitFor(() => expect(headers.getSetCookie().length).toBeGreaterThan(0));
  return headers.getSetCookie();
}

test("the session cookie is out of page scripts' reach, and sent only over https on the hosted app", async () => {
  for (const cookie of await cookiesAt("https://limicon.example/sign-in")) expect(cookie).toMatch(/(?=.*; HttpOnly)(?=.*; Secure)(?=.*; SameSite=Lax)/i);
  for (const cookie of await cookiesAt("http://localhost:5173/sign-in")) {
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).not.toMatch(/; Secure/i);
  }
});
