// Colour grade for the scene paintings.
//
//   node tools/art/grade.mjs [id ...]
//
// Reads art/grade.json (per-scene parameters) and the day sources in art/src/, and writes
//   art/src/graded/<id>.png        graded day, 16-bit sRGB
//   art/src/graded/<id>-night.png  night made by our own night grade, 16-bit sRGB
//   art/src/graded/<id>-ref.jpg    graded day as a reference for the image model's edit endpoint
//   art/review/grade-<id>.jpg      before / after / night sheet
//   art/review/grade-all.jpg       all six, before and after
//   art/review/grade-stats.txt     the numbers, before and after
// All maths is float, in OKLab (grading) and CIELAB (measuring).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  loadLinear, linearToOklabImage, oklabToLinearImage, save16, sharp8, blur, makeImage,
  smoothstep, clamp01, hueDiff, rad, deg, linToOklab, oklabToLinMapped,
} from './lib/colour.mjs';
import { measure, formatStats } from './lib/measure.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const SRC = join(ROOT, 'art/src');
export const GRADED = join(ROOT, 'art/src/graded');
export const REVIEW = join(ROOT, 'art/review');
export const IDS = ['meadow', 'toadstools', 'cove', 'cavern', 'canyon', 'playroom'];

export async function loadConfig() {
  return JSON.parse(await readFile(join(ROOT, 'art/grade.json'), 'utf8'));
}

// ---------------------------------------------------------------- helpers
const cosWin = (d, width) => (Math.abs(d) >= width ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / width));
function bandWeights(L, bands) {
  const s = 1 - smoothstep(bands.shadows[0], bands.shadows[1], L);
  const hi = smoothstep(bands.highlights[0], bands.highlights[1], L);
  return [s, Math.max(0, 1 - s - hi), hi];
}
function percentile(arr, p, lo = 0, hi = 1, bins = 4000) {
  const h = new Float64Array(bins + 1);
  for (let i = 0; i < arr.length; i++) h[Math.max(0, Math.min(bins, Math.round(((arr[i] - lo) / (hi - lo)) * bins)))]++;
  let acc = 0; const target = (p / 100) * arr.length;
  for (let i = 0; i <= bins; i++) { acc += h[i]; if (acc >= target) return lo + ((hi - lo) * i) / bins; }
  return hi;
}
const inRect = (x, y, w, h, r) => !r || (x >= r[0] * w && x < r[2] * w && y >= r[1] * h && y < r[3] * h);
/** Weight of a hue/chroma/lightness rule for one pixel (OKLCh). */
function ruleWeight(rule, L, C, H, x, y, w, h) {
  let wgt = 1;
  if (rule.hue !== undefined) wgt *= cosWin(hueDiff(H, rule.hue), rule.width ?? 30);
  if (wgt === 0) return 0;
  if (rule.minC !== undefined) wgt *= smoothstep(rule.minC * 0.5, rule.minC, C);
  if (rule.maxC !== undefined) wgt *= 1 - smoothstep(rule.maxC, rule.maxC * 1.6 + 0.01, C);
  if (rule.L) wgt *= smoothstep(rule.L[0] - 0.05, rule.L[0] + 0.05, L) * (1 - smoothstep(rule.L[1] - 0.05, rule.L[1] + 0.05, L));
  if (rule.rect) {
    // soft-edged rectangle in picture fractions
    const f = rule.feather ?? 0.03;
    const fx = Math.min(smoothstep(rule.rect[0] - f, rule.rect[0] + f, x / w), 1 - smoothstep(rule.rect[2] - f, rule.rect[2] + f, x / w));
    const fy = Math.min(smoothstep(rule.rect[1] - f, rule.rect[1] + f, y / h), 1 - smoothstep(rule.rect[3] - f, rule.rect[3] + f, y / h));
    wgt *= Math.min(fx, fy);
  }
  return wgt;
}

