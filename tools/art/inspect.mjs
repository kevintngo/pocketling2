// Inspection helper: crop a region of a picture and/or overlay a fractional grid,
// so positions can be read off in picture fractions (0..1).
//
//   node tools/art/inspect.mjs in.png out.png [--crop x0,y0,x1,y1] [--grid 0.05] [--width 1600]
//
// Crop coordinates are picture fractions. Grid lines are drawn every `grid` of the full
// picture, labelled at every second line, so a crop still shows true fractions.
import sharp from 'sharp';

const args = process.argv.slice(2);
const [input, output] = args;
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const crop = opt('crop', '0,0,1,1').split(',').map(Number);
const grid = Number(opt('grid', '0'));
const width = Number(opt('width', '1600'));

const meta = await sharp(input).metadata();
const W = meta.width, H = meta.height;
const left = Math.round(crop[0] * W), top = Math.round(crop[1] * H);
const cw = Math.round((crop[2] - crop[0]) * W), ch = Math.round((crop[3] - crop[1]) * H);
const outW = width, outH = Math.round(width * ch / cw);
let img = sharp(input).extract({ left, top, width: cw, height: ch }).resize(outW, outH, { kernel: 'lanczos3' });

if (grid > 0) {
  const lines = [];
  const fx = (f) => ((f - crop[0]) / (crop[2] - crop[0])) * outW;
  const fy = (f) => ((f - crop[1]) / (crop[3] - crop[1])) * outH;
  const n = Math.round(1 / grid);
  for (let i = 1; i < n; i++) {
    const f = i * grid;
    const major = i % 2 === 0;
    const col = major ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.45)';
    if (f > crop[0] && f < crop[2]) {
      lines.push(`<line x1="${fx(f)}" y1="0" x2="${fx(f)}" y2="${outH}" stroke="black" stroke-width="3" opacity="0.4"/>`);
      lines.push(`<line x1="${fx(f)}" y1="0" x2="${fx(f)}" y2="${outH}" stroke="${col}" stroke-width="1"/>`);
      if (major) lines.push(`<text x="${fx(f) + 3}" y="14" font-size="13" font-family="Helvetica" fill="white" stroke="black" stroke-width="3" paint-order="stroke">${f.toFixed(2)}</text>`);
    }
    if (f > crop[1] && f < crop[3]) {
      lines.push(`<line x1="0" y1="${fy(f)}" x2="${outW}" y2="${fy(f)}" stroke="black" stroke-width="3" opacity="0.4"/>`);
      lines.push(`<line x1="0" y1="${fy(f)}" x2="${outW}" y2="${fy(f)}" stroke="${col}" stroke-width="1"/>`);
      if (major) lines.push(`<text x="3" y="${fy(f) - 3}" font-size="13" font-family="Helvetica" fill="white" stroke="black" stroke-width="3" paint-order="stroke">${f.toFixed(2)}</text>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}">${lines.join('')}</svg>`;
  img = sharp(await img.png().toBuffer()).composite([{ input: Buffer.from(svg) }]);
}
await img.png().toFile(output);
console.log(`${output} ${outW}x${outH}`);
