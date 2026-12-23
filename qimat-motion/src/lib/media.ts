export type MediaAsset = {
  src: string;
  width: number;
  height: number;
  fps: number;
  /** Lowest usable part of the picture (0 to 1). Lower it to keep burned-in captions out of frame. */
  safeBottom: number;
  /** Seconds where the original clip cuts to another shot. */
  cuts: number[];
};

/** Register every original clip here once. Originals are never modified. */
export const MEDIA = {
  fabric: { src: "media/original/fabric-clip.mp4", width: 720, height: 1280, fps: 30, safeBottom: 0.735, cuts: [2.93, 7.13, 10.5, 12.23, 15.3, 18.9] },
} satisfies Record<string, MediaAsset>;

/** Stops the render with a clear message when a shot would run into the next one by mistake. */
export const assertSingleShot = (media: MediaAsset, start: number, end: number) => {
  const cut = media.cuts.find((c) => c > start + 0.02 && c < end - 0.02);
  if (cut !== undefined) throw new Error(`${media.src}: shot ${start.toFixed(2)}s to ${end.toFixed(2)}s crosses a cut at ${cut}s. Start earlier, slow it down, or set allowCuts.`);
};
