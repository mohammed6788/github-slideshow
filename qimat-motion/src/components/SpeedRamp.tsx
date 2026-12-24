import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { type CameraKey, cameraAt, layout } from "../lib/camera";
import { assertSingleShot, type MediaAsset } from "../lib/media";
import { rampedFrame, type SpeedKey } from "../lib/speed";

/** Footage whose speed changes smoothly. Always muted: ramping would distort speech. */
export const SpeedRamp: React.FC<{ media: MediaAsset; startAt: number; speed: SpeedKey[]; camera: CameraKey[] }> = ({ media, startAt, speed, camera }) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  assertSingleShot(media, startAt, startAt + rampedFrame(speed, durationInFrames) / fps);
  const l = layout(media, { width, height }, cameraAt(camera, frame));
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Sequence from={frame} layout="none">
        <OffthreadVideo
          src={staticFile(media.src)}
          trimBefore={Math.round(startAt * fps + rampedFrame(speed, frame))}
          muted
          style={{ position: "absolute", left: l.left, top: l.top, width: media.width * l.scale, height: media.height * l.scale, maxWidth: "none" }}
        />
      </Sequence>
    </AbsoluteFill>
  );
};
