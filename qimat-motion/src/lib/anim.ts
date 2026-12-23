import { interpolate } from "remotion";
import { EASE, type EaseName } from "../brand/tokens";

/** 0 to 1 between `start` and `start + duration`, clamped and eased. */
export const progress = (frame: number, start: number, duration: number, ease: EaseName = "out") =>
  interpolate(frame, [start, start + Math.max(1, duration)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE[ease],
  });

export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
