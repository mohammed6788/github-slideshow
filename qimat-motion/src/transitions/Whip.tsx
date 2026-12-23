import React from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { progress } from "../lib/anim";
import { MotionBlur } from "../components/MotionBlur";

/** Whip pan between two shots with speed-true motion blur. The cut is fastest at `at + duration / 2`: sync the whoosh there. */
export const Whip: React.FC<{ at: number; duration?: number; axis?: "x" | "y"; from: React.ReactNode; to: React.ReactNode }> = ({ at, duration = 14, axis = "x", from, to }) => {
  const { width, height } = useVideoConfig();
  const size = axis === "x" ? width : height;
  const pos = (f: number) => {
    const d = size * progress(f, at, duration, "inOut");
    return axis === "x" ? { x: d, y: 0 } : { x: 0, y: -d };
  };
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <MotionBlur position={pos}>
        <AbsoluteFill>{from}</AbsoluteFill>
        <AbsoluteFill style={axis === "x" ? { left: -width } : { top: height }}>{to}</AbsoluteFill>
      </MotionBlur>
    </AbsoluteFill>
  );
};
