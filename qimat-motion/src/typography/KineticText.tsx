import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { fitSize, FONT } from "../brand/fonts";
import { FORMAT, SAFE, TYPE, WEIGHT } from "../brand/tokens";
import { progress } from "../lib/anim";
import { splitArabicLetters } from "../lib/arabic";

export type TextMotion = "rise" | "slam" | "letters";

export type KineticTextProps = {
  /** Use \n for a new line. */
  text: string;
  motion?: TextMotion;
  size?: number;
  weight?: number;
  color?: string;
  /** Word to paint in the accent colour. */
  accent?: string;
  delay?: number;
  /** Frames between one word (or letter) and the next. */
  stagger?: number;
  duration?: number;
  /** Frame the text leaves. Omit to keep it on screen. */
  exitAt?: number;
  align?: "right" | "center" | "left";
  shadow?: boolean;
  /** Text shrinks to fit this width, so it can never run off the screen. */
  maxWidth?: number;
};

/** Arabic-first animated text: words travel through a mask, land with weight, or assemble letter by letter while staying joined. */
export const KineticText: React.FC<KineticTextProps> = ({
  text, motion = "rise", size: wanted = TYPE.title, weight = WEIGHT.black, color, accent, delay = 0, stagger = 4, duration = 18, exitAt, align = "center", shadow = true, maxWidth = FORMAT.width - SAFE.side * 2,
}) => {
  const frame = useCurrentFrame();
  const brand = useBrand();
  const out = exitAt === undefined ? 0 : progress(frame, exitAt, 9, "in");
  const size = fitSize(text, wanted, weight, maxWidth);
  let index = 0;
  return (
    <div
      dir="rtl"
      lang="ar"
      style={{
        fontFamily: FONT, fontSize: size, fontWeight: weight, lineHeight: 1.36, color: color ?? brand.silver, textAlign: align,
        textShadow: shadow ? `0 ${size * 0.03}px ${size * 0.22}px ${brand.navy}` : undefined,
      }}
    >
      {text.split("\n").map((line, l) => (
        <div key={l} style={{ whiteSpace: "nowrap" }}>
          {line.split(" ").map((word, w) => {
            const tint = accent && word === accent ? brand.sky : undefined;
            const units = motion === "letters" ? splitArabicLetters(word) : [word];
            return (
              <React.Fragment key={w}>
                {w > 0 ? " " : null}
                <span style={{ display: "inline-block", whiteSpace: "nowrap", color: tint, clipPath: motion === "rise" ? "inset(-0.1em -0.4em -0.3em)" : undefined }}>
                  {units.map((u, k) => {
                    const p = progress(frame, delay + index++ * stagger, duration, "out");
                    const style: React.CSSProperties =
                      motion === "rise"
                        ? { translate: `0 ${(1 - p) * 150 - out * 150}%` }
                        : motion === "slam"
                          ? { scale: interpolate(p, [0, 1], [2.4, 1]), opacity: Math.min(1, p * 2.2) * (1 - out), filter: p < 0.9 ? `blur(${(1 - p) * 14}px)` : undefined }
                          : { translate: `0 ${(1 - p) * (k % 2 ? 70 : -70)}%`, opacity: Math.min(1, p * 1.6) * (1 - out) };
                    return <span key={k} style={{ display: "inline-block", ...style }}>{u}</span>;
                  })}
                </span>
              </React.Fragment>
            );
          })}
        </div>
      ))}
    </div>
  );
};
