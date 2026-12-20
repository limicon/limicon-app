/**
 * The admin console's own colors: the Members area's turned around, so admins always know which
 * side they're on. Members get the Limicon knot's deep teal and blue with its amber gold as the
 * accent; the console gets that amber gold as its main color with the knot's teal blue as the
 * accent. They are the same for every admin and don't follow the site theme admins pick for the
 * public site and the Members area. The console still uses the theme's fonts.
 *
 * They set the same two color families the site theme moves (app/app.css): `brand` becomes amber
 * gold and `warm`, the accent, becomes teal blue. Set on the console's outermost element, they
 * recolor everything inside it, while the page editor's preview sets the site theme on itself
 * again.
 */

export const ADMIN_COLORS = {
  brandHue: 67,
  brandChroma: 0.115,
  warmHue: 230,
  warmChroma: 0.045,
} as const;

/** The CSS custom properties for the console's outermost element. */
export function adminColorVars(): Record<string, string> {
  return {
    "--brand-hue": ADMIN_COLORS.brandHue.toFixed(2),
    "--brand-chroma": ADMIN_COLORS.brandChroma.toFixed(4),
    "--warm-hue": ADMIN_COLORS.warmHue.toFixed(2),
    "--warm-chroma": ADMIN_COLORS.warmChroma.toFixed(4),
  };
}
