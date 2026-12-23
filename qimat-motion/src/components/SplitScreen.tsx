import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { TYPE, WEIGHT } from "../brand/tokens";
import { progress } from "../lib/anim";
import type { Box } from "../lib/camera";
import { KineticText } from "../typography/KineticText";

export type Panel = { label?: string; render: (box: Box) => React.ReactNode };

/** Compares two to four fabrics in tall panels that arrive from alternating sides; `focus` widens one of them. */
export const SplitScreen: React.FC<{ panels: Panel[]; delay?: number; stagger?: number; gap?: number; focus?: { index: number; at: number } }> = ({
  panels, delay = 0, stagger = 4, gap = 10, focus,
}) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const brand = useBrand();
  const f = focus ? interpolate(frame, [focus.at, focus.at + 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.76, 0, 0.24, 1) }) : 0;
  const weights = panels.map((_, i) => (focus?.index === i ? 1 + f * 1.5 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const free = W - gap * (panels.length - 1);
  const xs = weights.map((_, i) => weights.slice(0, i).reduce((a, w) => a + (free * w) / total + gap, 0));
  return (
    <AbsoluteFill style={{ backgroundColor: brand.navy }}>
      {panels.map((panel, i) => {
        const w = (free * weights[i]) / total;
        const p = progress(frame, delay + i * stagger, 22, "out");
        return (
          // First panel sits on the right, following Arabic reading order.
          <div key={i} style={{ position: "absolute", right: xs[i], top: 0, width: w, height: H, overflow: "hidden", translate: `0 ${(1 - p) * (i % 2 ? -H : H)}px` }}>
            {panel.render({ width: w, height: H })}
            {panel.label ? (
              <>
                <AbsoluteFill style={{ background: `linear-gradient(transparent 58%, ${brand.navy}e6 88%)` }} />
                <div style={{ position: "absolute", bottom: 440, width: "100%" }}>
                  <KineticText text={panel.label} size={TYPE.subtitle} weight={WEIGHT.bold} delay={delay + 12 + i * stagger} maxWidth={w - 40} />
                </div>
              </>
            ) : null}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