// ---------------------------------------------------------------- day grade
export function gradeDay(lin, P, log = () => {}) {
  const { w, h } = lin; const n = w * h;
  const lab = linearToOklabImage(lin);
  const L = lab.c0, A = lab.c1, B = lab.c2;
  const bands = P.bands ?? { shadows: [0.3, 0.55], highlights: [0.6, 0.85] };

  // 1. Neutralise by tonal range: estimate the cast of each band from its least chromatic
  //    pixels (clouds, foam, stone, bark), then remove a set fraction of it, sparing accents.
  const neutral = P.neutral ?? { shadows: 0.5, mids: 0.7, highlights: 1, protect: 0.8 };
  const casts = [[0, 0], [0, 0], [0, 0]];
  {
    const C = new Float32Array(n); for (let i = 0; i < n; i++) C[i] = Math.hypot(A[i], B[i]);
    const hist = [new Float64Array(401), new Float64Array(401), new Float64Array(401)], tot = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const wb = bandWeights(L[i], bands); const k = Math.min(400, Math.round(C[i] * 1000));
      for (let j = 0; j < 3; j++) { hist[j][k] += wb[j]; tot[j] += wb[j]; }
    }
    const thr = hist.map((hh, j) => { let acc = 0; for (let k = 0; k <= 400; k++) { acc += hh[k]; if (acc >= tot[j] * (neutral.quantile ?? 0.3)) return k / 1000; } return 0.4; });
    const sum = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < n; i++) {
      const wb = bandWeights(L[i], bands);
      for (let j = 0; j < 3; j++) if (C[i] <= thr[j] && wb[j] > 0) { sum[j][0] += A[i] * wb[j]; sum[j][1] += B[i] * wb[j]; sum[j][2] += wb[j]; }
    }
    // Keep only the part of each band's cast that points along the amber axis: this model's
    // pictures lean amber, and a green or violet "cast" is usually just the subject (hills, rock).
    const ah = rad(neutral.amberHue ?? 75), ux = Math.cos(ah), uy = Math.sin(ah);
    for (let j = 0; j < 3; j++) {
      const c = sum[j][2] > 0 ? [sum[j][0] / sum[j][2], sum[j][1] / sum[j][2]] : [0, 0];
      const along = Math.max(0, c[0] * ux + c[1] * uy);
      casts[j] = [along * ux, along * uy];
    }
    const k = [neutral.shadows, neutral.mids, neutral.highlights];
    for (let i = 0; i < n; i++) {
      const wb = bandWeights(L[i], bands);
      const prot = 1 - (neutral.protect ?? 0.8) * smoothstep(0.1, 0.22, C[i]);
      let da = 0, db = 0;
      for (let j = 0; j < 3; j++) { da += wb[j] * k[j] * casts[j][0]; db += wb[j] * k[j] * casts[j][1]; }
      A[i] -= da * prot; B[i] -= db * prot;
    }
    log(`  cast (OKLab a,b x1000) shadows ${casts[0].map((v) => (v * 1000).toFixed(1))}  mids ${casts[1].map((v) => (v * 1000).toFixed(1))}  highlights ${casts[2].map((v) => (v * 1000).toFixed(1))}`);
  }

  // 2. Hue rules (secondary corrections) in OKLCh: rotate yellow-greens to green, soils and
  //    sands to their local colour, deepen and protect accents. Weights use the pre-rule
  //    colour so rules never chain.
  const rules = P.hues ?? [];
  if (rules.length) {
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      const C = Math.hypot(A[i], B[i]); let H = deg(Math.atan2(B[i], A[i])); if (H < 0) H += 360;
      let dh = 0, cm = 1, dl = 0, lm = 1;
      for (const r of rules) {
        const wgt = ruleWeight(r, L[i], C, H, x, y, w, h); if (wgt <= 0) continue;
        if (r.rotate) dh += wgt * r.rotate;
        if (r.chroma !== undefined) cm *= 1 + wgt * (r.chroma - 1);
        if (r.light) dl += wgt * r.light;
        if (r.lightMul !== undefined) lm *= 1 + wgt * (r.lightMul - 1);
      }
      if (dh || cm !== 1 || dl || lm !== 1) {
        const nh = rad(H + dh), nc = C * cm;
        A[i] = nc * Math.cos(nh); B[i] = nc * Math.sin(nh); L[i] = L[i] * lm + dl;
      }
    }
  }

  // 3. Tone: real whites and deep blacks from the picture's own percentiles, an S-curve for
  //    contrast and a mid gamma, applied to OKLab L only (hue and chroma untouched).
  const T = P.tone ?? {};
  const lo = percentile(L, T.blackPct ?? 0.5), hi = percentile(L, T.whitePct ?? 99.5);
  const black = T.black ?? 0.1, white = T.white ?? 0.985, gamma = T.gamma ?? 1, contrast = T.contrast ?? 0.15;
  log(`  tone: source L ${lo.toFixed(3)}..${hi.toFixed(3)} -> ${black}..${white}`);
  for (let i = 0; i < n; i++) {
    let t = (L[i] - lo) / (hi - lo);
    // soft toe and shoulder beyond the anchors instead of a hard clip
    if (t > 1) t = 1 + 0.25 * Math.tanh((t - 1) / 0.25); else if (t < 0) t = 0.1 * Math.tanh(t / 0.1);
    const tc = Math.max(0, t);
    let s = Math.pow(tc, gamma);
    s = s - (contrast * Math.sin(2 * Math.PI * Math.min(1, s))) / (2 * Math.PI);
    L[i] = black + (white - black) * s + (t < 0 ? t * (white - black) : 0);
  }

  // 4. Colour script: split-tone shadows, mids and highlights toward the scene's own palette.
  const S = P.split ?? {};
  if (S.shadows || S.mids || S.highlights) {
    const sp = [S.shadows ?? [0, 0], S.mids ?? [0, 0], S.highlights ?? [0, 0]];
    for (let i = 0; i < n; i++) {
      const wb = bandWeights(L[i], bands); const C = Math.hypot(A[i], B[i]);
      const prot = 1 - (S.protect ?? 0.6) * smoothstep(0.1, 0.22, C);
      for (let j = 0; j < 3; j++) { A[i] += wb[j] * sp[j][0] * prot; B[i] += wb[j] * sp[j][1] * prot; }
    }
  }

  // 5. Chroma: overall gain, vibrance for the muted, extra depth for saturated accents.
  const K = P.chroma ?? {};
  {
    const gain = K.gain ?? 1.08, vib = K.vibrance ?? 0.2, ref = K.ref ?? 0.16;
    const af = K.accentFrom ?? 0.15, ag = K.accentGain ?? 1.06, deepen = K.deepen ?? 0.02;
    for (let i = 0; i < n; i++) {
      const C = Math.hypot(A[i], B[i]); if (C < 1e-6) continue;
      const acc = smoothstep(af, af + 0.06, C);
      // grey stays grey: vibrance fades in from C 0.01 so neutral whites are not re-tinted
      const g = gain * (1 + vib * (1 - Math.min(1, C / ref)) * smoothstep(0.01, 0.04, C)) * (1 + acc * (ag - 1));
      A[i] *= g; B[i] *= g;
      L[i] -= acc * deepen;
    }
  }

  // 6. Local contrast (clarity) on L, soft-limited so it never haloes.
  for (const c of P.clarity ?? [{ radius: 24, amount: 0.25, limit: 0.08 }]) {
    const r = Math.max(1, Math.round((c.radius * w) / 1920));
    const base = blur(L, w, h, r);
    for (let i = 0; i < n; i++) { const d = L[i] - base[i]; L[i] += c.amount * c.limit * Math.tanh(d / c.limit); }
  }
  return oklabToLinearImage(lab);
}

