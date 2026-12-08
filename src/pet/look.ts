import type { Look } from '../contract';
import { BODY_COLOURS, ACCENT_COLOURS, DEFAULT_LOOKS } from '../catalog';
import { EYES, PATTERNS, SPECIES } from '../contract';
import { deriveLook, hex, lin, mixLin, pencilShade, snap, srgb } from './colour';
import type { RGB } from './colour';
import { TUNE } from './tune';

export const PAL = {
  body: 0, belly: 2, pattern: 4, accent: 6, accent2: 8, cheek: 10, dirt: 12, berry: 14, leaf: 16, ballA: 18, ballB: 20,
  shell: 22, puff: 24, ink: 26, eye: 27, glint: 28, tongue: 29, iris: 30, propInk: 31, heart: 32, bubble: 33,
  stink: 34, conf: 35, white: 40, panel: 41, candy: 42, cream: 44, wood: 46, bristle: 48, foam: 50, soap: 52,
} as const;
export const PAL_SIZE = 54;
export const CONFETTI = 5;

const FIXED = {
  berry: hex('#5b54d6'), leaf: hex('#5fae45'), ballA: hex('#fbf3df'), ballB: hex('#2fa8a8'), shell: hex('#fff3dc'),
  puff: hex('#fbf4e6'), eye: hex('#241c26'), glint: hex('#fffdf6'), tongue: hex('#f2737f'), propInk: hex('#2a2330'),
  heart: hex('#f2566a'), bubble: hex('#e6f6f4'), stink: hex('#b9c46a'), white: hex('#ffffff'), panel: hex('#101216'),
  conf: [hex('#ff6a55'), hex('#e9b632'), hex('#a98be6'), hex('#2fb3ac'), hex('#f7a1c0')],
  candy: hex('#f2566a'), cream: hex('#fff1dc'), wood: hex('#c98a52'), bristle: hex('#f4cf5a'), foam: hex('#fbfdff'),
  soap: hex('#e4f6fb'),
};

export interface Light { key: RGB; shade: RGB; desat: number; haze: RGB; hazeAmt: number; night: number; dayShade: RGB }

const TAU = Math.PI * 2;
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function hueOnly(tint: RGB, amount: number): RGB {
  const l = Math.max(1e-3, lum(tint));
  const t = tint.map((v) => Math.min(1.6, v / l)) as RGB;
  const m = mixLin([1, 1, 1], t, amount);
  const k = 1 / Math.max(1e-3, lum(m));
  return [m[0] * k, m[1] * k, m[2] * k];
}

function moonKey(keyNight: string): RGB {
  const h = hueOnly(lin(hex(keyNight)), TUNE.nightHue);
  return [h[0] * TUNE.nightKeyLum, h[1] * TUNE.nightKeyLum, h[2] * TUNE.nightKeyLum];
}

export function sceneLight(keyDay: string, keyNight: string, tintDay: string, tintNight: string, night: number): Light {
  const key = mixLin(lin(hex(keyDay)), moonKey(keyNight), night);
  const tint = mixLin(lin(hex(tintDay)), lin(hex(tintNight)), night);
  const h = hueOnly(tint, TUNE.shadeTint + (TUNE.nightShadeTint - TUNE.shadeTint) * night);
  const hz = hueOnly(lin(hex(tintNight)), 1);
  const dayShade = hueOnly(lin(hex(tintDay)), TUNE.shadeTint);
  return {
    key, shade: [key[0] * h[0], key[1] * h[1], key[2] * h[2]], desat: TUNE.nightDesat * night,
    haze: [hz[0] * TUNE.nightHazeLum, hz[1] * TUNE.nightHazeLum, hz[2] * TUNE.nightHazeLum], hazeAmt: TUNE.nightHaze * night, night, dayShade,
  };
}

export const THUMB_LIGHT: Light = { key: [1, 1, 1], shade: hueOnly(lin(hex('#b4c4ff')), TUNE.shadeTint), desat: 0, haze: [0, 0, 0], hazeAmt: 0, night: 0, dayShade: [1, 1, 1] };

function hsv(c: RGB): RGB {
  const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn;
  let h = 0;
  if (d > 0) h = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
  return [h / 6, mx > 0 ? d / mx : 0, mx];
}

