import React from "react";
import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { progress } from "../lib/anim";

/**
 * A soft band of neutral white light crossing the frame. Neutral light lifts brightness only, so the fabric keeps its colour.
 * `maskSrc` limits the light to the bright parts of an image (used to glint only on the silver of the logo).
 */
export const LightSweep: React.FC<{ delay?: number; duration?: number; strength?: number; width?: number; maskSrc?: string }> = ({
  delay = 0, duration = 30, strength = 0.35, width = 26, maskSrc,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = progress(frame, delay, duration, "inOut");
  if (frame < delay || p >= 1 || fps === 0) return null;
  const c = -width + (100 + width * 2) * p;
  const mask = maskSrc
    ? { maskImage: `url(${staticFile(maskSrc)})`, maskSize: "100% 100%", maskMode: "luminance" as const }
    : {};
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(108deg, rgba(255,255,255,0) ${c - width}%, rgba(255,255,255,${strength}) ${c}%, rgba(255,255,255,0) ${c + width}%)`,
        mixBlendMode: maskSrc ? "normal" : "soft-light",
        ...mask,
      }}
    />
  );
};
