import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { EaseName } from "../brand/tokens";
import { progress } from "../lib/anim";

export type MaskShape = "slash" | "strips" | "iris";

/** Reveals its children through a moving cut: a tailor's slash, hanging fabric strips, or an opening circle. */
export const MaskReveal: React.FC<{
  shape?: MaskShape;
  delay?: number;
  duration?: number;
  ease?: EaseName;
  strips?: number;
  children: React.ReactNode;
}> = ({ shape = "slash", delay = 0, duration = 22, ease = "inOut", strips = 6, children }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const p = progress(frame, delay, duration, ease);
  let path = "";
  if (shape === "slash") {
    const lean = W * 0.55;
    const x = -lean + (W + lean * 2) * p;
    path = `M ${-lean} 0 L ${x + lean / 2} 0 L ${x - lean / 2} ${H} L ${-lean} ${H} Z`;
  } else if (shape === "iris") {
    const r = Math.max(0.01, (Math.hypot(W, H) / 2) * p);
    path = `M ${W / 2 - r} ${H / 2} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
  } else {
    const w = W / strips;
    const each = duration * 0.6;
    for (let i = 0; i < strips; i++) {
      const q = progress(frame, delay + ((duration - each) * i) / Math.max(1, strips - 1), each, ease);
      const h = H * q;
      const y = i % 2 ? H - h : 0;
      path += `M ${i * w - 0.5} ${y} h ${w + 1} v ${h} h ${-w - 1} Z `;
    }
  }
  return <AbsoluteFill style={{ clipPath: p >= 1 ? undefined : `path("${path}")` }}>{children}</AbsoluteFill>;
};
