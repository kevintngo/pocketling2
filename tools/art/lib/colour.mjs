// Colour science for the scene pipeline: sRGB <-> linear <-> OKLab, CIELAB (D65) for
// measurement, gamut mapping by chroma reduction, and float image helpers.
// All image data is planar Float32Array: { w, h, c0, c1, c2 } where the channels are
// whatever space the caller says (linear RGB or OKLab).
import sharp from 'sharp';

// ---------- transfer functions ----------
export const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const toSRGB = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const LIN8 = new Float32Array(256).map((_, i) => toLinear(i / 255));

// ---------- OKLab (Ottosson) ----------
export function linToOklab(r, g, b, out) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return out;
}
export function oklabToLin(L, a, b, out) {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
  out[0] = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  out[1] = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  out[2] = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;
  return out;
}

// ---------- CIELAB (D65) for measurement ----------
const fLab = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
export function linToLab(r, g, b, out) {
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const fx = fLab(X), fy = fLab(Y), fz = fLab(Z);
  out[0] = 116 * fy - 16; out[1] = 500 * (fx - fy); out[2] = 200 * (fy - fz);
  return out;
}

// ---------- gamut mapping: keep L and hue, reduce chroma until it fits sRGB ----------
const inGamut = (c, eps = 1e-5) => c[0] >= -eps && c[0] <= 1 + eps && c[1] >= -eps && c[1] <= 1 + eps && c[2] >= -eps && c[2] <= 1 + eps;
export function oklabToLinMapped(L, a, b, out) {
  if (L >= 1) { out[0] = out[1] = out[2] = 1; return out; }
  if (L <= 0) { out[0] = out[1] = out[2] = 0; return out; }
  oklabToLin(L, a, b, out);
  if (inGamut(out)) return out;
  let lo = 0, hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    oklabToLin(L, a * mid, b * mid, out);
    if (inGamut(out)) lo = mid; else hi = mid;
  }
  oklabToLin(L, a * lo, b * lo, out);
  out[0] = Math.min(1, Math.max(0, out[0])); out[1] = Math.min(1, Math.max(0, out[1])); out[2] = Math.min(1, Math.max(0, out[2]));
  return out;
}

// ---------- image I/O ----------
export function makeImage(w, h) {
  const n = w * h;
  return { w, h, c0: new Float32Array(n), c1: new Float32Array(n), c2: new Float32Array(n) };
}

/** Load any picture as planar linear-light RGB floats. Accepts 8- or 16-bit PNG. */
export async function loadLinear(path, { width, height, crop } = {}) {
  let img = sharp(path).removeAlpha();
  if (crop) img = img.extract(crop);
  if (width && height) img = img.resize(width, height, { kernel: 'lanczos3', fit: 'fill' });
  const meta = await sharp(path).metadata();
  const sixteen = meta.depth === 'ushort';
  if (sixteen) img = img.toColourspace('rgb16');
  const { data, info } = await img.raw(sixteen ? { depth: 'ushort' } : undefined).toBuffer({ resolveWithObject: true });
  const out = makeImage(info.width, info.height);
  const n = info.width * info.height;
  if (sixteen) {
    const u = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
    for (let i = 0; i < n; i++) {
      out.c0[i] = toLinear(u[i * 3] / 65535); out.c1[i] = toLinear(u[i * 3 + 1] / 65535); out.c2[i] = toLinear(u[i * 3 + 2] / 65535);
    }
  } else {
    for (let i = 0; i < n; i++) {
      out.c0[i] = LIN8[data[i * 3]]; out.c1[i] = LIN8[data[i * 3 + 1]]; out.c2[i] = LIN8[data[i * 3 + 2]];
    }
  }
  return out;
}

export function linearToOklabImage(img) {
  const out = makeImage(img.w, img.h); const t = [0, 0, 0];
  for (let i = 0; i < img.c0.length; i++) {
    linToOklab(img.c0[i], img.c1[i], img.c2[i], t); out.c0[i] = t[0]; out.c1[i] = t[1]; out.c2[i] = t[2];
  }
  return out;
}
export function oklabToLinearImage(img) {
  const out = makeImage(img.w, img.h); const t = [0, 0, 0];
  for (let i = 0; i < img.c0.length; i++) {
    oklabToLinMapped(img.c0[i], img.c1[i], img.c2[i], t); out.c0[i] = t[0]; out.c1[i] = t[1]; out.c2[i] = t[2];
  }
  return out;
}

/** Encode linear floats to 16-bit sRGB (exact, no banding) as a Uint16Array. */
export function encode16(img) {
  const n = img.w * img.h; const u = new Uint16Array(n * 3);
  const q = (v) => Math.round(Math.min(1, Math.max(0, toSRGB(v))) * 65535);
  for (let i = 0; i < n; i++) { u[i * 3] = q(img.c0[i]); u[i * 3 + 1] = q(img.c1[i]); u[i * 3 + 2] = q(img.c2[i]); }
  return u;
}
/** Encode linear floats to 8-bit sRGB with triangular dither (kills banding in skies and night gradients). */
export function encode8(img, seed = 1) {
  const n = img.w * img.h; const u = new Uint8Array(n * 3);
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  const q = (v) => Math.min(255, Math.max(0, Math.round(Math.min(1, Math.max(0, toSRGB(v))) * 255 + (rnd() - rnd()) * 0.5)));
  for (let i = 0; i < n; i++) { u[i * 3] = q(img.c0[i]); u[i * 3 + 1] = q(img.c1[i]); u[i * 3 + 2] = q(img.c2[i]); }
  return u;
}
export async function save16(img, path) {
  await sharp(encode16(img), { raw: { width: img.w, height: img.h, channels: 3 } }).toColourspace('rgb16').png({ compressionLevel: 6 }).toFile(path);
}
export function sharp8(img, seed) {
  return sharp(Buffer.from(encode8(img, seed).buffer), { raw: { width: img.w, height: img.h, channels: 3 } });
}

// ---------- filters ----------
/** In-place-safe separable box blur (3 passes ~ Gaussian with sigma ~ r). */
export function blur(src, w, h, r, passes = 3) {
  r = Math.max(1, Math.round(r));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const line = new Float32Array(Math.max(w, h));
  for (let p = 0; p < passes; p++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      const o = y * w; let acc = 0;
      for (let k = -r; k <= r; k++) acc += a[o + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        line[x] = acc / (2 * r + 1);
        acc += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
      for (let x = 0; x < w; x++) b[o + x] = line[x];
    }
    // vertical
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += b[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        line[y] = acc / (2 * r + 1);
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
      for (let y = 0; y < h; y++) a[y * w + x] = line[y];
    }
  }
  return a;
}

export const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg = (r) => (r * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;
/** Signed smallest angle difference a - b in degrees, in (-180, 180]. */
export const hueDiff = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return d; };

export function hex(rgbLinear) {
  return '#' + rgbLinear.map((v) => Math.round(clamp01(toSRGB(clamp01(v))) * 255).toString(16).padStart(2, '0')).join('');
}
export function fromHex(h) {
  const v = h.replace('#', '');
  return [0, 2, 4].map((i) => toLinear(parseInt(v.slice(i, i + 2), 16) / 255));
}
