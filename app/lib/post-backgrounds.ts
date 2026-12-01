import type { CSSProperties } from "react";

/**
 * Colors and patterns a short Community post can sit on, as on Facebook. All are drawn in CSS.
 * Every color in one contrasts at least 4.5:1 with its text (post-backgrounds.test.ts). Posts
 * store the key, so keep a key once it's been used.
 */
export type PostBackground = { key: string; label: string; text: string; colors: string[]; style: CSSProperties };

const LIGHT = "#FFFFFF";
const DARK = "#15383F";

const background = (key: string, label: string, text: string, colors: string[], style: CSSProperties): PostBackground => ({
  key,
  label,
  text,
  colors,
  style: { ...style, color: text },
});

const gradient = (...colors: string[]) => ({ backgroundImage: `linear-gradient(135deg, ${colors.join(", ")})` });

export const POST_BACKGROUNDS: PostBackground[] = [
  background("teal", "Teal", LIGHT, ["#15383F"], { backgroundColor: "#15383F" }),
  background("sand", "Sand", DARK, ["#F3E6D7"], { backgroundColor: "#F3E6D7" }),
  background("sunset", "Sunset", LIGHT, ["#8E2A6B", "#B3361E"], gradient("#8E2A6B", "#B3361E")),
  background("ocean", "Ocean", LIGHT, ["#0B4F8A", "#0F6B6B"], gradient("#0B4F8A", "#0F6B6B")),
  background("forest", "Forest", LIGHT, ["#1B4D2B", "#4A6B1E"], gradient("#1B4D2B", "#4A6B1E")),
  background("twilight", "Twilight", LIGHT, ["#2B1B5E", "#6B2F8A"], gradient("#2B1B5E", "#6B2F8A")),
  background("blossom", "Blossom", DARK, ["#FBD3E0", "#D9D2F5"], gradient("#FBD3E0", "#D9D2F5")),
  background("dots", "Dots", DARK, ["#FFE9A8", "#FFD56B"], {
    backgroundColor: "#FFE9A8",
    backgroundImage: "radial-gradient(#FFD56B 22%, transparent 23%)",
    backgroundSize: "28px 28px",
  }),
  background("stripes", "Stripes", DARK, ["#CDEBE3", "#B5DED9"], {
    backgroundImage: "repeating-linear-gradient(45deg, #CDEBE3 0 18px, #B5DED9 18px 36px)",
  }),
  background("checks", "Checks", LIGHT, ["#1F4E79", "#2A5F8F"], {
    backgroundColor: "#1F4E79",
    backgroundImage: "repeating-conic-gradient(#2A5F8F 0 25%, transparent 0 50%)",
    backgroundSize: "48px 48px",
  }),
  background("rays", "Rays", DARK, ["#FFD9C2", "#FFC7A3"], {
    backgroundImage: "repeating-conic-gradient(from 0deg at 50% 100%, #FFD9C2 0 10deg, #FFC7A3 10deg 20deg)",
  }),
  background("stars", "Night sky", LIGHT, ["#101B3D", "#4A5A8C"], {
    backgroundColor: "#101B3D",
    backgroundImage: "radial-gradient(#4A5A8C 1.5px, transparent 2px), radial-gradient(#4A5A8C 1px, transparent 1.5px)",
    backgroundSize: "60px 60px, 34px 34px",
    backgroundPosition: "0 0, 17px 23px",
  }),
];

export const findBackground = (key: unknown) => POST_BACKGROUNDS.find((b) => b.key === key) ?? null;

export const BACKGROUND_TEXT_MAX = 250;
const BACKGROUND_LINES_MAX = 8;

/** Whether a post's plain text is short enough to show large on a background. */
export const fitsBackground = (body: string) => [...body].length <= BACKGROUND_TEXT_MAX && body.split("\n").length <= BACKGROUND_LINES_MAX;

/** The background to save: none for a post with a photo, or one too long for it. */
export function checkBackground(value: unknown, post: { body: string; hasPhoto: boolean }): string | null {
  return !post.hasPhoto && fitsBackground(post.body) ? (findBackground(value)?.key ?? null) : null;
}
