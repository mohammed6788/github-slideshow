export type SpeedKey = { frame: number; speed: number };

export const speedAt = (keys: SpeedKey[], frame: number) => {
  if (frame <= keys[0].frame) return keys[0].speed;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (frame <= b.frame) {
      const t = (frame - a.frame) / (b.frame - a.frame);
      const s = t * t * (3 - 2 * t);
      return a.speed + (b.speed - a.speed) * s;
    }
  }
  return keys[keys.length - 1].speed;
};

/** Source frames consumed before `frame`: the sum of all speeds so far, so there is never a jump. */
export const rampedFrame = (keys: SpeedKey[], frame: number) => {
  let total = 0;
  for (let f = 0; f < frame; f++) total += (speedAt(keys, f) + speedAt(keys, f + 1)) / 2;
  return total;
};
