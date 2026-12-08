// Measurements in CIELAB (D65): tonal percentiles, highlight / shadow cast, hue histogram,
// chroma; and an edge-agreement test for whether two pictures are the same drawing.
import { linToLab, blur } from './colour.mjs';

const HUE_BINS = 12; // 30 degrees each, starting at 0 (red-magenta boundary)
export const HUE_NAMES = ['red', 'orange', 'amber', 'yellow', 'y-green', 'green', 'teal', 'cyan', 'azure', 'blue', 'violet', 'magenta'];

/** Statistics of a linear-RGB float image. Every pixel is used. */
export function measure(img) {
  const n = img.w * img.h;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  const t = [0, 0, 0];
  const hist = new Float64Array(1001);
  let csum = 0;
  const hue = new Float64Array(HUE_BINS);
  let hx = 0, hy = 0, hw = 0;
  const chist = new Float64Array(201);
  // Hasler-Susstrunk colourfulness on display sRGB (0..255)
  let rgS = 0, rgQ = 0, ybS = 0, ybQ = 0;
  const enc = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  for (let i = 0; i < n; i++) {
    { const R = enc(img.c0[i]), G = enc(img.c1[i]), B = enc(img.c2[i]); const rg = R - G, yb = 0.5 * (R + G) - B; rgS += rg; rgQ += rg * rg; ybS += yb; ybQ += yb * yb; }
    linToLab(img.c0[i], img.c1[i], img.c2[i], t);
    L[i] = t[0]; A[i] = t[1]; B[i] = t[2];
    hist[Math.max(0, Math.min(1000, Math.round(t[0] * 10)))]++;
    const C = Math.hypot(t[1], t[2]);
    csum += C; chist[Math.min(200, Math.round(C))]++;
    if (C > 8) {
      let h = (Math.atan2(t[2], t[1]) * 180) / Math.PI; if (h < 0) h += 360;
      hue[Math.floor(h / 30) % HUE_BINS] += C;
      hx += t[1]; hy += t[2]; hw += C;
    }
  }
  const pct = (p) => { let acc = 0; const target = (p / 100) * n; for (let i = 0; i <= 1000; i++) { acc += hist[i]; if (acc >= target) return i / 10; } return 100; };
  const p = { p1: pct(1), p5: pct(5), p10: pct(10), p50: pct(50), p90: pct(90), p95: pct(95), p99: pct(99) };
  let ha = 0, hb = 0, hn = 0, sa = 0, sb = 0, sn = 0;
  for (let i = 0; i < n; i++) {
    if (L[i] >= p.p90) { ha += A[i]; hb += B[i]; hn++; }
    if (L[i] <= p.p10) { sa += A[i]; sb += B[i]; sn++; }
  }
  const hsum = hue.reduce((s, v) => s + v, 0) || 1;
  let acc = 0, c90 = 200; for (let k = 0; k <= 200; k++) { acc += chist[k]; if (acc >= 0.9 * n) { c90 = k; break; } }
  const sdrg = Math.sqrt(rgQ / n - (rgS / n) ** 2), sdyb = Math.sqrt(ybQ / n - (ybS / n) ** 2);
  const colourfulness = Math.hypot(sdrg, sdyb) + 0.3 * Math.hypot(rgS / n, ybS / n);
  let dom = (Math.atan2(hy, hx) * 180) / Math.PI; if (dom < 0) dom += 360;
  return {
    L: p,
    highlight: { a: ha / hn, b: hb / hn },
    shadow: { a: sa / sn, b: sb / sn },
    meanChroma: csum / n,
    chroma90: c90,
    colourfulness,
    hue: Array.from(hue, (v) => (100 * v) / hsum),
    // chroma-weighted mean hue direction and how concentrated the palette is around it (0..1)
    dominantHue: dom,
    hueConcentration: Math.hypot(hx, hy) / (hw || 1),
  };
}

export function formatStats(name, s) {
  const f = (v, d = 1) => (v >= 0 ? ' ' : '') + v.toFixed(d);
  const hue = s.hue.map((v, i) => `${HUE_NAMES[i]} ${v.toFixed(0)}`).join(', ');
  return [
    `${name}`,
    `  L* p1 ${s.L.p1.toFixed(1)}  p5 ${s.L.p5.toFixed(1)}  p50 ${s.L.p50.toFixed(1)}  p95 ${s.L.p95.toFixed(1)}  p99 ${s.L.p99.toFixed(1)}`,
    `  highlights (top 10%) a* ${f(s.highlight.a)} b* ${f(s.highlight.b)}   shadows (bottom 10%) a* ${f(s.shadow.a)} b* ${f(s.shadow.b)}`,
    `  mean chroma C* ${s.meanChroma.toFixed(1)}   C* p90 ${s.chroma90}   colourfulness M ${s.colourfulness.toFixed(1)}   dominant hue ${s.dominantHue.toFixed(0)} deg (concentration ${s.hueConcentration.toFixed(2)})`,
    `  hue share %: ${hue}`,
  ].join('\n');
}

