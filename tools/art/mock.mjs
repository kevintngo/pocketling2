// Prove the scenes: stand a stand-in creature on every scene, day and night, using only
// what public/assets/scenes/scenes.json says (patch, scale, light, shadow, key, ambient).
//
//   node tools/art/mock.mjs [--patch]
//
// Writes to art/review/:
//   mock-640.jpg          all six, day | night, at 640 x 400, creature at near-left, centre, far-right
//   mock-320.png          the same at the screen's 320 x 200, actual size
//   mock-320x2.png        the same, enlarged 2x with hard pixels for looking at
//   mock-digital-<id>.png the screen treatment: 320 x 200, 16 levels a channel, 4 x 4 Bayer dither,
//                         enlarged 3x nearest-neighbour (day | night)
//   mock-digital-all.png  all six through the screen treatment at actual 320 x 200
// --patch draws the walkable patch, eye level and horizon on the 640 sheet and writes only mock-640-patch.jpg.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, REVIEW, labelSvg } from './grade.mjs';
import { fromHex, toSRGB, toLinear } from './lib/colour.mjs';

const SCENES = join(ROOT, 'public/assets/scenes');
const doc = JSON.parse(await readFile(join(SCENES, 'scenes.json'), 'utf8'));
const showPatch = process.argv.includes('--patch');
const [W, H] = [640, 400];

// ---- stand-in creature: a cel-shaded red ball with cream belly, mustard horn nubs, eyes, feet
const ALBEDO = { lit: '#e8483f', shade: '#b23230', belly: '#f6e3c0', bellyShade: '#d9bf98', horn: '#e7b23a', hornShade: '#c38f22', cheek: '#f39a98', ink: '#2a1616', eye: '#1d1414' };
function tint(hexA, mult) {
  const a = fromHex(hexA), m = fromHex(mult);
  return '#' + a.map((v, k) => Math.round(Math.min(1, toSRGB(v * m[k])) * 255).toString(16).padStart(2, '0')).join('');
}
/** SVG of the creature in a 100 x 100 box, feet at the bottom centre; light comes from -shadowDir. */
function creatureSvg(lightDir, key, ambTint) {
  const L = (c) => tint(c, key), S = (c) => tint(c, ambTint);
  const lx = -lightDir[0] * 11, ly = -Math.abs(lightDir[1]) * 6 - 5; // lit side shifted toward the light, and up
  const ink = ALBEDO.ink, sw = 3.2;
  return `
  <defs><clipPath id="body"><ellipse cx="50" cy="58" rx="40" ry="37"/></clipPath></defs>
  <ellipse cx="34" cy="95" rx="10" ry="6" fill="${S(ALBEDO.shade)}" stroke="${ink}" stroke-width="${sw}"/>
  <ellipse cx="66" cy="95" rx="10" ry="6" fill="${S(ALBEDO.shade)}" stroke="${ink}" stroke-width="${sw}"/>
  <path d="M27 30 L31 9 Q34 6 38 24 Z" fill="${L(ALBEDO.horn)}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>
  <path d="M73 30 L69 9 Q66 6 62 24 Z" fill="${L(ALBEDO.horn)}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>
  <ellipse cx="11" cy="62" rx="7" ry="9" fill="${L(ALBEDO.lit)}" stroke="${ink}" stroke-width="${sw}"/>
  <ellipse cx="89" cy="62" rx="7" ry="9" fill="${S(ALBEDO.shade)}" stroke="${ink}" stroke-width="${sw}"/>
  <g clip-path="url(#body)">
    <rect x="0" y="0" width="100" height="100" fill="${S(ALBEDO.shade)}"/>
    <ellipse cx="${50 + lx}" cy="${58 + ly}" rx="40" ry="37" fill="${L(ALBEDO.lit)}"/>
    <ellipse cx="50" cy="78" rx="23" ry="17" fill="${S(ALBEDO.bellyShade)}"/>
    <ellipse cx="${50 + lx * 0.6}" cy="${78 + ly * 0.6}" rx="23" ry="17" fill="${L(ALBEDO.belly)}" clip-path="url(#body)"/>
  </g>
  <ellipse cx="50" cy="58" rx="40" ry="37" fill="none" stroke="${ink}" stroke-width="${sw}"/>
  <ellipse cx="37" cy="52" rx="5" ry="7" fill="${ALBEDO.eye}"/><ellipse cx="63" cy="52" rx="5" ry="7" fill="${ALBEDO.eye}"/>
  <circle cx="38.6" cy="49.4" r="1.8" fill="#ffffff"/><circle cx="64.6" cy="49.4" r="1.8" fill="#ffffff"/>
  <ellipse cx="27" cy="62" rx="5.5" ry="3.2" fill="${L(ALBEDO.cheek)}"/><ellipse cx="73" cy="62" rx="5.5" ry="3.2" fill="${L(ALBEDO.cheek)}"/>
  <path d="M46 62 Q50 66 54 62" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round"/>`;
}

