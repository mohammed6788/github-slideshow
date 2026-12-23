import React, { useId } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";

/**
 * Moves its children and blurs them along the direction of travel, in proportion to the real speed.
 * A still picture stays perfectly sharp.
 */
export const MotionBlur: React.FC<{
  position: (frame: number) => { x: number; y: number };
  /** 0.5 = 180 degree shutter, the film standard. */
  shutter?: number;
  max?: number;
  children: React.ReactNode;
}> = ({ position, shutter = 0.5, max = 70, children }) => {
  const frame = useCurrentFrame();
  const id = `mb-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const p = position(frame);
  const a = position(frame - 0.5);
  const b = position(frame + 0.5);
  // A shutter streak of length L looks like a Gaussian of L / sqrt(12).
  const blur = (v: number) => Math.min(max, (Math.abs(v) * shutter) / 3.46);
  const bx = blur(b.x - a.x);
  const by = blur(b.y - a.y);
  const active = bx > 0.6 || by > 0.6;
  return (
    <AbsoluteFill style={{ translate: `${p.x}px ${p.y}px`, filter: active ? `url(#${id})` : undefined }}>
      {active ? (
        <svg width="0" height="0" style={{ position: "absolute" }}>
          <filter id={id} x="-15%" y="-15%" width="130%" height="130%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={`${bx} ${by}`} edgeMode="duplicate" />
          </filter>
        </svg>
      ) : null}
      {children}
    </AbsoluteFill>
  );
};
