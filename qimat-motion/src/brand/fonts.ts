import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

export const FONT = "Alexandria";

const ARABIC = "U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC";
const LATIN = "U+0000-00FF, U+2000-200B, U+2012-203A, U+20AC, U+2212";

/** Compositions wait for this, so text is always measured with the real font. */
export const fontsReady = Promise.all(
  ["400", "600", "800", "900"].flatMap((weight) =>
    [["arabic", ARABIC], ["latin", LATIN]].map(([subset, unicodeRange]) => loadFont({
      family: FONT,
      url: staticFile(`brand/fonts/alexandria-${subset}-${weight}-normal.woff2`),
      weight,
      unicodeRange,
    })),
  ),
);

/** Largest size up to `size` at which the widest line fits `maxWidth`. */
export const fitSize = (text: string, size: number, weight: number, maxWidth: number) => {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return size;
  ctx.font = `${weight} 100px ${FONT}`;
  const widest = Math.max(...text.split("\n").map((l) => ctx.measureText(l).width), 1);
  return Math.min(size, (maxWidth / widest) * 100);
};