function patchPoint(scene, u, v) {
  // u across (0 left, 1 right), v depth (0 near edge, 1 far edge)
  const [nl, nr, fr, fl] = scene.ground;
  const nx = nl[0] + (nr[0] - nl[0]) * u, fx = fl[0] + (fr[0] - fl[0]) * u;
  const ny = nl[1] + (fl[1] - nl[1]) * v;
  return [nx + (fx - nx) * v, ny];
}
const PLACES = [[0.08, 0.06], [0.5, 0.5], [0.92, 0.94]]; // near-left, centre, far-right

/** Composite the creature three times over a scene picture (W x H) for day or night. */
async function compose(scene, time) {
  const base = await sharp(join(SCENES, scene.files[time === 'day' ? 'day' : 'night'])).resize(W, H).png().toBuffer();
  const key = scene.key[time], amb = scene.ambientTint[time], sh = scene.shadow[time], light = scene.light[time];
  const eye = scene.eyeLevel, near = scene.ground[0][1];
  const shadows = [], bodies = [];
  // draw far ones first so nearer creatures overlap them
  for (const [u, v] of [...PLACES].sort((a, b) => b[1] - a[1])) {
    const [fx, fy] = patchPoint(scene, u, v);
    const s = (fy - eye) / (near - eye);
    const h = scene.creatureHeight.near * s * H; // creature height in px
    const x = fx * W, y = fy * H;
    // ground squash at this depth (same assumption as pack: focal length 1.5 picture heights)
    const sq = Math.sin(Math.atan((fy - eye) / 1.5));
    const theta = Math.atan2(light.dir[1] / sq, light.dir[0]); // shadow direction on the ground plane
    const r = h * 0.42; // contact radius ~ body half-width
    const len = Math.min(1.6, light.shadowLength) * h * 0.55;
    shadows.push(`<g transform="translate(${x} ${y}) scale(1 ${sq}) rotate(${(theta * 180) / Math.PI})">
      <ellipse cx="0" cy="0" rx="${r}" ry="${r}"/><ellipse cx="${len * 0.5}" cy="0" rx="${r + len * 0.5}" ry="${r * 0.92}"/></g>`);
    bodies.push(`<g transform="translate(${x - h / 2} ${y - h}) scale(${h / 100})">${creatureSvg(light.dir, key, amb)}</g>`);
  }
  const shadowLayer = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><g fill="${sh.multiply}">${shadows.join('')}</g></svg>`);
  const bodyLayer = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bodies.join('')}</svg>`);
  const layers = [{ input: shadowLayer, blend: 'multiply' }, { input: bodyLayer }];
  return sharp(base).composite(layers).png().toBuffer();
}

