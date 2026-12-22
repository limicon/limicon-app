/**
 * Stands in for `cloudflare:workers` in Vitest (`vitest.config.ts` aliases it), so the real root
 * middleware runs in Node. `app/test/app.ts` fills `env` and waits for what `waitUntil` is given.
 */
export const env: Record<string, unknown> = {};

const pending: Promise<unknown>[] = [];

export function waitUntil(work: Promise<unknown>): void {
  pending.push(work);
}

/** Waits for the work requests left running after their responses. */
export async function settled(): Promise<void> {
  while (pending.length) await pending.shift();
}
