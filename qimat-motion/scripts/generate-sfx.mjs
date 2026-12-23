// Synthesises the brand's sound effects from scratch (no samples), so there is no third-party licence.
// Run: npm run sfx
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const SR = 48000;
let seed = 20261;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31 - 1);
const buf = (sec) => [new Float64Array(Math.round(sec * SR)), new Float64Array(Math.round(sec * SR))];
const TAU = Math.PI * 2;

/** Noise through a sweeping band-pass, moving from one side to the other. */
const sweep = (sec, { f0, f1, q, peak, attack = 2.2, decay = 2.2, pan = [-0.5, 0.5], gain = 1 }) => {
  const out = buf(sec);
  for (let c = 0; c < 2; c++) {
    let lo = 0, bp = 0;
    const n = out[c].length;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const f = 2 * Math.sin((Math.PI * Math.min(f0 * (f1 / f0) ** t, 11000)) / (SR * 2));
      for (let k = 0; k < 2; k++) { lo += f * bp; bp += f * (rnd() - lo - bp / q); }
      const env = t < peak ? (t / peak) ** attack : ((1 - t) / (1 - peak)) ** decay;
      const p = pan[0] + (pan[1] - pan[0]) * t;
      out[c][i] = bp * env * gain * Math.sqrt((1 + (c ? p : -p)) / 2);
    }
  }
  return out;
};
const boom = (sec, { f, drop, decay, click = 0.25, gain = 1 }) => {
  const out = buf(sec);
  let ph = 0, lp = 0;
  for (let i = 0; i < out[0].length; i++) {
    const t = i / SR;
    ph += (TAU * f * (1 + drop * Math.exp(-t * 22))) / SR;
    lp += 0.25 * (rnd() - lp);
    const s = Math.tanh(Math.sin(ph) * 1.6) * Math.exp(-t * decay) * Math.min(1, t * 700) + lp * click * Math.exp(-t * 55);
    out[0][i] = out[1][i] = s * gain;
  }
  return out;
};
const metal = (sec, { f, partials, decay, gain = 1 }) => {
  const out = buf(sec);
  for (let c = 0; c < 2; c++) for (let i = 0; i < out[c].length; i++) {
    const t = i / SR;
    let s = 0;
    partials.forEach(([r, a], k) => { s += a * Math.sin(TAU * f * r * (1 + (c ? 0.0012 : -0.0012)) * t + k) * Math.exp(-t * decay * (1 + k * 0.45)); });
    out[c][i] = s * gain * Math.min(1, t * 250);
  }
  return out;
};
const add = (a, b, at = 0) => { const o = Math.round(at * SR); for (let c = 0; c < 2; c++) for (let i = 0; i < b[c].length && i + o < a[c].length; i++) a[c][i + o] += b[c][i]; return a; };
const room = (a, wet) => { // short feedback-delay room
  const taps = [[1687, 1801], [2203, 2339], [3121, 2969]];
  const dry = a.map((ch) => ch.slice());
  taps.forEach(([l, r]) => [l, r].forEach((d, c) => {
    const line = new Float64Array(d); let lp = 0;
    for (let i = 0; i < a[c].length; i++) { const y = line[i % d]; lp += 0.35 * (y - lp); line[i % d] = dry[c][i] + lp * 0.74; a[c][i] += (y * wet) / 3; }
  }));
  return a;
};
const reverse = (a) => a.map((ch) => ch.slice().reverse());

const sounds = {
  impact: { file: "impacts/cinematic-impact.wav", role: "دخول عنوان", prominent: true, make: () => room(add(add(buf(1.7), boom(1.5, { f: 46, drop: 2.4, decay: 4.2 })), sweep(0.5, { f0: 5200, f1: 700, q: 0.8, peak: 0.02, gain: 0.5 })), 0.5) },
  whoosh: { file: "whoosh/short-whoosh.wav", role: "حركة سريعة", make: () => room(sweep(0.55, { f0: 420, f1: 4200, q: 1.3, peak: 0.52, pan: [-0.8, 0.8] }), 0.25) },
  whooshReverse: { file: "whoosh/reverse-whoosh.wav", role: "انتقال بين المشاهد", make: () => reverse(sweep(0.75, { f0: 5200, f1: 380, q: 1.1, peak: 0.08, decay: 1.8, pan: [0.6, -0.6] })) },
  fabric: { file: "fabric/fabric-swish.wav", role: "كشف القماش", make: () => {
    const a = buf(0.8);
    [[0, 0.34, 2600, 6200], [0.13, 0.3, 3400, 7600], [0.3, 0.42, 5200, 2300]].forEach(([at, d, f0, f1], k) => add(a, sweep(d, { f0, f1, q: 0.55, peak: 0.4, attack: 1.3, pan: [k % 2 ? 0.4 : -0.4, 0], gain: 0.8 }), at));
    for (let c = 0; c < 2; c++) { let m = 0; for (let i = 0; i < a[c].length; i++) { m += 0.004 * (Math.abs(rnd()) - m); a[c][i] *= 0.4 + m * 1.3; } }
    return a; } },
  riser: { file: "risers/subtle-riser.wav", role: "تكبير التفاصيل", make: () => add(sweep(1.0, { f0: 260, f1: 3800, q: 2.4, peak: 0.95, attack: 2.6, pan: [0, 0] }), reverse(metal(1.0, { f: 520, partials: [[1, 0.5], [1.5, 0.3], [2.01, 0.2]], decay: 3.2, gain: 0.35 }))) },
  hit: { file: "impacts/logo-hit.wav", role: "ظهور الشعار", prominent: true, make: () => room(add(add(buf(3.0), boom(2.6, { f: 38, drop: 3, decay: 2.1 })), metal(2.8, { f: 587, partials: [[1, 0.5], [1.5, 0.32], [2.76, 0.2], [4.1, 0.1]], decay: 1.5, gain: 0.42 }), 0.02), 0.65) },
  click: { file: "clicks/soft-digital-click.wav", role: "حركة النص", make: () => add(metal(0.09, { f: 1900, partials: [[1, 0.7], [2.3, 0.35]], decay: 65 }), sweep(0.02, { f0: 6000, f1: 3000, q: 0.8, peak: 0.1, gain: 0.35 })) },
};

const manifest = {};
for (const [id, { file, role, prominent = false, make }] of Object.entries(sounds)) {
  const s = make();
  const n = s[0].length;
  const fade = Math.round(Math.min(0.03, n / SR / 8) * SR);
  for (const ch of s) for (let i = 0; i < fade; i++) ch[n - 1 - i] *= i / fade;
  let peak = 0;
  for (const ch of s) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  // Loudest 10 ms window = the moment that must land on the picture.
  const w = 480; let best = 0, peakAt = 0;
  for (let i = 0; i + w < n; i += w / 4) { let e = 0; for (let k = 0; k < w; k++) e += s[0][i + k] ** 2 + s[1][i + k] ** 2; if (e > best) { best = e; peakAt = i + w / 2; } }
  const wav = Buffer.alloc(44 + n * 4);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) wav.writeInt16LE(Math.round((s[c][i] / peak) * 0.8 * 32767), 44 + i * 4 + c * 2);
  const path = `public/audio/${file}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, wav);
  manifest[id] = { src: `audio/${file}`, role, prominent, seconds: +(n / SR).toFixed(3), peakSeconds: +(peakAt / SR).toFixed(3) };
}
writeFileSync("src/sound/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
console.table(manifest);
