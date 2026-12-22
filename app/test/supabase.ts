import { vi } from "vitest";

import type { Person } from "./factories";

/**
 * A stand-in for Supabase's sign-in client. Requests come from `viewer`. Each method the app calls is
 * a mock that succeeds, for a test to check or to make fail.
 */
export function fakeSupabase() {
  const fake = {
    viewer: null as Person | null,
    getClaims: vi.fn(async () => ({
      data: fake.viewer ? { claims: { sub: fake.viewer.id, email: fake.viewer.email, session_id: fake.viewer.sessionId } } : null,
      error: null,
    })),
    signInWithOtp: vi.fn(async (_: unknown): Promise<{ error: unknown }> => ({ error: null })),
    signInWithOAuth: vi.fn(async (_: unknown): Promise<{ data: { url: string | null }; error: unknown }> => ({ data: { url: "https://accounts.google.com/start" }, error: null })),
    verifyOtp: vi.fn(async (_: unknown): Promise<{ data: { user: { id: string } | null }; error: unknown }> => ({ data: { user: null }, error: null })),
    exchangeCodeForSession: vi.fn(async (_: unknown): Promise<{ data: { user: { id: string } | null }; error: unknown }> => ({ data: { user: null }, error: null })),
    signOut: vi.fn(async (_?: unknown) => ({ error: null })),
    get client() {
      const { getClaims, signInWithOtp, signInWithOAuth, verifyOtp, exchangeCodeForSession, signOut } = fake;
      return { auth: { getClaims, signInWithOtp, signInWithOAuth, verifyOtp, exchangeCodeForSession, signOut } };
    },
  };
  return fake;
}

export type FakeAuth = ReturnType<typeof fakeSupabase>;
