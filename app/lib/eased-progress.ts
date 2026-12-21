/**
 * How full to draw a progress bar for work that can't say how far along it is, such as matching on
 * the Matches tab. The bar moves quickly at first and slows as it goes, about three quarters of the way at
 * `typicalMs` and never past `ceiling`, so it keeps moving on a slow run without claiming to be
 * done. The caller fills it to 100% when the work finishes.
 */
export function easedProgress(elapsedMs: number, typicalMs: number, ceiling = 90): number {
  if (elapsedMs <= 0) return 0;
  return ceiling * (1 - Math.exp((-1.8 * elapsedMs) / typicalMs));
}