function rgb(h: number, s: number, v: number): RGB {
  const f = (n: number) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

function keepHue(c: RGB, ref: RGB, amt: number): RGB {
  const [hn, sn, vn] = hsv(c), [hr, sr] = hsv(ref);
  const w = amt * Math.min(1, Math.max(0, (sr - 0.05) / 0.1));
  if (w <= 0) return c;
  const s = Math.min(Math.max(sn, TUNE.nightSatLo * sr), TUNE.nightSatHi * sr);
  const k = Math.min(1, Math.max(0, (sn - 0.12) / 0.18));
  const dh = Math.min(TUNE.nightHueMax, Math.max(-TUNE.nightHueMax, ((hn - hr + 1.5) % 1) - 0.5));
  const warm = Math.max(0, Math.cos(TAU * (hr - 0.03)));
  const h = (hr + dh * TUNE.nightHueFollow * warm * k * k * (3 - 2 * k) + 1) % 1;
  const out = rgb(h, s, vn);
  return w >= 1 ? out : mixLin(c, out, w);
}

const mul = (c: RGB, m: RGB, light: Light, haze = 1, ref?: RGB): RGB => {
  const l = lin(c);
  const g = lum(l) * light.desat;
  const k = 1 - light.desat;
  const lit: RGB = [(l[0] * k + g) * m[0], (l[1] * k + g) * m[1], (l[2] * k + g) * m[2]];
  const out = srgb(mixLin(lit, light.haze, light.hazeAmt * haze));
  if (!light.night || !haze) return out;
  const r = ref ? srgb([l[0] * ref[0], l[1] * ref[1], l[2] * ref[2]]) : c;
  return keepHue(out, r, light.night * haze);
};

export function buildPalette(look: Look, light: Light, exact: boolean, out = new Float32Array(PAL_SIZE * 3)): Float32Array {
  const a = deriveLook(look.body, look.accent);
  const put = (i: number, c: RGB) => {
    const s = exact ? snap(c) : c;
    out[i * 3] = s[0]; out[i * 3 + 1] = s[1]; out[i * 3 + 2] = s[2];
  };
  const pair = (i: number, c: RGB, shade?: RGB) => {
    put(i, mul(c, light.key, light));
    put(i + 1, mul(shade ?? pencilShade(c), light.shade, light, 1, light.dayShade));
  };
  const one = (i: number, c: RGB, haze = 1) => put(i, mul(c, light.key, light, haze));
  pair(PAL.body, a.body);
  pair(PAL.belly, a.belly);
  pair(PAL.pattern, a.pattern);
  pair(PAL.accent, a.accent);
  pair(PAL.accent2, a.accent2);
  pair(PAL.cheek, a.cheek);
  pair(PAL.dirt, a.dirt);
  pair(PAL.berry, FIXED.berry);
  pair(PAL.leaf, FIXED.leaf);
  pair(PAL.ballA, FIXED.ballA);
  pair(PAL.ballB, FIXED.ballB);
  pair(PAL.shell, FIXED.shell);
  pair(PAL.puff, FIXED.puff, hex('#d9cbe8'));
  one(PAL.ink, a.ink, 0);
  one(PAL.eye, FIXED.eye, 0);
  one(PAL.glint, FIXED.glint);
  one(PAL.tongue, FIXED.tongue);
  one(PAL.iris, a.iris);
  one(PAL.propInk, FIXED.propInk, 0);
  one(PAL.heart, FIXED.heart);
  one(PAL.bubble, FIXED.bubble);
  one(PAL.stink, FIXED.stink);
  FIXED.conf.forEach((c, i) => one(PAL.conf + i, c));
  put(PAL.white, FIXED.white);
  put(PAL.panel, FIXED.panel);
  pair(PAL.candy, FIXED.candy);
  pair(PAL.cream, FIXED.cream);
  pair(PAL.wood, FIXED.wood);
  pair(PAL.bristle, FIXED.bristle);
  pair(PAL.foam, FIXED.foam, hex('#cfdcf2'));
  pair(PAL.soap, FIXED.soap, hex('#c3cdf4'));
  return out;
}

const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

export function cleanLook(l: Partial<Look> | null | undefined): Look {
  const species = SPECIES.includes(l?.species as never) ? (l!.species as Look['species']) : 'tumblenub';
  const d = DEFAULT_LOOKS[species];
  return {
    species,
    body: isHex(l?.body) ? l!.body.toLowerCase() : d.body,
    accent: isHex(l?.accent) ? l!.accent.toLowerCase() : d.accent,
    pattern: PATTERNS.includes(l?.pattern as never) ? (l!.pattern as Look['pattern']) : d.pattern,
    eyes: EYES.includes(l?.eyes as never) ? (l!.eyes as Look['eyes']) : d.eyes,
  };
}

export const lookKey = (l: Look) => `${l.species}|${l.body}|${l.accent}|${l.pattern}|${l.eyes}`;

export { BODY_COLOURS, ACCENT_COLOURS };
