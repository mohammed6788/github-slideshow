import { EASE, type EaseName } from "../brand/tokens";
import type { MediaAsset } from "./media";

/** zoom: 1 = fills the box. x, y: point of the source (0 to 1) placed in the centre of the box. */
export type CameraState = { zoom: number; x: number; y: number };
export type CameraKey = CameraState & { frame: number; ease?: EaseName };
export type Box = { width: number; height: number };

export const cameraAt = (keys: CameraKey[], frame: number): CameraState => {
  if (frame <= keys[0].frame) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (frame <= b.frame) {
      const p = EASE[b.ease ?? "inOut"]((frame - a.frame) / (b.frame - a.frame));
      return { zoom: a.zoom + (b.zoom - a.zoom) * p, x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
    }
  }
  return keys[keys.length - 1];
};

/** Where the source picture lands inside the box. Never shows an empty edge or anything below safeBottom. */
export const layout = (media: MediaAsset, box: Box, cam: CameraState) => {
  const usable = media.height * media.safeBottom;
  const scale = Math.max(box.width / media.width, box.height / usable) * Math.max(1, cam.zoom);
  const clamp = (v: number, min: number) => Math.min(0, Math.max(min, v));
  return {
    scale,
    left: clamp(box.width / 2 - cam.x * media.width * scale, box.width - media.width * scale),
    top: clamp(box.height / 2 - cam.y * media.height * scale, box.height - usable * scale),
  };
};

/** Source point (0 to 1) to box pixels. Keeps tracked graphics glued to the product under any camera move. */
export const toBox = (media: MediaAsset, box: Box, cam: CameraState, p: { x: number; y: number }) => {
  const l = layout(media, box, cam);
  return { x: l.left + p.x * media.width * l.scale, y: l.top + p.y * media.height * l.scale };
};
