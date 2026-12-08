// Sample regions of a picture and print their colour in OKLCh and CIELAB.
//   node tools/art/probe.mjs <image> name=x0,y0,x1,y1 [name=x0,y0,x1,y1 ...]
// Coordinates are picture fractions. Prints medians (robust to texture) and means.
import { loadLinear, linToOklab, linToLab, hex } from './lib/colour.mjs';

export function sampleRect(img, r) {
  const x0 = Math.round(r[0] * img.w), y0 = Math.round(r[1] * img.h), x1 = Math.round(r[2] * img.w), y1 = Math.round(r[3] * img.h);
  const R = [], G = [], B = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * img.w + x; R.push(img.c0[i]); G.push(img.c1[i]); B.push(img.c2[i]); }
  const med = (a) => { const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return { median: [med(R), med(G), med(B)], mean: [mean(R), mean(G), mean(B)], n: R.length };
}
export function describe(rgb) {
  const o = linToOklab(...rgb, [0, 0, 0]), l = linToLab(...rgb, [0, 0, 0]);
  let h = (Math.atan2(o[2], o[1]) * 180) / Math.PI; if (h < 0) h += 360;
  return { hex: hex(rgb), L: o[0], C: Math.hypot(o[1], o[2]), h, lab: l };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [path, ...regions] = process.argv.slice(2);
  const img = await loadLinear(path);
  for (const reg of regions) {
    const [name, coords] = reg.includes('=') ? reg.split('=') : [reg, reg];
    const s = sampleRect(img, coords.split(',').map(Number));
    const d = describe(s.mean);
    console.log(`${name.padEnd(14)} ${d.hex}  OKLCh L ${d.L.toFixed(3)} C ${d.C.toFixed(3)} h ${d.h.toFixed(0).padStart(3)}   Lab ${d.lab.map((v) => v.toFixed(1)).join(' ')}`);
  }
}
