// Draws the twelve key pictures large on their key colours, with each key as it looks on a phone beside it.
//
//   node tools/device/icons-sheet.mjs [--phone shots/pass2/keys-phone.png --keys keys.json] [--out shots/pass3/icons.png]
//
// --phone is a 390-wide phone picture at 3x and --keys a JSON list of { id, x, y, size } key squares in its CSS
// pixels (device-shot prints them); each key is shown at its true CSS size beside the large drawing.

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONS, ICON_BOX, placeIcon } from '../../src/device/icons.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(ROOT, arg('out', 'shots/pass3/icons.png'));
const phone = arg('phone', null), keysFile = arg('keys', null);

const COLORS = { coral: '#F47C66', mustard: '#F2BC3A', grape: '#B591E8' };
const INK = '#221B26';
const KEY_R = 0.44;
const ORDER = ['feed', 'treat', 'wash', 'sleep', 'play', 'bubbles', 'dance', 'trick', 'monster', 'scene', 'charms', 'photo'];
const colorOf = (i) => (i < 4 ? COLORS.coral : i < 8 ? COLORS.mustard : COLORS.grape);

const BIG = 352, SMALL = 80, PAD = 24, COLS = 4;
const cellW = BIG + SMALL + PAD * 3, cellH = BIG + PAD * 2;
const W = cellW * COLS, H = cellH * 3;

const paths = (id, line, ink) => {
  const ic = ICONS[id];
  return ic.line.map((d) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round"/>`).join('') +
    (ic.solid ?? []).map((d) => `<path d="${d}" fill="${ink}"/>`).join('');
};

async function inkBox(id) {
  const S = 4, N = ICON_BOX * S;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><g transform="scale(${S})">${paths(id, 1 / S, '#000')}</g></svg>`;
  const { data } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = N, y0 = N, x1 = 0, y1 = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (data[(y * N + x) * 4 + 3] < 64) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0: x0 / S, y0: y0 / S, x1: (x1 + 1) / S, y1: (y1 + 1) / S };
}

const boxes = Object.fromEntries(await Promise.all(ORDER.map(async (id) => [id, await inkBox(id)])));

function iconSvg(id, size, color) {
  const p = placeIcon(id, boxes[id], size);
  return `<rect width="${size}" height="${size}" rx="${size * KEY_R}" fill="${color}"/><g transform="translate(${p.x} ${p.y}) scale(${p.k})">${paths(id, p.line, INK)}</g>`;
}

let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#F6EEDC"/>`;
ORDER.forEach((id, i) => {
  const x = (i % COLS) * cellW + PAD, y = Math.floor(i / COLS) * cellH + PAD;
  svg += `<g transform="translate(${x} ${y})">${iconSvg(id, BIG, colorOf(i))}</g>`;
});
svg += '</svg>';
const layers = [];
if (phone && keysFile) {
  const keys = JSON.parse(fs.readFileSync(path.resolve(ROOT, keysFile), 'utf8'));
  for (const [i, id] of ORDER.entries()) {
    const k = keys.find((q) => q.id === id);
    if (!k) continue;
    const s = Math.round(k.size);
    const crop = await sharp(path.resolve(ROOT, phone))
      .extract({ left: Math.round((k.x - k.size / 2) * 3), top: Math.round((k.y - k.size / 2) * 3), width: s * 3, height: s * 3 })
      .resize(s, s, { kernel: 'lanczos3' }).png().toBuffer();
    const x = (i % COLS) * cellW + PAD * 2 + BIG, y = Math.floor(i / COLS) * cellH + PAD + (BIG - s) / 2;
    layers.push({ input: crop, left: Math.round(x), top: Math.round(y) });
  }
}
await sharp(Buffer.from(svg)).composite(layers).png().toFile(out);
console.log('wrote', path.relative(ROOT, out));
