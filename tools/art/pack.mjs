// Rebuild every packed scene from art/src in one command.
//
//   node tools/art/pack.mjs            grade all six (day + night), then pack
//   node tools/art/pack.mjs --no-grade pack from the existing art/src/graded/*.png
//
// Writes to public/assets/scenes/:
//   <id>.webp, <id>-night.webp  640 x 400 (twice the 320 x 200 screen), lanczos3 from 1920 x 1200,
//                               a light unsharp mask, 16-bit -> 8-bit with triangular dither, WebP q88
//   <id>-thumb.webp             320 x 200 from the day picture
//   scenes.json                 what the creature's renderer needs to ground it (see art/README.md)
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { loadLinear, linToOklab, hex, toSRGB, clamp01 } from './lib/colour.mjs';
import { ROOT, GRADED, IDS, runGrade, loadConfig, nightGreyCard, nightColour, shadowTintCard } from './grade.mjs';

const OUT = join(ROOT, 'public/assets/scenes');
const SIZE = [640, 400], THUMB = [320, 200];
const FOCAL = 1.5; // assumed focal length in picture heights (vertical field of view ~37 deg), for ground squash only
const ELEV = { high: 60, low: 30 }; // degrees, for the suggested shadow length

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const r3 = (v) => Math.round(v * 1000) / 1000;
const norm = (c) => { const m = Math.max(...c, 1e-6); return c.map((v) => v / m); };

function pixelsIn(img, r) {
  const x0 = Math.round(r[0] * img.w), y0 = Math.round(r[1] * img.h), x1 = Math.round(r[2] * img.w), y1 = Math.round(r[3] * img.h);
  const out = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * img.w + x; out.push([img.c0[i], img.c1[i], img.c2[i]]); }
  return out;
}
const median = (px) => [0, 1, 2].map((k) => { const s = px.map((p) => p[k]).sort((a, b) => a - b); return s[s.length >> 1]; });

/**
 * Painted shadow vs lit ground. Either named rectangles of clean shadow and clean lit ground of
 * the same material ({ shadow: [rects], lit: [rects] }, medians of each), or one rectangle split
 * into two light levels with Otsu's threshold on log luminance (each side's median).
 */
function shadowSample(img, probe) {
  if (!Array.isArray(probe)) {
    const all = (rs) => rs.flatMap((r) => pixelsIn(img, r));
    return { S: median(all(probe.shadow)), G: median(all(probe.lit)) };
  }
  return otsuSample(img, probe);
}
function otsuSample(img, rect, splitAt) {
  const px = pixelsIn(img, rect);
  const ll = px.map((p) => Math.log(Math.max(1e-5, lum(p))));
  let thr = splitAt;
  if (thr === undefined) {
    let lo = Infinity, hi = -Infinity; for (const v of ll) { if (v < lo) lo = v; if (v > hi) hi = v; } const B = 128, hist = new Float64Array(B);
    for (const v of ll) hist[Math.min(B - 1, Math.floor(((v - lo) / (hi - lo)) * B))]++;
    let best = -1, sumAll = 0; for (let i = 0; i < B; i++) sumAll += i * hist[i];
    let w0 = 0, s0 = 0;
    for (let i = 0; i < B; i++) {
      w0 += hist[i]; s0 += i * hist[i]; const w1 = ll.length - w0; if (!w0 || !w1) continue;
      const m0 = s0 / w0, m1 = (sumAll - s0) / w1, v = w0 * w1 * (m0 - m1) ** 2;
      if (v > best) { best = v; thr = lo + ((i + 1) / B) * (hi - lo); }
    }
  }
  const S = median(px.filter((_, i) => ll[i] < thr)), G = median(px.filter((_, i) => ll[i] >= thr));
  return { S, G, thr };
}
/** Colour of the light: the brightest near-neutral surfaces in the picture (clouds, foam, cloth, stone in sun). */
function keySample(img) {
  const cand = []; const t = [0, 0, 0];
  for (let i = 0; i < img.c0.length; i += 3) {
    linToOklab(img.c0[i], img.c1[i], img.c2[i], t);
    if (Math.hypot(t[1], t[2]) < 0.04) cand.push([t[0], img.c0[i], img.c1[i], img.c2[i]]);
  }
  cand.sort((a, b) => b[0] - a[0]);
  const top = cand.slice(0, Math.max(10, Math.floor(cand.length * 0.02)));
  return median(top.map((c) => c.slice(1)));
}

