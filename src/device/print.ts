import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType, Vector4, type WebGLRenderer } from 'three';
import { KEYS, type KeyId } from '../contract';
import { ICONS, ICON_BOX, placeIcon, type IconBox } from './icons';

const CELL = 512, COLS = 4, ROWS = 3;

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function makeContext(w: number, h: number): Canvas2D {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    if (c) return c;
  }
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  return el.getContext('2d', { willReadFrequently: true })!;
}

function inkBox(id: KeyId): IconBox {
  const S = 4, N = ICON_BOX * S;
  const ctx = makeContext(N, N);
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.lineWidth = 1 / S;
  for (const d of ICONS[id].line) ctx.stroke(new Path2D(d));
  for (const d of ICONS[id].solid ?? []) ctx.fill(new Path2D(d));
  const a = ctx.getImageData(0, 0, N, N).data;
  let x0 = N, y0 = N, x1 = 0, y1 = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (a[(y * N + x) * 4 + 3] < 64) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0: x0 / S, y0: y0 / S, x1: (x1 + 1) / S, y1: (y1 + 1) / S };
}

export class KeyPrint {
  readonly maps: [DataTexture, DataTexture];
  readonly mix = { value: 0 };
  readonly cells = {} as Record<KeyId, Vector4>;

  constructor(renderer: WebGLRenderer) {
    const W = CELL * COLS, H = CELL * ROWS;
    const ctx = makeContext(W, H);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    KEYS.forEach((id, i) => {
      const c = i % COLS, r = Math.floor(i / COLS);
      this.cells[id] = new Vector4(c / COLS, r / ROWS, 1 / COLS, 1 / ROWS);
      const p = placeIcon(id, inkBox(id), CELL);
      ctx.setTransform(p.k, 0, 0, p.k, c * CELL + p.x, r * CELL + p.y);
      ctx.lineWidth = p.line;
      for (const d of ICONS[id].line) ctx.stroke(new Path2D(d));
      for (const d of ICONS[id].solid ?? []) ctx.fill(new Path2D(d));
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const img = ctx.getImageData(0, 0, W, H).data;
    const data = new Uint8Array(W * H);
    for (let i = 0, j = 3; i < data.length; i++, j += 4) data[i] = img[j];
    const t = new DataTexture(data, W, H, RedFormat, UnsignedByteType);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    t.flipY = false;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    this.maps = [t, t];
  }
}
