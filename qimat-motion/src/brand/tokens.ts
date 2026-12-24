import { Easing } from "remotion";

/** Navy and sky are sampled from the original logo file, so the logo's own background blends in. */
export const defaultColors = {
  navy: "#011D45",
  silver: "#DDE2E8",
  sky: "#45D2F0",
};
export type BrandColors = typeof defaultColors;

export const FORMAT = { width: 1080, height: 1920, fps: 30 } as const;

/** Areas covered by the Reels / TikTok interface. Text stays inside. */
export const SAFE = { top: 220, bottom: 400, side: 76 } as const;

/** Text sizes in px at 1080 wide. */
export const TYPE = { hero: 190, title: 128, subtitle: 72, label: 44 } as const;

export const WEIGHT = { regular: 400, semi: 600, bold: 800, black: 900 } as const;

export const EASE = {
  out: Easing.bezier(0.16, 1, 0.3, 1),
  inOut: Easing.bezier(0.76, 0, 0.24, 1),
  in: Easing.bezier(0.7, 0, 0.84, 0),
  linear: Easing.linear,
} as const;
export type EaseName = keyof typeof EASE;

export const BRAND = { name: "قمة الشياكة", tagline: "مصدر الأناقة", logo: "brand/logo.jpg" } as const;