// ---------- alignment ----------
function lumaSmall(img, W) {
  // box-downsample a linear image to width W, return rank-equalised luminance
  const H = Math.round((W * img.h) / img.w);
  const out = new Float32Array(W * H), cnt = new Float32Array(W * H);
  for (let y = 0; y < img.h; y++) {
    const yy = Math.min(H - 1, Math.floor((y * H) / img.h));
    for (let x = 0; x < img.w; x++) {
      const i = y * img.w + x, o = yy * W + Math.min(W - 1, Math.floor((x * W) / img.w));
      out[o] += Math.cbrt(0.2126 * img.c0[i] + 0.7152 * img.c1[i] + 0.0722 * img.c2[i]); cnt[o]++;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= cnt[i];
  // histogram equalise so a dark night and a bright day compare by structure, not level
  const idx = Array.from(out.keys()).sort((a, b) => out[a] - out[b]);
  const eq = new Float32Array(out.length);
  idx.forEach((k, r) => { eq[k] = r / (idx.length - 1); });
  return { W, H, v: eq };
}
function gradMag({ W, H, v }) {
  const g = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const gx = v[i - W + 1] + 2 * v[i + 1] + v[i + W + 1] - v[i - W - 1] - 2 * v[i - 1] - v[i + W - 1];
    const gy = v[i + W - 1] + 2 * v[i + W] + v[i + W + 1] - v[i - W - 1] - 2 * v[i - W] - v[i - W + 1];
    g[i] = Math.hypot(gx, gy);
  }
  return blur(g, W, H, 1, 1);
}
function ncc(a, b, W, x0, y0, x1, y1, dx = 0, dy = 0, H = Infinity) {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    const yb = y + dy; if (yb < 0 || yb >= H) continue;
    for (let x = x0; x < x1; x++) {
      const xb = x + dx; if (xb < 0 || xb >= W) continue;
      const va = a[y * W + x], vb = b[yb * W + xb];
      sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++;
    }
  }
  const cov = sab / n - (sa / n) * (sb / n);
  const den = Math.sqrt(Math.max(1e-12, (saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2)));
  return cov / den;
}
/**
 * Edge agreement between two pictures of (supposedly) the same drawing.
 * Returns global NCC of edge maps, and per-tile best shifts (in pixels of a 1920-wide frame).
 */
export function alignment(imgA, imgB, { W = 480, tilesX = 8, tilesY = 5, search = 6 } = {}) {
  const a = lumaSmall(imgA, W), b = lumaSmall(imgB, W);
  const H = a.H;
  const ga = gradMag(a), gb = gradMag(b);
  const global = ncc(ga, gb, W, 0, 0, W, H, 0, 0, H);
  const tw = Math.floor(W / tilesX), th = Math.floor(H / tilesY);
  const tiles = [];
  const scale = 1920 / W;
  for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
    const x0 = tx * tw + search, y0 = ty * th + search, x1 = (tx + 1) * tw - search, y1 = (ty + 1) * th - search;
    const zero = ncc(ga, gb, W, x0, y0, x1, y1, 0, 0, H);
    let best = zero, bx = 0, by = 0;
    for (let dy = -search; dy <= search; dy++) for (let dx = -search; dx <= search; dx++) {
      const v = ncc(ga, gb, W, x0, y0, x1, y1, dx, dy, H);
      if (v > best + 1e-4) { best = v; bx = dx; by = dy; }
    }
    tiles.push({ tx, ty, zero, best, shift: Math.hypot(bx, by) * scale, dx: bx * scale, dy: by * scale });
  }
  const shifted = tiles.filter((t) => t.shift > scale * 1.01).length / tiles.length;
  const meanShift = tiles.reduce((s, t) => s + t.shift, 0) / tiles.length;
  const weak = tiles.filter((t) => t.zero < 0.35).length / tiles.length;
  return { global, meanShift, shifted, weak, tiles };
}