/** Blend colour + opacity that reproduces the painted shadow S over ground G with normal blending. */
function normalBlend(S, G) {
  for (let a = 0.6; a <= 1.0001; a += 0.02) {
    const c = S.map((s, k) => (s - (1 - a) * G[k]) / a);
    if (c.every((v) => v >= 0)) return { colour: hex(c), opacity: r3(a) };
  }
  return { colour: hex(S), opacity: 1 };
}

async function writeWebp(png16, w, h, path, { q = 88, sharpen = true } = {}) {
  let img = sharp(png16).toColourspace('rgb16').resize(w, h, { kernel: 'lanczos3' });
  if (sharpen) img = img.sharpen({ sigma: 0.55, m1: 0.5, m2: 1.4 });
  const { data, info } = await img.raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true });
  const u = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
  // 16-bit sRGB to 8-bit with triangular dither: no banding in skies or night gradients
  const out = Buffer.alloc(info.width * info.height * 3);
  let s = 0x9e3779b9;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round((u[i] / 65535) * 255 + (rnd() - rnd()) * 0.5)));
  let quality = q, buf;
  for (;;) {
    buf = await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
    if (buf.length <= 150 * 1024 || quality <= 80) break;
    quality -= 2;
  }
  await writeFile(path, buf);
  return { bytes: buf.length, quality };
}

