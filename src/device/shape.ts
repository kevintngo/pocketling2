import type { KeyId } from '../contract';
import type { Vector3 } from 'three';

export interface KeyDims { id: KeyId; x: number; y: number; c: number; hw: number; r: number; zs: number }

export interface Dims {
  BODY: number[]; HE: number; CROWN: number; RE: number;
  EAR_DIR: number; EAR_SPAN: number; EAR_W: number; EAR_H: number; EAR_RE: number; EAR_K: number;
  EAR0: { x: number; y: number }; EAR_BOX: { x0: number; x1: number; y0: number; y1: number };
  HOLE_R: number; HOLE: { x: number; y: number; z: number };
  FP_DROP: number;
  WX: number; WY: number; WW: number; WH: number; WN: number; TRIM_W: number; TRIM_UP: number;
  ISL_Z: number; LENS_E: number; DOME: number; MASK_Z: number; LCD_Z: number; AW: number; AH: number; AR: number;
  IX: number; IY: number; IHW: number; IHH: number; IR: number;
  DECK_TOP: number; DECK_BOT: number; DECK_D: number; KEY: number; KEYS: KeyDims[]; KEY_PROUD: number; TRAVEL: number;
}

const { abs, min, max, hypot, sqrt, cos, sin, PI } = Math;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export type Field = (x: number, y: number, z: number) => number;

export function makeProxy(d: Dims): Field {
  const ea = (d.EAR_DIR * PI) / 180, ux = cos(ea), uy = sin(ea);
  let s = 0;
  const a = d.BODY;
  const bodyDist = (x: number, y: number) => {
    const rho = hypot(x, y) + 1e-9;
    const c1 = y / rho, s1 = abs(x) / rho;
    let c = 1, sn = 0, cp = c1, sp = -s1, r = a[0], dr = 0;
    for (let k = 1; k < a.length; k++) {
      const cn = 2 * c1 * c - cp, snn = 2 * c1 * sn - sp;
      cp = c; sp = sn; c = cn; sn = snn;
      r += a[k] * c;
      dr -= k * a[k] * sn;
    }
    s = rho / r;
    const q = dr / r;
    return (rho - r) / sqrt(1 + q * q);
  };
  const slab = (d2: number, z: number, h: number, r: number) => {
    const qx = d2 + r, qz = abs(z) - h + r;
    return min(max(qx, qz), 0) + hypot(max(qx, 0), max(qz, 0)) - r;
  };
  const roundRect = (x: number, y: number, hw: number, hh: number, r: number) => {
    const qx = abs(x) - hw + r, qy = abs(y) - hh + r;
    return min(max(qx, qy), 0) + hypot(max(qx, 0), max(qy, 0)) - r;
  };
  const keyTop = d.KEYS.reduce((a, k) => max(a, k.zs + d.KEY_PROUD), 0);
  const kx = d.KEYS.reduce((a, k) => max(a, abs(k.x) + k.hw), 0);
  const ky0 = d.KEYS.reduce((a, k) => min(a, k.y - k.hw), 0), ky1 = d.KEYS.reduce((a, k) => max(a, k.y + k.hw), -9);
  return function sdf(x: number, y: number, z: number): number {
    const db = bodyDist(x, y);
    const hb = d.HE + d.CROWN * (1 - s * s);
    const ex = x - d.EAR0.x, ey = y - d.EAR0.y;
    let dist: number;
    if (ex * ex + ey * ey > 16) dist = slab(db, z, hb, d.RE);
    else {
      const lx = ex * ux + ey * uy, ly = -ex * uy + ey * ux;
      const de = hypot(lx - clamp(lx, 0, d.EAR_SPAN), ly) - d.EAR_W;
      const k = d.EAR_K;
      const h = clamp(0.5 + (0.5 * (db - de)) / k, 0, 1);
      const o = clamp((db + 0.35) / 0.8, 0, 1);
      const hs = h * h * (3 - 2 * h) * o * o * (3 - 2 * o);
      dist = slab(db + (de - db) * h - k * h * (1 - h), z, hb + (d.EAR_H - hb) * hs, d.RE + (d.EAR_RE - d.RE) * hs);
      dist = max(dist, -(hypot(x - d.HOLE.x, y - d.HOLE.y) - d.HOLE_R));
    }
    if (z > 0.5) {
      const isl = max(roundRect(x - d.IX, y - d.IY, d.IHW, d.IHH, d.IR), z - d.ISL_Z - d.TRIM_UP);
      const keys = max(roundRect(x, y - (ky0 + ky1) / 2, kx, (ky1 - ky0) / 2, 0.3), z - keyTop);
      dist = min(dist, isl, keys);
    }
    return dist;
  };
}

export function pushOutOf(sdf: Field, p: Vector3, radius: number): boolean {
  let d = sdf(p.x, p.y, p.z) - radius;
  if (d >= 0) return false;
  const e = 0.01;
  for (let i = 0; i < 4 && d < -1e-4; i++) {
    const gx = (sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z)) / (2 * e);
    const gy = (sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z)) / (2 * e);
    const gz = (sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e)) / (2 * e);
    const g2 = max(0.25, gx * gx + gy * gy + gz * gz);
    p.x -= (d * gx) / g2; p.y -= (d * gy) / g2; p.z -= (d * gz) / g2;
    d = sdf(p.x, p.y, p.z) - radius;
  }
  return true;
}
