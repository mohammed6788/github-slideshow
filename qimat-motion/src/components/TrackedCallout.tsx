import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { FONT } from "../brand/fonts";
import { TYPE, WEIGHT } from "../brand/tokens";
import { progress } from "../lib/anim";
import { type CameraKey, cameraAt, toBox } from "../lib/camera";
import type { MediaAsset } from "../lib/media";

export type Track = { startFrame: number; points: { x: number; y: number }[] };

/** A pointer fixed to a real point on the fabric. Pass the same media, startAt and camera as the footage below it. */
export const TrackedCallout: React.FC<{
  track: Track; media: MediaAsset; startAt: number; camera: CameraKey[]; label: string; delay?: number; offset?: { x: number; y: number };
}> = ({ track, media, startAt, camera, label, delay = 8, offset = { x: 150, y: 330 } }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const brand = useBrand();
  const i = Math.round(startAt * fps) + frame - track.startFrame;
  const point = track.points[Math.max(0, Math.min(track.points.length - 1, i))];
  const gone = progress(i, track.points.length - 9, 8, "in");
  const a = toBox(media, { width, height }, cameraAt(camera, frame), point);
  const line = progress(frame, delay + 5, 14, "inOut");
  const text = progress(frame, delay + 15, 16, "out");
  const dot = progress(frame, delay, 10, "out");
  const b = { x: a.x + offset.x * line, y: a.y + offset.y * line };
  return (
    <AbsoluteFill style={{ opacity: 1 - gone }}>
      <svg width={width} height={height} style={{ position: "absolute" }}>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={brand.silver} strokeWidth={4} />
        <circle cx={a.x} cy={a.y} r={30 * dot} fill="none" stroke={brand.silver} strokeWidth={4} />
        <circle cx={a.x} cy={a.y} r={11 * dot} fill={brand.sky} />
      </svg>
      <div
        dir="rtl"
        lang="ar"
        style={{
          position: "absolute", left: a.x + offset.x, top: a.y + offset.y, translate: "-50% 0", whiteSpace: "nowrap", padding: "14px 40px 22px",
          backgroundColor: brand.navy, color: brand.silver, fontFamily: FONT, fontWeight: WEIGHT.bold, fontSize: TYPE.subtitle, clipPath: `inset(0 ${(1 - text) * 50}% 0 ${(1 - text) * 50}%)`,
        }}
      >
        {label}
      </div>
    </AbsoluteFill>
  );
};