export async function pack({ grade = true } = {}) {
  if (grade) await runGrade();
  const layout = JSON.parse(await readFile(join(ROOT, 'art/layout.json'), 'utf8'));
  const cfg = await loadConfig();
  await mkdir(OUT, { recursive: true });
  const scenes = [];
  const sizes = [];
  for (const id of IDS) {
    const L = layout.scenes[id];
    const dayPng = join(GRADED, `${id}.png`), nightPng = join(GRADED, `${id}-night.png`);
    const files = { day: `${id}.webp`, night: `${id}-night.webp`, thumb: `${id}-thumb.webp` };
    const wd = await writeWebp(dayPng, ...SIZE, join(OUT, files.day));
    const wn = await writeWebp(nightPng, ...SIZE, join(OUT, files.night));
    const wt = await writeWebp(dayPng, ...THUMB, join(OUT, files.thumb), { q: 86 });
    sizes.push(`${id.padEnd(11)} day ${(wd.bytes / 1024).toFixed(0)} KB (q${wd.quality})  night ${(wn.bytes / 1024).toFixed(0)} KB (q${wn.quality})  thumb ${(wt.bytes / 1024).toFixed(0)} KB`);

    // ---- measurements from the full-resolution graded pictures
    const day = await loadLinear(dayPng), night = await loadLinear(nightPng);
    const sd = shadowSample(day, L.shadowProbe);
    // night: the day's painted shadow and lit ground pushed through the night grade's broad
    // tone and tint, which is what a soft shadow shape gets (sampling the night picture would
    // take thin painted shadows that the night's detail term has deepened)
    const N = cfg.scenes[id].night;
    const sn = { S: nightColour(N, sd.S), G: nightColour(N, sd.G) };
    // per-channel ratio, floored so no channel of the multiply is ever zero
    const ratio = (s) => s.S.map((v, k) => (s.G[k] < 1e-4 ? lum(s.S) / lum(s.G) : Math.min(1, Math.max(0.03, v / s.G[k]))));
    const md = ratio(sd), mn = ratio(sn);
    const keyDay = norm(keySample(day));
    // night light = a grey card of the lit ground's day lightness pushed through the night grade
    const Lg = linToOklab(...sd.G, [0, 0, 0])[0];
    const card = nightGreyCard(cfg.scenes[id].night, Lg), grey = Lg ** 3;
    const keyNight = keyDay.map((v, k) => v * card[k] / grey);
    // ambient = the painted shadow's depth (luminance ratio) in the grade's own shadow hue
    const rd = lum(sd.S) / lum(sd.G), rn = lum(sn.S) / lum(sn.G);
    const tintD = shadowTintCard(cfg.scenes[id].day.split?.shadows ?? [0, 0]);
    const tintN = shadowTintCard(cfg.scenes[id].night.tint.shadows);
    const ambDay = keyDay.map((v, k) => v * rd * tintD[k] / lum(tintD));
    const ambNight = keyNight.map((v, k) => v * rn * tintN[k] / lum(tintN));
    const tintDayRel = norm(tintD), tintNightRel = norm(tintN);
    const groundDay = median(pixelsIn(day, L.groundProbe)), groundNight = median(pixelsIn(night, L.groundProbe));

    // ---- geometry: a rectangle on the ground, drawn as a trapezoid toward the vanishing point
    const { near, far, nearX, vanishX } = L.patch; const eye = L.eyeLevel;
    const k = (far - eye) / (near - eye);
    const farX = nearX.map((x) => vanishX + (x - vanishX) * k);
    const mid = (near + far) / 2;
    const squash = Math.sin(Math.atan((mid - eye) / FOCAL));
    const light = {};
    for (const t of ['day', 'night']) {
      const d = L.light[t].shadowDir; const n = Math.hypot(d[0], d[1]);
      light[t] = { dir: [r3(d[0] / n), r3(d[1] / n)], elevation: L.light[t].elevation, elevationDeg: ELEV[L.light[t].elevation], shadowLength: r3(1 / Math.tan((ELEV[L.light[t].elevation] * Math.PI) / 180)), from: L.light[t].from };
    }
    const shadowEntry = (S, G, m) => ({
      multiply: hex(m.map(clamp01)), strength: r3(1 - lum(S) / lum(G)),
      colour: hex(S), ...(() => { const b = normalBlend(S, G); return { blendColour: b.colour, blendOpacity: b.opacity }; })(),
    });
    scenes.push({
      id, files, alt: L.alt,
      horizon: L.horizon,
      eyeLevel: L.eyeLevel,
      ground: [[nearX[0], near], [nearX[1], near], [farX[1], far], [farX[0], far]].map((p) => p.map(r3)),
      scale: r3(k),
      creatureHeight: { near: layout.creature.nearHeight, far: r3(layout.creature.nearHeight * k) },
      groundSquash: r3(squash),
      light,
      shadow: { day: shadowEntry(sd.S, sd.G, md), night: shadowEntry(sn.S, sn.G, mn) },
      key: { day: hex(keyDay), night: hex(keyNight) },
      ambient: { day: hex(ambDay), night: hex(ambNight) },
      ambientTint: { day: hex(keyDay.map((v, i) => v * tintDayRel[i])), night: hex(keyNight.map((v, i) => v * tintNightRel[i])) },
      groundColour: { day: hex(groundDay), night: hex(groundNight) },
    });
  }
  const doc = {
    about: 'Painted scene backgrounds. All positions are fractions of the picture (0,0 top-left, 1,1 bottom-right), independent of pixel size. Colours are sRGB hex; key, ambient, ambientTint and shadow.multiply are multipliers (linear light, encoded as sRGB). See art/README.md.',
    size: SIZE, thumbSize: THUMB,
    scenes,
  };
  await writeFile(join(OUT, 'scenes.json'), JSON.stringify(doc, null, 2) + '\n');
  console.log(sizes.join('\n'));
  return doc;
}

if (import.meta.url === `file://${process.argv[1]}`) await pack({ grade: !process.argv.includes('--no-grade') });
