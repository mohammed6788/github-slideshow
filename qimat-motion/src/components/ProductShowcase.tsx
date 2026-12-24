import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { FONT } from "../brand/fonts";
import { WEIGHT } from "../brand/tokens";
import { mix, progress } from "../lib/anim";
import type { Box } from "../lib/camera";

/** The product in a floating window while words orbit it: they pass behind the window at the top and in front at the bottom. */
export const ProductShowcase: React.FC<{
  words: string[];
  render: (box: Box) => React.ReactNode;
  box?: Box;
  size?: number;
  /** Turns per second. */
  speed?: number;
}> = ({ words, render, box = { width: 700, height: 1000 }, size = 128, speed = 0.16 }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const brand = useBrand();
  const enter = progress(frame, 0, 24, "out");
  const items = words.map((word, i) => {
    const angle = Math.PI * 2 * (i / words.length + 0.2 + (frame / fps) * speed) + (1 - enter) * 1.6;
    return { word, x: Math.cos(angle) * W * 0.26, depth: Math.sin(angle) };
  });
  const draw = (front: boolean) =>
    items.filter((o) => o.depth > 0 === front).map(({ word, x, depth }) => (
      <div
        key={word}
        dir="rtl"
        lang="ar"
        style={{
          position: "absolute", left: W / 2 + x, top: H * 0.44 + depth * (box.height * 0.5 + size * 0.75), translate: "-50% -50%", whiteSpace: "nowrap",
          scale: mix(0.7, 1.05, (depth + 1) / 2), opacity: enter * mix(0.55, 1, (depth + 1) / 2),
          fontFamily: FONT, fontWeight: WEIGHT.black, fontSize: size, color: front ? brand.silver : brand.sky,
          textShadow: front ? `0 6px 34px ${brand.navy}` : undefined,
        }}
      >
        {word}
      </div>
    ));
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 42%, color-mix(in srgb, ${brand.navy} 86%, ${brand.sky}), ${brand.navy} 62%)`, overflow: "hidden" }}>
      {draw(false)}
      <div
        style={{
          position: "absolute", left: (W - box.width) / 2, top: H * 0.44 - box.height / 2, width: box.width, height: box.height, overflow: "hidden",
          scale: mix(0.86, 1, enter), opacity: enter, boxShadow: "0 50px 120px rgba(0,0,0,.5)",
        }}
      >
        {render(box)}
      </div>
      {draw(true)}
    </AbsoluteFill>
  );
};