/** The screen treatment: 320 x 200, 16 levels per channel, 4 x 4 ordered dither. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
async function digital(png, scale = 3) {
  const { data, info } = await sharp(png).resize(320, 200, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) {
    const d = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    for (let c = 0; c < 3; c++) {
      const i = (y * 320 + x) * 3 + c;
      const lv = Math.min(15, Math.floor((data[i] / 255) * 15 + d));
      out[i] = Math.round((lv * 255) / 15);
    }
  }
  const small = await sharp(out, { raw: { width: 320, height: 200, channels: 3 } }).png().toBuffer();
  return { small, big: await sharp(small).resize(320 * scale, 200 * scale, { kernel: 'nearest' }).png().toBuffer() };
}

function patchSvg(scene) {
  const pts = scene.ground.map(([x, y]) => `${x * W},${y * H}`).join(' ');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><polygon points="${pts}" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5" stroke-dasharray="6 4"/><line x1="0" y1="${scene.eyeLevel * H}" x2="${W}" y2="${scene.eyeLevel * H}" stroke="#ffffff" stroke-opacity="0.45" stroke-dasharray="2 6"/><line x1="0" y1="${scene.horizon * H}" x2="${W}" y2="${scene.horizon * H}" stroke="#7fffd4" stroke-opacity="0.55" stroke-dasharray="10 6"/></svg>`);
}

const G = 8;
const big = [], small = [], small2 = [], digiAll = [];
const labels640 = [], labels320 = [];
for (const [k, scene] of doc.scenes.entries()) {
  const day = await compose(scene, 'day'), night = await compose(scene, 'night');
  const add = async (img) => (showPatch ? sharp(img).composite([{ input: patchSvg(scene) }]).png().toBuffer() : img);
  big.push({ input: await add(day), left: 0, top: k * (H + G) }, { input: await add(night), left: W + G, top: k * (H + G) });
  labels640.push({ x: 8, y: k * (H + G) + 22, text: `${scene.id}: day`, size: 16 }, { x: W + G + 8, y: k * (H + G) + 22, text: `${scene.id}: night`, size: 16 });
  const sd = await sharp(day).resize(320, 200, { kernel: 'lanczos3' }).png().toBuffer();
  const sn = await sharp(night).resize(320, 200, { kernel: 'lanczos3' }).png().toBuffer();
  small.push({ input: sd, left: 0, top: k * (200 + 4) }, { input: sn, left: 320 + 4, top: k * (200 + 4) });
  small2.push({ input: await sharp(sd).resize(640, 400, { kernel: 'nearest' }).png().toBuffer(), left: 0, top: k * (400 + G) },
    { input: await sharp(sn).resize(640, 400, { kernel: 'nearest' }).png().toBuffer(), left: 640 + G, top: k * (400 + G) });
  labels320.push({ x: 8, y: k * (400 + G) + 22, text: `${scene.id}: day at 320 by 200`, size: 16 }, { x: 640 + G + 8, y: k * (400 + G) + 22, text: `${scene.id}: night at 320 by 200`, size: 16 });
  const dd = await digital(day), dn = await digital(night);
  digiAll.push({ input: dd.small, left: 0, top: k * (200 + 4) }, { input: dn.small, left: 320 + 4, top: k * (200 + 4) });
  await sharp({ create: { width: 960 * 2 + G, height: 600, channels: 3, background: '#202020' } })
    .composite([{ input: dd.big, left: 0, top: 0 }, { input: dn.big, left: 960 + G, top: 0 }]).png().toFile(join(REVIEW, `mock-digital-${scene.id}.png`));
}
const n = doc.scenes.length;
big.push({ input: await labelSvg(2 * W + G, n * (H + G) - G, labels640), left: 0, top: 0 });
await sharp({ create: { width: 2 * W + G, height: n * (H + G) - G, channels: 3, background: '#202020' } }).composite(big).jpeg({ quality: 90 }).toFile(join(REVIEW, showPatch ? 'mock-640-patch.jpg' : 'mock-640.jpg'));
if (showPatch) { console.log('wrote art/review/mock-640-patch.jpg'); process.exit(0); }
await sharp({ create: { width: 2 * 320 + 4, height: n * 204 - 4, channels: 3, background: '#202020' } }).composite(small).png().toFile(join(REVIEW, 'mock-320.png'));
small2.push({ input: await labelSvg(2 * 640 + G, n * (400 + G) - G, labels320), left: 0, top: 0 });
await sharp({ create: { width: 2 * 640 + G, height: n * (400 + G) - G, channels: 3, background: '#202020' } }).composite(small2).png().toFile(join(REVIEW, 'mock-320x2.png'));
await sharp({ create: { width: 2 * 320 + 4, height: n * 204 - 4, channels: 3, background: '#202020' } }).composite(digiAll).png().toFile(join(REVIEW, 'mock-digital-all.png'));
console.log('wrote art/review/mock-640.jpg, mock-320.png, mock-320x2.png, mock-digital-*.png');
