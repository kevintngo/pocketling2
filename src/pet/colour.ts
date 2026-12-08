import { TUNE } from './tune';

export type RGB = [number, number, number];
export type LCH = [number, number, number];

export const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function hex(h: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return [1, 0, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function lin(c: RGB): RGB { return [toLin(c[0]), toLin(c[1]), toLin(c[2])]; }
export function srgb(c: RGB): RGB { return [clamp01(toSrgb(c[0])), clamp01(toSrgb(c[1])), clamp01(toSrgb(c[2]))]; }

function linToLab(c: RGB): RGB {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToLin(c: RGB): RGB {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function toLch(c: RGB): LCH {
  const [L, a, b] = linToLab(lin(c));
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return [L, Math.hypot(a, b), h < 0 ? h + 360 : h];
}

const inGamut = (c: RGB) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

export function fromLch([L, C, h]: LCH): RGB {
  const r = (h * Math.PI) / 180;
  let lo = 0, hi = C;
  let best = labToLin([L, 0, 0]);
  if (inGamut(labToLin([L, C * Math.cos(r), C * Math.sin(r)]))) return srgb(labToLin([L, C * Math.cos(r), C * Math.sin(r)]));
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const t = labToLin([L, mid * Math.cos(r), mid * Math.sin(r)]);
    if (inGamut(t)) { lo = mid; best = t; } else hi = mid;
  }
  return srgb(best);
}

const hueShifts: [number, number][] = [[0, -6], [60, -9], [100, -10], [130, 7], [200, 9], [260, 8], [300, -3], [340, -5], [360, -6]];
function hueShift(h: number): number {
  for (let i = 1; i < hueShifts.length; i++) {
    const [h1, s1] = hueShifts[i];
    const [h0, s0] = hueShifts[i - 1];
    if (h <= h1) return s0 + ((s1 - s0) * (h - h0)) / (h1 - h0);
  }
  return 0;
}

const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixHue = (a: number, b: number, t: number) => {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
};

export function pencilShade(c: RGB): RGB {
  const [L, C, h] = toLch(c);
  const chroma = smooth(0.025, 0.08, C);
  const dl = TUNE.shadeDepth + 0.04 * L;
  const hue = mixHue(L > 0.8 ? 55 : 290, (h + hueShift(h) + 360) % 360, chroma);
  const C2 = C * 1.12 + 0.015 + (1 - chroma) * (L > 0.8 && h > 40 && h < 120 ? 0.035 : 0.02);
  return fromLch([Math.max(0.12, L - dl), C2, hue]);
}

export function lchDist(a: RGB, b: RGB): number {
  const A = linToLab(lin(a)), B = linToLab(lin(b));
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

export interface Albedo {
  body: RGB; belly: RGB; pattern: RGB; accent: RGB; accent2: RGB; cheek: RGB; dirt: RGB; ink: RGB; iris: RGB;
}

export function deriveLook(bodyHex: string, accentHex: string): Albedo {
  const body = hex(bodyHex), accent = hex(accentHex);
  const [bL, bC, bH] = toLch(body);
  const [aL, aC, aH] = toLch(accent);
  const belly = bL <= 0.84
    ? fromLch([0.945, 0.04, mixHue(bH, 85, 0.75)])
    : bC > 0.035
      ? fromLch([Math.min(0.985, bL + 0.06), 0.012, bH])
      : fromLch([bL - 0.07, 0.045, 80]);
  const pattern = bL > 0.74
    ? fromLch([bL - 0.15, bC * 1.05 + 0.03, mixHue(bH, aH, aC > 0.03 ? 0.3 : 0)])
    : fromLch([Math.min(0.93, bL + 0.13), bC * 0.95, mixHue(bH, aH, aC > 0.03 ? 0.3 : 0)]);
  let cheek = fromLch([0.75, 0.13, 16]);
  if (lchDist(cheek, body) < 0.11) cheek = fromLch([bL > 0.72 ? 0.62 : 0.84, 0.15, 12]);
  const ink = fromLch([0.25, Math.min(0.055, 0.35 * bC + 0.012), bC > 0.02 ? bH : 300]);
  const dirt = fromLch([Math.min(0.56, Math.max(0.38, bL - 0.24)), 0.055, 58]);
  const accent2 = aL > 0.8
    ? fromLch([Math.max(0.5, aL - 0.22), aC * 1.1 + 0.02, (aH + hueShift(aH) + 360) % 360])
    : fromLch([Math.min(0.97, aL + 0.24), aC * 0.45, aH]);
  const iris = fromLch([0.42, 0.11, aC > 0.03 ? aH : 265]);
  return { body, belly, pattern, accent, accent2, cheek, dirt, ink, iris };
}

export function snap(c: RGB): RGB {
  const n = TUNE.steps;
  return [Math.round(clamp01(c[0]) * n) / n, Math.round(clamp01(c[1]) * n) / n, Math.round(clamp01(c[2]) * n) / n];
}

export function lightTone(c: RGB, mult: RGB): RGB {
  const l = lin(c);
  return srgb([l[0] * mult[0], l[1] * mult[1], l[2] * mult[2]]);
}

export function mixLin(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
