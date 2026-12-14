/**
 * The admin console's own colors: burnt orange as its main color with blue highlights, the
 * Members area's teal and orange turned around, so admins always know which side they're on.
 * They are the same for every admin and don't follow the site theme admins pick for the public
 * site and the Members area. The console still uses the theme's fonts.
 *
 * They set the same two color families the site theme moves (app/app.css): `brand` becomes
 * burnt orange and `warm`, the accent, becomes blue. Set on the console's outermost element,
 * they recolor everything inside it, while the page editor's preview sets the site theme on
 * itself again.
 */

export const ADMIN_COLORS = {
  brandHue: 56,
  brandChroma: 0.12,
  warmHue: 250,
  warmChroma: 0.05,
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