// ---------------------------------------------------------------- grey cards
/**
 * What the night grade does to a flat neutral grey of day OKLab lightness L (no texture, no
 * sky, no glow): returns linear RGB. Dividing by the day grey gives the colour and level of
 * the night's light, independent of any one painted material.
 */
export function nightGreyCard(N, L) {
  const T = N.tone;
  let nb = T.lift + T.gain * Math.pow(Math.max(0, L), T.gamma);
  if (T.shoulder && nb > T.shoulder[0]) nb = T.shoulder[0] + (nb - T.shoulder[0]) * T.shoulder[1];
  const wl = smoothstep(N.tint.split[0], N.tint.split[1], nb);
  const a = N.tint.shadows[0] * (1 - wl) + N.tint.lights[0] * wl;
  const b = N.tint.shadows[1] * (1 - wl) + N.tint.lights[1] * wl;
  return oklabToLinMapped(nb, a, b, [0, 0, 0]);
}
/**
 * What the night grade does to one flat day colour (linear RGB in, linear RGB out): the broad
 * tone curve, the kept chroma and the moonlight tint, without the picture-dependent steps
 * (sky, glows, per-hue tweaks, the detail term). This is what a soft shape such as a creature's
 * shadow on the ground gets, as opposed to a thin painted line whose detail the grade deepens.
 */
