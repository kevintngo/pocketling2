// Does a night picture from the image model's edit endpoint still match its day picture?
//
//   node tools/art/nightcheck.mjs [id ...]
//
// For every art/src/<id>-night-edit.png: overlays it on the graded day at 50%, draws both
// edge maps over each other (day cyan, night red: where they agree they read white), and
// measures edge agreement globally and per tile (best local shift). Our own night grade is
// measured the same way as the reference for "perfectly aligned".
// Writes art/review/night-align-<id>.jpg and art/review/night-align.txt.
import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { loadLinear, sharp8, makeImage } from './lib/colour.mjs';
import { alignment } from './lib/measure.mjs';
import { SRC, GRADED, REVIEW, IDS, labelSvg } from './grade.mjs';

const exists = (p) => access(p).then(() => true, () => false);
const only = process.argv.slice(2);
const report = [];

function edgeImage(img) {
  // luminance gradient magnitude, normalised by its own 98th percentile
  const { w, h } = img; const Y = new Float32Array(w * h);
  for (let i = 0; i < Y.length; i++) Y[i] = Math.cbrt(0.2126 * img.c0[i] + 0.7152 * img.c1[i] + 0.0722 * img.c2[i]);
  const g = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; g[i] = Math.hypot(Y[i + 1] - Y[i - 1], Y[i + w] - Y[i - w]);
  }
  const s = Float32Array.from(g).sort(); const p = s[Math.floor(s.length * 0.98)] || 1;
  for (let i = 0; i < g.length; i++) g[i] = Math.min(1, g[i] / p);
  return g;
}

for (const id of only.length ? only : IDS) {
  const editPath = join(SRC, `${id}-night-edit.png`);
  if (!(await exists(editPath))) continue;
  const W = 960, H = 600;
  const day = await loadLinear(join(GRADED, `${id}.png`), { width: W, height: H });
  const edit = await loadLinear(editPath, { width: W, height: H });
  const own = await loadLinear(join(GRADED, `${id}-night.png`), { width: W, height: H });
  const ae = alignment(day, edit), ao = alignment(day, own);
  const line = `${id.padEnd(11)} edit: edge NCC ${ae.global.toFixed(2)}, mean best shift ${ae.meanShift.toFixed(1)} px, tiles shifted ${(ae.shifted * 100).toFixed(0)}%, tiles redrawn ${(ae.weak * 100).toFixed(0)}%   |   own grade: edge NCC ${ao.global.toFixed(2)}, shift ${ao.meanShift.toFixed(1)} px, shifted ${(ao.shifted * 100).toFixed(0)}%`;
  console.log(line); report.push(line);
  // 50% overlay and edge overlay
  const mix = makeImage(W, H);
  for (let i = 0; i < W * H; i++) { mix.c0[i] = (day.c0[i] + edit.c0[i]) / 2; mix.c1[i] = (day.c1[i] + edit.c1[i]) / 2; mix.c2[i] = (day.c2[i] + edit.c2[i]) / 2; }
  const ed = edgeImage(day), en = edgeImage(edit);
  const edges = makeImage(W, H);
  for (let i = 0; i < W * H; i++) { edges.c0[i] = en[i] ** 2.2; edges.c1[i] = ed[i] ** 2.2; edges.c2[i] = ed[i] ** 2.2; }
  const tiles = await Promise.all([day, edit, mix, edges].map((im) => sharp8(im, 2).png().toBuffer()));
  await sharp({ create: { width: W * 2 + 8, height: H * 2 + 8, channels: 3, background: '#202020' } })
    .composite([
      { input: tiles[0], left: 0, top: 0 }, { input: tiles[1], left: W + 8, top: 0 },
      { input: tiles[2], left: 0, top: H + 8 }, { input: tiles[3], left: W + 8, top: H + 8 },
      { input: await labelSvg(W * 2 + 8, H * 2 + 8, [
        { x: 12, y: 30, text: `${id}: graded day` }, { x: W + 20, y: 30, text: `${id}: night from the edit endpoint` },
        { x: 12, y: H + 38, text: `50% overlay (edge NCC ${ae.global.toFixed(2)})` }, { x: W + 20, y: H + 38, text: 'edges: day cyan, edit red, agreement white' },
      ]), left: 0, top: 0 },
    ]).jpeg({ quality: 85 }).toFile(join(REVIEW, `night-align-${id}.jpg`));
}
await writeFile(join(REVIEW, 'night-align.txt'), report.join('\n') + '\n');
