import React from "react";
import { Html5Audio, interpolate, Sequence, staticFile, useVideoConfig } from "remotion";
import manifest from "./manifest.json";

export type SoundId = keyof typeof manifest;
export type Cue = {
  sound: SoundId;
  /** Frame of the picture event. The sound's loudest moment lands exactly here. */
  at: number;
  /** "start" makes the sound begin at `at` instead. */
  align?: "peak" | "start";
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  playbackRate?: number;
  /** Stop the sound at this frame. */
  endFrame?: number;
};

export const resolveCue = (cue: Cue, fps: number) => {
  const s = manifest[cue.sound];
  const rate = cue.playbackRate ?? 1;
  const lead = cue.align === "start" ? 0 : Math.round((s.peakSeconds / rate) * fps);
  const start = cue.at - lead;
  const natural = start + Math.ceil((s.seconds / rate) * fps);
  return { start, end: Math.min(natural, cue.endFrame ?? natural), rate, src: s.src, prominent: s.prominent };
};

/** Mixing rule: never more than two prominent sounds within a third of a second. */
const checkCues = (cues: Cue[], fps: number) => {
  const loud = cues.filter((c) => manifest[c.sound].prominent).map((c) => c.at).sort((a, b) => a - b);
  loud.forEach((at, i) => {
    if (loud[i + 2] !== undefined && loud[i + 2] - at < fps / 3) throw new Error(`Three prominent sounds between frames ${at} and ${loud[i + 2]}: remove one.`);
  });
};

/** All effects of an ad in one list, separate from the scenes. `speech` lowers them while someone is talking. */
export const SoundTrack: React.FC<{ cues: Cue[]; master?: number; speech?: [number, number][]; duckTo?: number }> = ({ cues, master = 0.7, speech = [], duckTo = 0.35 }) => {
  const { fps } = useVideoConfig();
  checkCues(cues, fps);
  return (
    <>
      {cues.map((cue, i) => {
        const { start, end, rate, src } = resolveCue(cue, fps);
        const skip = Math.max(0, -start);
        const from = Math.max(0, start);
        const length = end - from;
        if (length <= 0) return null;
        const fadeIn = cue.fadeIn ?? 0;
        const fadeOut = cue.fadeOut ?? 3;
        return (
          <Sequence key={i} name={`${cue.sound} @${cue.at}`} from={from} durationInFrames={length} layout="none">
            <Html5Audio
              src={staticFile(src)}
              playbackRate={rate}
              trimBefore={skip ? Math.round(skip * rate) : undefined}
              volume={(f) => {
                const g = f + from;
                const duck = speech.reduce((v, [a, b]) => Math.min(v, interpolate(g, [a - 4, a, b, b + 6], [1, duckTo, duckTo, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 1);
                const inn = fadeIn ? Math.min(1, f / fadeIn) : 1;
                const out = fadeOut ? Math.min(1, Math.max(0, (length - f) / fadeOut)) : 1;
                return master * (cue.volume ?? 1) * duck * inn * out;
              }}
            />
          </Sequence>
        );
      })}
    </>
  );
};