export function nightColour(N, rgb) {
  const o = linToOklab(rgb[0], rgb[1], rgb[2], [0, 0, 0]);
  const T = N.tone;
  let nb = T.lift + T.gain * Math.pow(Math.max(0, o[0]), T.gamma);
  if (T.shoulder && nb > T.shoulder[0]) nb = T.shoulder[0] + (nb - T.shoulder[0]) * T.shoulder[1];
  const wl = smoothstep(N.tint.split[0], N.tint.split[1], nb);
  const a = o[1] * N.chroma + N.tint.shadows[0] * (1 - wl) + N.tint.lights[0] * wl;
  const b = o[2] * N.chroma + N.tint.shadows[1] * (1 - wl) + N.tint.lights[1] * wl;
  return oklabToLinMapped(nb, a, b, [0, 0, 0]);
}
/** The hue the grade gives to shadows (day split-tone, or night shadow tint), as linear RGB at mid lightness. */
export function shadowTintCard(offset, L = 0.6) {
  return oklabToLinMapped(L, offset[0] * 2, offset[1] * 2, [0, 0, 0]);
}

// ---------------------------------------------------------------- night grade
/** A night picture from the graded day: same drawing, moonlit. */
export function gradeNight(dayLin, P, log = () => {}) {
  const { w, h } = dayLin; const n = w * h;
  const day = linearToOklabImage(dayLin);
  const lab = makeImage(w, h); lab.c0.set(day.c0); lab.c1.set(day.c1); lab.c2.set(day.c2);
  const L = lab.c0, A = lab.c1, B = lab.c2;
  const N = P;

  // Masks taken from the day picture: the open sky (for stars and sky darkening) and the
  // things that genuinely give or catch light at night (crystals, surf, moonlit glass).
  const sky = new Float32Array(n);
  if (N.sky) {
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      const C = Math.hypot(A[i], B[i]); let H = deg(Math.atan2(B[i], A[i])); if (H < 0) H += 360;
      sky[i] = ruleWeight(N.sky, L[i], C, H, x, y, w, h);
    }
  }
  const skySoft = blur(sky, w, h, Math.round(w / 640));
  // clouds: bright, low-chroma pixels in the sky region; they dim with the sky so they read
  // as moonlit blue-grey rather than as daylight
  const cloud = new Float32Array(n);
  if (N.clouds) {
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      const C = Math.hypot(A[i], B[i]); let H = deg(Math.atan2(B[i], A[i])); if (H < 0) H += 360;
      cloud[i] = Math.max(sky[i], ruleWeight(N.clouds, L[i], C, H, x, y, w, h));
    }
  }
  const cloudSoft = blur(cloud, w, h, Math.round(w / 480));
  const glow = new Float32Array(n);
  for (const g of N.glows ?? []) {
    const m = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      const C = Math.hypot(A[i], B[i]); let H = deg(Math.atan2(B[i], A[i])); if (H < 0) H += 360;
      m[i] = ruleWeight(g, L[i], C, H, x, y, w, h) * (g.keep ?? 1);
    }
    const ms = blur(m, w, h, Math.max(1, Math.round(((g.soften ?? 2) * w) / 1920)));
    for (let i = 0; i < n; i++) glow[i] = Math.max(glow[i], ms[i]);
  }

  // 1. Exposure with protected local contrast: compress the broad tones (base), keep most
  //    of the detail, so the picture goes dark without going flat.
  const T = N.tone;
  const r = Math.max(1, Math.round(((T.radius ?? 20) * w) / 1920));
  const base = blur(L, w, h, r);
  for (let i = 0; i < n; i++) {
    const b0 = base[i], d = L[i] - b0;
    let nb = T.lift + T.gain * Math.pow(Math.max(0, b0), T.gamma);
    // shoulder: highlights roll off so nothing but the moon and real glows stays bright
    if (T.shoulder && nb > T.shoulder[0]) nb = T.shoulder[0] + (nb - T.shoulder[0]) * T.shoulder[1];
    nb *= 1 - (T.sky ?? 0) * Math.max(skySoft[i], cloudSoft[i] * (T.cloudsFollow ?? 1));
    L[i] = nb + T.detail * d;
  }

  // 2. Moonlit palette: keep part of the local colour, then tint toward moonlight blue,
  //    more in the shadows than in the lights.
  const tint = N.tint;
  for (let i = 0; i < n; i++) {
    const keep = N.chroma;
    const wl = smoothstep(tint.split[0], tint.split[1], L[i]);
    const ta = tint.shadows[0] * (1 - wl) + tint.lights[0] * wl;
    const tb = tint.shadows[1] * (1 - wl) + tint.lights[1] * wl;
    A[i] = A[i] * keep + ta; B[i] = B[i] * keep + tb;
  }
  // per-hue night tweaks (e.g. let a toadstool cap keep its red, a sea keep its teal)
  for (const rule of N.hues ?? []) {
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      const dC = Math.hypot(day.c1[i], day.c2[i]); let dH = deg(Math.atan2(day.c2[i], day.c1[i])); if (dH < 0) dH += 360;
      const wgt = ruleWeight(rule, day.c0[i], dC, dH, x, y, w, h); if (wgt <= 0) continue;
      const k = 1 + wgt * ((rule.chroma ?? 1) - 1);
      A[i] = A[i] * (1 - wgt) + (A[i] * k) * wgt; B[i] = B[i] * (1 - wgt) + (B[i] * k) * wgt;
      if (rule.keepColour) { A[i] += wgt * rule.keepColour * (day.c1[i] * 0.9 - A[i]); B[i] += wgt * rule.keepColour * (day.c2[i] * 0.9 - B[i]); }
      if (rule.light) L[i] += wgt * rule.light;
    }
  }

  // 3. Things that glow keep their light and colour through a soft mask.
  for (let i = 0; i < n; i++) {
    const g = glow[i]; if (g <= 0) continue;
    L[i] = L[i] * (1 - g) + Math.max(L[i], day.c0[i] * (N.glowLevel ?? 0.95)) * g;
    A[i] = A[i] * (1 - g) + day.c1[i] * (N.glowChroma ?? 1.1) * g;
    B[i] = B[i] * (1 - g) + day.c2[i] * (N.glowChroma ?? 1.1) * g;
  }

  const out = oklabToLinearImage(lab);
  const add = (i, rr, gg, bb) => { out.c0[i] += rr; out.c1[i] += gg; out.c2[i] += bb; };

  // 4. Bloom around glowing things (in linear light).
  if (N.bloom && (N.glows ?? []).length) {
    const rr = Math.round((N.bloom.radius * w) / 1920);
    const gr = new Float32Array(n), gg = new Float32Array(n), gb = new Float32Array(n);
    for (let i = 0; i < n; i++) { gr[i] = glow[i] * dayLin.c0[i]; gg[i] = glow[i] * dayLin.c1[i]; gb[i] = glow[i] * dayLin.c2[i]; }
    const br = blur(gr, w, h, rr), bg = blur(gg, w, h, rr), bb = blur(gb, w, h, rr);
    for (let i = 0; i < n; i++) add(i, br[i] * N.bloom.amount, bg[i] * N.bloom.amount, bb[i] * N.bloom.amount);
  }

  // 5. A plain moon and plain stars, painted into the open sky only.
  if (N.moon) {
    const m = N.moon; const cx = m.x * w, cy = m.y * h, R = m.r * h;
    const col = [0.92, 0.93, 0.88]; const halo = m.halo ?? 0.25;
    for (let y = Math.max(0, Math.floor(cy - R * 8)); y < Math.min(h, Math.ceil(cy + R * 8)); y++) {
      for (let x = Math.max(0, Math.floor(cx - R * 8)); x < Math.min(w, Math.ceil(cx + R * 8)); x++) {
        const i = y * w + x; const d = Math.hypot(x - cx, y - cy);
        if (skySoft[i] <= 0.02) continue;
        // anti-aliased edge; leaves and window bars in front of the sky occlude the moon
        const disc = clamp01(R + 0.75 - d) * smoothstep(0.15, 0.6, skySoft[i]);
        // faint painted maria so it reads as a moon, not a lamp
        const mar = 1 - 0.12 * smoothstep(0.2, 0.9, Math.sin(x * 0.11 + y * 0.07) * Math.sin(x * 0.05 - y * 0.13) + 0.3 * Math.cos((x - cx) / (R * 0.5)));
        const hl = halo * Math.exp(-((d / (R * 3.2)) ** 2)) * skySoft[i];
        for (let c = 0; c < 3; c++) {
          const v = c === 0 ? out.c0 : c === 1 ? out.c1 : out.c2;
          v[i] = v[i] * (1 - disc) + col[c] * mar * disc + hl * [0.55, 0.62, 0.8][c] * (1 - disc);
        }
      }
    }
  }
  if (N.stars) {
    let s = N.stars.seed ?? 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const count = N.stars.count ?? 120; let placed = 0, tries = 0;
    while (placed < count && tries < count * 200) {
      tries++;
      const x = rnd() * w, y = rnd() * h * (N.stars.maxY ?? 0.5);
      const i = (y | 0) * w + (x | 0);
      if (sky[i] < 0.9) continue;
      if (N.moon && Math.hypot(x - N.moon.x * w, y - N.moon.y * h) < N.moon.r * h * 4) continue;
      const big = rnd() < 0.15; const R = (big ? 2.2 : 1.3) * (w / 1920) * (0.8 + 0.4 * rnd());
      const br = (big ? 0.9 : 0.5) * (0.6 + 0.4 * rnd());
      for (let yy = Math.floor(y - R * 2); yy <= Math.ceil(y + R * 2); yy++) for (let xx = Math.floor(x - R * 2); xx <= Math.ceil(x + R * 2); xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx; const d = Math.hypot(xx - x, yy - y);
        const a = br * Math.exp(-((d / R) ** 2)) * skySoft[j];
        add(j, a * 0.9, a * 0.93, a);
      }
      placed++;
    }
    log(`  stars ${placed}`);
  }
  for (let i = 0; i < n; i++) { out.c0[i] = clamp01(out.c0[i]); out.c1[i] = clamp01(out.c1[i]); out.c2[i] = clamp01(out.c2[i]); }
  return out;
}

