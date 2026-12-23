import React from "react";
import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { type Box, type CameraKey, cameraAt, layout } from "../lib/camera";
import { assertSingleShot, type MediaAsset } from "../lib/media";

export type FootageProps = {
  media: MediaAsset;
  /** Second of the original clip to start from. */
  startAt: number;
  camera?: CameraKey[];
  box?: Box;
  playbackRate?: number;
  /** Original voice level. 0 = muted. */
  volume?: number;
  /** Allow the original edit points to show. */
  allowCuts?: boolean;
};

/** Real footage, untouched: it is only framed and moved, never recoloured. */
export const Footage: React.FC<FootageProps> = ({ media, startAt, camera, box, playbackRate = 1, volume = 0, allowCuts = false }) => {
  const frame = useCurrentFrame();
  const { width, height, fps, durationInFrames } = useVideoConfig();
  if (!allowCuts) assertSingleShot(media, startAt, startAt + (durationInFrames / fps) * playbackRate);
  const l = layout(media, box ?? { width, height }, cameraAt(camera ?? [{ frame: 0, zoom: 1, x: 0.5, y: 0.35 }], frame));
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <OffthreadVideo
        src={staticFile(media.src)}
        trimBefore={Math.round(startAt * fps)}
        playbackRate={playbackRate}
        muted={volume === 0}
        volume={volume}
        style={{ position: "absolute", left: l.left, top: l.top, width: media.width * l.scale, height: media.height * l.scale, maxWidth: "none" }}
      />
    </AbsoluteFill>
  );
};
