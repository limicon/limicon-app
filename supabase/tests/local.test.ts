import { describe, expect, test } from "vitest";

import { assertLocalSupabase } from "../local";

const LOCAL = "http://127.0.0.1:54371";
/** The shape of the app's header (app/lib/security-headers.ts). */
const csp = (supabaseUrl?: string) =>
  `default-src 'self'; form-action 'self'${supabaseUrl ? ` ${supabaseUrl} https://accounts.google.com` : ""}; frame-ancestors 'none'`;

describe("assertLocalSupabase", () => {
  test("allows an app that uses the local Supabase", () => {
    expect(() => assertLocalSupabase(csp(LOCAL), LOCAL)).not.toThrow();
  });

  test("refuses an app that uses a hosted Supabase", () => {
    expect(() => assertLocalSupabase(csp("https://abc.supabase.co"), LOCAL)).toThrow(/Refusing to run.*abc\.supabase\.co/);
  });

  test("refuses an app on another local port, such as another project's", () => {
    expect(() => assertLocalSupabase(csp("http://127.0.0.1:54321"), LOCAL)).toThrow(/Refusing to run/);
  });

  test("refuses when the app doesn't say which Supabase it uses", () => {
    expect(() => assertLocalSupabase(null, LOCAL)).toThrow(/none found/);
    expect(() => assertLocalSupabase(csp(), LOCAL)).toThrow(/Refusing to run/);
  });
});