// ---------------------------------------------------------------- sheets
export async function labelSvg(w, h, items) {
  const t = items.map(({ x, y, text, size = 22 }) => `<text x="${x}" y="${y}" font-family="Helvetica, Arial" font-size="${size}" fill="white" stroke="black" stroke-width="4" paint-order="stroke">${text}</text>`).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${t}</svg>`);
}
async function tile(img, W, H) { return sharp8(img, 3).resize(W, H, { kernel: 'lanczos3' }).png().toBuffer(); }

export async function gradeScene(id, cfg, { quiet = false } = {}) {
  const P = cfg.scenes[id];
  const lines = [];
  const log = (s) => { lines.push(s); if (!quiet) console.log(s); };
  const src = await loadLinear(join(SRC, P.source));
  log(`${id}  (source art/src/${P.source}, ${src.w}x${src.h})`);
  const before = measure(src);
  const day = gradeDay(src, P.day, log);
  const after = measure(day);
  const night = gradeNight(day, P.night, log);
  const nightStats = measure(night);
  await mkdir(GRADED, { recursive: true });
  await save16(day, join(GRADED, `${id}.png`));
  await save16(night, join(GRADED, `${id}-night.png`));
  await sharp8(day, 5).jpeg({ quality: 92 }).toFile(join(GRADED, `${id}-ref.jpg`));
  log(formatStats('  before', before).replace(/\n/g, '\n  '));
  log(formatStats('  after', after).replace(/\n/g, '\n  '));
  log(formatStats('  night', nightStats).replace(/\n/g, '\n  '));
  // sheet: before | after on top, night below-left, after at screen size below-right
  const TW = 960, TH = 600;
  const [a, b, c] = await Promise.all([tile(src, TW, TH), tile(day, TW, TH), tile(night, TW, TH)]);
  const small = await sharp8(day, 9).resize(320, 200, { kernel: 'lanczos3' }).resize(TW, TH, { kernel: 'nearest' }).png().toBuffer();
  const sheet = sharp({ create: { width: TW * 2 + 12, height: TH * 2 + 12, channels: 3, background: '#202020' } })
    .composite([
      { input: a, left: 0, top: 0 }, { input: b, left: TW + 12, top: 0 },
      { input: c, left: 0, top: TH + 12 }, { input: small, left: TW + 12, top: TH + 12 },
      { input: await labelSvg(TW * 2 + 12, TH * 2 + 12, [
        { x: 14, y: 32, text: `${id}: source` }, { x: TW + 26, y: 32, text: `${id}: graded day` },
        { x: 14, y: TH + 44, text: `${id}: night (own grade)` }, { x: TW + 26, y: TH + 44, text: 'graded day at 320 by 200, enlarged' },
      ]), left: 0, top: 0 },
    ]);
  await mkdir(REVIEW, { recursive: true });
  await sheet.jpeg({ quality: 88 }).toFile(join(REVIEW, `grade-${id}.jpg`));
  return { id, before, after, night: nightStats, lines, src, day, nightImg: night };
}

export async function runGrade(only = []) {
  const cfg = await loadConfig();
  const ids = only.length ? only : IDS;
  const results = [];
  for (const id of ids) results.push(await gradeScene(id, cfg));
  if (!only.length) {
    await writeFile(join(REVIEW, 'grade-stats.txt'), results.map((r) => r.lines.join('\n')).join('\n\n') + '\n');
    // all six, before (left) and after (right), and the nights
    const TW = 640, TH = 400, G = 8;
    const comp = [];
    for (let k = 0; k < results.length; k++) {
      const r = results[k];
      comp.push({ input: await tile(r.src, TW, TH), left: 0, top: k * (TH + G) });
      comp.push({ input: await tile(r.day, TW, TH), left: TW + G, top: k * (TH + G) });
      comp.push({ input: await tile(r.nightImg, TW, TH), left: 2 * (TW + G), top: k * (TH + G) });
    }
    const Wt = 3 * TW + 2 * G, Ht = results.length * (TH + G) - G;
    comp.push({ input: await labelSvg(Wt, Ht, results.flatMap((r, k) => [
      { x: 10, y: k * (TH + G) + 28, text: `${r.id}: source` }, { x: TW + G + 10, y: k * (TH + G) + 28, text: `${r.id}: graded` }, { x: 2 * (TW + G) + 10, y: k * (TH + G) + 28, text: `${r.id}: night` },
    ])), left: 0, top: 0 });
    await sharp({ create: { width: Wt, height: Ht, channels: 3, background: '#202020' } }).composite(comp).jpeg({ quality: 85 }).toFile(join(REVIEW, 'grade-all.jpg'));
    // summary table
    const row = (r) => `${r.id.padEnd(11)} b*hi ${r.before.highlight.b.toFixed(1).padStart(6)} -> ${r.after.highlight.b.toFixed(1).padStart(6)}   b*sh ${r.before.shadow.b.toFixed(1).padStart(6)} -> ${r.after.shadow.b.toFixed(1).padStart(6)}   L*p95 ${r.before.L.p95.toFixed(1)} -> ${r.after.L.p95.toFixed(1)}   L*p5 ${r.before.L.p5.toFixed(1)} -> ${r.after.L.p5.toFixed(1)}   C* ${r.before.meanChroma.toFixed(1)} -> ${r.after.meanChroma.toFixed(1)}   C*p90 ${r.before.chroma90} -> ${r.after.chroma90}   M ${r.before.colourfulness.toFixed(0)} -> ${r.after.colourfulness.toFixed(0)}   hue ${r.before.dominantHue.toFixed(0)} -> ${r.after.dominantHue.toFixed(0)}`;
    const table = ['summary (before -> after)', ...results.map(row)].join('\n');
    console.log('\n' + table);
    await writeFile(join(REVIEW, 'grade-stats.txt'), table + '\n\n' + results.map((r) => r.lines.join('\n')).join('\n\n') + '\n');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runGrade(process.argv.slice(2));
