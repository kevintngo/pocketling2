// Draws the toy's front outlines over the chosen concept picture, to check the shape against it.
//
//   node tools/device/outline.mjs [--concept path/to/device-c-arc.png] [--out shots/pass2/outline-vs-concept.png]
//
// The concept is mapped by the body's measured size: its widest point and its height without the ear.

import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELDS2D } from './shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const concept = arg('concept', path.resolve(ROOT, '../../concept/device-c-arc.png'));
const out = path.resolve(ROOT, arg('out', 'shots/pass2/outline-vs-concept.png'));

const CX = 660, CY = 810, SX = 10.6 / 1244, SY = 11.8 / 1362;
const px = (x, y) => [CX + x / SX, CY - y / SY];

function contour(f, x0, y0, x1, y1, h) {
  const nx = Math.ceil((x1 - x0) / h), ny = Math.ceil((y1 - y0) / h);
  const v = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v[j * (nx + 1) + i] = f(x0 + i * h, y0 + j * h);
  const segs = [];
  const lerp = (a, b, fa, fb) => a + ((b - a) * fa) / (fa - fb);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = v[j * (nx + 1) + i], b = v[j * (nx + 1) + i + 1], c = v[(j + 1) * (nx + 1) + i + 1], d = v[(j + 1) * (nx + 1) + i];
      const X = x0 + i * h, Y = y0 + j * h;
      const pts = [];
      if ((a < 0) !== (b < 0)) pts.push([lerp(X, X + h, a, b), Y]);
      if ((b < 0) !== (c < 0)) pts.push([X + h, lerp(Y, Y + h, b, c)]);
      if ((c < 0) !== (d < 0)) pts.push([lerp(X + h, X, c, d), Y + h]);
      if ((d < 0) !== (a < 0)) pts.push([X, lerp(Y + h, Y, d, a)]);
      if (pts.length >= 2) segs.push([pts[0], pts[1]]);
      if (pts.length === 4) segs.push([pts[2], pts[3]]);
    }
  }
  return segs;
}

const LAYERS = [
  ['body', '#ff00e6', 4], ['hole', '#ff00e6', 3], ['faceplate', '#0057ff', 3], ['island', '#ffffff', 2],
  ['window', '#ffe100', 3], ['picture', '#00e0ff', 2], ['wells', '#000000', 2], ['keys', '#000000', 2],
];
let svg = '';
for (const [name, color, w] of LAYERS) {
  const segs = contour(FIELDS2D[name], -6.2, -6.6, 6.2, 7.4, 0.02);
  const d = segs.map(([p, q]) => { const [a, b] = px(...p), [c, e] = px(...q); return `M${a.toFixed(1)} ${b.toFixed(1)}L${c.toFixed(1)} ${e.toFixed(1)}`; }).join('');
  svg += `<path d="${d}" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
}
const meta = await sharp(concept).metadata();
const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">${svg}</svg>`);
await sharp(concept).composite([{ input: overlay }]).png().toFile(out);
console.log('wrote', path.relative(ROOT, out));
