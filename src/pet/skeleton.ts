import { Matrix4, Vector3 } from 'three';
import { SPECIES } from '../contract';
import type { SpeciesId } from '../contract';
import type { Pose } from './pose';

export type V4 = [number, number, number, number];

export const SP_BODY: V4[] = [
  [0.34, 0.34, 0.30, 0.32], [0.28, 0.31, 0.27, 0.30], [0.31, 0.36, 0.28, 0.33], [0.34, 0.30, 0.28, 0.29],
  [0.33, 0.35, 0.31, 0.33], [0.25, 0.28, 0.23, 0.27], [0.35, 0.30, 0.34, 0.29], [0.33, 0.33, 0.28, 0.31],
];
export const SP_FACE: V4[] = [
  [0.07, 0.118, -0.028, 1.0], [0.06, 0.112, -0.03, 0.96], [0.055, 0.12, -0.035, 0.98], [0.05, 0.11, -0.03, 0.98],
  [0.05, 0.12, -0.04, 0.98], [0.035, 0.1, -0.05, 0.88], [0.08, 0.11, -0.01, 0.97], [0.04, 0.115, -0.04, 0.98],
];
export const SP_ARM: V4[] = [
  [0.28, 0.25, 0.04, 0.08], [0.26, 0.2, 0.04, 0.1], [0.3, 0.22, 0.04, 0.06], [0.3, 0.25, 0.04, 0.06],
  [0.3, 0.24, 0.04, 0.05], [0.23, 0.18, 0.04, 0.08], [0.25, 0.24, 0.04, 0.12], [0.3, 0.22, 0.04, 0.05],
];
export const SP_FOOT: V4[] = [
  [0.15, 0.1, 1.0, 1.0], [0.14, 0.09, 0.92, 0.0], [0.16, 0.1, 1.0, 0.0], [0.14, 0.09, 0.95, 0.0],
  [0.16, 0.1, 1.05, 0.0], [0.12, 0.09, 0.88, 0.0], [0.14, 0.1, 0.95, 1.6], [0.15, 0.1, 1.0, 0.0],
];
export const SP_BELLY: V4[] = [
  [-0.46, 0.888, 0.8, 0.78], [-0.46, 0.888, 0.8, 0.78], [-0.46, 0.888, 0.8, 0.78], [-0.46, 0.888, 0.8, 0.78],
  [-0.46, 0.888, 0.8, 0.78], [-0.8, 0.6, 0.86, 0.9], [-0.46, 0.888, 0.8, 0.78], [-0.5, 0.866, 0.82, 0.78],
];

export const ARM_LEN = 0.085;
export const ARM_TIP = 0.039;

const OUTER = [1, 1, 1, 1.12, 1.02, 1, 1, 1.06];

export const armDir = (raise: number, swing: number, out = new Vector3()) =>
  out.set(Math.cos(raise - 0.6), Math.sin(raise - 0.6), 0.08 + swing).normalize();
export const hornDir = (a: number, out = new Vector3()) => out.set(Math.sin(a), Math.cos(a), 0.1).normalize();

export function creatureMatrix(p: Pose, out = new Matrix4()): Matrix4 {
  const m = _mb;
  return out.makeTranslation(p.x, p.hop, p.z)
    .multiply(m.makeRotationY(p.yaw))
    .multiply(m.makeRotationX(p.pitch))
    .multiply(m.makeRotationZ(-p.roll))
    .multiply(m.makeScale(p.scale, p.scale, p.scale));
}

const _mb = new Matrix4();
const _d = new Vector3();
const _h = new Vector3();
const _s = new Vector3();

export const P_BODY = 0, P_FOOTL = 1, P_FOOTR = 2, P_HANDL = 3, P_HANDR = 4, P_GEAR = 5, P_HEAD = 6;

const DIRS: [number, number, number][] = [];
for (let i = 0; i < 26; i++) {
  const y = 1 - (2 * (i + 0.5)) / 26, r = Math.sqrt(1 - y * y), a = i * 2.399963;
  DIRS.push([Math.cos(a) * r, y, Math.sin(a) * r]);
}
for (let i = 0; i < 20; i++) {
  const a = (i / 20) * Math.PI * 2;
  DIRS.push([0, Math.cos(a), Math.sin(a)]);
  DIRS.push([Math.sin(a), Math.cos(a), 0]);
}

export class Rig {
  readonly pts: Vector3[] = [];
  readonly kind: number[] = [];
  private n = 0;
  private readonly m = new Matrix4();
  private sq = 1;

  private add(kind: number, x: number, y: number, z: number, ref: boolean) {
    if (this.n >= this.pts.length) { this.pts.push(new Vector3()); this.kind.push(0); }
    const v = this.pts[this.n];
    if (ref) {
      const si = Math.sqrt(this.sq);
      v.set(x / si, y * this.sq, z / si);
    } else v.set(x, y, z);
    v.applyMatrix4(this.m);
    this.kind[this.n] = kind;
    this.n++;
  }

  get count() { return this.n; }

  world(x: number, y: number, z: number, out: Vector3): Vector3 {
    const si = Math.sqrt(this.sq);
    return out.set(x / si, y * this.sq, z / si).applyMatrix4(this.m);
  }

  lowestIndex(): number {
    let j = 0;
    for (let i = 1; i < this.n; i++) if (this.pts[i].y < this.pts[j].y) j = i;
    return j;
  }

  shift(dx: number, dy: number, dz: number) {
    for (let i = 0; i < this.n; i++) this.pts[i].add(_s.set(dx, dy, dz));
  }

  update(species: SpeciesId, p: Pose): this {
    const sp = Math.max(0, SPECIES.indexOf(species));
    this.n = 0;
    this.sq = p.sq;
    creatureMatrix(p, this.m);
    const B = SP_BODY[sp], A = SP_ARM[sp], F = SP_FOOT[sp];
    const o = OUTER[sp];
    for (const [ux, uy, uz] of DIRS) {
      const cy = uy * B[2] * o;
      const w = 1 - A[3] * Math.max(-1, Math.min(1, cy / B[2]));
      this.add(P_BODY, ux * B[1] * o * w, cy + B[0], uz * B[3] * o * w, true);
    }
    for (const side of [1, -1]) {
      const ft = side > 0 ? p.footL : p.footR;
      const st = side > 0 ? p.sideL : p.sideR;
      const cx = F[0] + st, cy = 0.07 * F[2] + ft[0], cz = F[1] + ft[1];
      const ca = Math.cos(ft[2]), sa = Math.sin(ft[2]);
      const kind = side > 0 ? P_FOOTL : P_FOOTR;
      for (const [lx, ly, lz] of [[0, -1, 0], [0, -0.7, 0.7], [0, -0.7, -0.7], [0.7, -0.7, 0], [-0.7, -0.7, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]) {
        const rx = lx * 0.088 * F[2], ry0 = ly * 0.07 * F[2], rz0 = lz * 0.108 * F[2];
        const ry = ca * ry0 - sa * rz0, rz = sa * ry0 + ca * rz0;
        const tx = 0.95534 * rx + 0.29552 * rz, tz = -0.29552 * rx + 0.95534 * rz;
        this.add(kind, side * (cx + tx), cy + ry, cz + tz, false);
      }
    }
    for (const side of [1, -1]) {
      const d = armDir(side > 0 ? p.armL : p.armR, side > 0 ? p.swingL : p.swingR, _d);
      const len = ARM_LEN * (side > 0 ? p.stretchL : p.stretchR);
      const kind = side > 0 ? P_HANDL : P_HANDR;
      const tx = A[0] + d.x * (len + ARM_TIP), ty = A[1] + d.y * (len + ARM_TIP), tz = A[2] + d.z * (len + ARM_TIP);
      this.add(kind, side * tx, ty, tz, true);
      const mx = A[0] + d.x * len, my = A[1] + d.y * len, mz = A[2] + d.z * len;
      for (const [ex, ey, ez] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        this.add(kind, side * (mx + ex * ARM_TIP), my + ey * ARM_TIP, mz + ez * ARM_TIP, true);
      }
    }
    this.gear(sp, p);
    this.add(P_HEAD, 0, B[0] + B[2], 0, true);
    return this;
  }

  private gear(sp: number, p: Pose) {
    const B = SP_BODY[sp];
    const top = B[0] + B[2];
    const flop = (p.hornL + p.hornR) / 2 - 0.45;
    const g = (x: number, y: number, z: number) => this.add(P_GEAR, x, y, z, true);
    switch (SPECIES[sp]) {
      case 'tumblenub':
        for (const side of [1, -1]) {
          const h = hornDir(side > 0 ? p.hornL : p.hornR, _h);
          g(side * (0.125 + h.x * 0.185), 0.54 + h.y * 0.185, 0.02 + h.z * 0.185);
          g(side * (0.125 + h.x * 0.09 + 0.06), 0.54 + h.y * 0.09, 0.02);
        }
        break;
      case 'puddlop': {
        const by = B[0] + 0.37, c = Math.cos(-0.5 * flop), s = Math.sin(-0.5 * flop);
        for (const [x, y] of [[0, 0.1], [-0.12, 0.1], [-0.19, 0.03], [-0.12, -0.04], [0.04, 0.0]]) g(0.025 + c * x - s * y, by + s * x + c * y, -0.02);
        break;
      }
      case 'sprig': {
        g(0, top + 0.09, 0.01);
        for (const side of [1, -1]) {
          const a = 0.95 + ((side > 0 ? p.hornL : p.hornR) - 0.45) * 1.1;
          g(side * Math.sin(a) * 0.22, top + 0.075 + Math.cos(a) * 0.22, 0.03);
          g(side * Math.sin(a) * 0.11, top + 0.075 + Math.cos(a) * 0.11 + 0.05, 0.03);
        }
        break;
      }
      case 'fuzzle':
        for (const side of [1, -1]) {
          const h = hornDir(side > 0 ? p.hornL : p.hornR, _h);
          const l = Math.hypot(h.x, h.y, 0.1);
          const tx = 0.09 + (h.x / l) * 0.2, ty = top - 0.04 + (h.y / l) * 0.2, tz = -0.02 - 0.02;
          for (const [ex, ey] of [[0, 0.078], [0.078, 0], [-0.078, 0], [0, -0.078]]) g(side * (tx + ex), ty + ey, tz);
        }
        break;
      case 'cragling': {
        const t = 0.25 * flop;
        g(Math.sin(-t) * 0.26, top - 0.04 + Math.cos(t) * 0.26, -0.01);
        g(-0.16 - Math.sin(0.56 - t) * 0.2, top - 0.06 + Math.cos(0.56 - t) * 0.2, 0.03);
        g(0.16 + Math.sin(0.5 + t) * 0.18, top - 0.07 + Math.cos(0.5 + t) * 0.18, 0.04);
        break;
      }
      case 'shroomp': {
        const c = Math.cos(0.3 * flop), s = Math.sin(0.3 * flop);
        const put = (x: number, y: number, z: number) => g(c * x - s * y, 0.44 + s * x + c * y, z);
        put(0, 0.25, 0);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          put(Math.cos(a) * 0.45, -0.02, Math.sin(a) * 0.43);
          put(Math.cos(a) * 0.32, 0.15, Math.sin(a) * 0.3);
        }
        break;
      }
      case 'unibean': {
        const dl = Math.hypot(0.6 * flop, 1, 0.22);
        g((-0.6 * flop / dl) * 0.19, top - 0.045 + (1 / dl) * 0.19, 0.04 + (0.22 / dl) * 0.19);
        break;
      }
      default: {
        const c = Math.cos(-0.4 * flop), s = Math.sin(-0.4 * flop);
        for (const [x, y] of [[0, 0.11], [0.11, 0], [-0.11, 0], [0, -0.06]]) g(0.06 + c * x - s * y, top + 0.045 + s * x + c * y, 0.02);
      }
    }
  }

  lowest(kinds?: number[]): number {
    let m = Infinity;
    for (let i = 0; i < this.n; i++) if (!kinds || kinds.includes(this.kind[i])) m = Math.min(m, this.pts[i].y);
    return m;
  }

  lowestPoint(kinds: number[], out: Vector3): Vector3 {
    let m = Infinity;
    for (let i = 0; i < this.n; i++) {
      if (!kinds.includes(this.kind[i])) continue;
      if (this.pts[i].y < m) { m = this.pts[i].y; out.copy(this.pts[i]); }
    }
    return out;
  }

  highest(kinds?: number[]): number {
    let m = -Infinity;
    for (let i = 0; i < this.n; i++) if (!kinds || kinds.includes(this.kind[i])) m = Math.max(m, this.pts[i].y);
    return m;
  }

  centroid(kind: number, out: Vector3): Vector3 {
    out.set(0, 0, 0);
    let k = 0;
    for (let i = 0; i < this.n; i++) if (this.kind[i] === kind) { out.add(this.pts[i]); k++; }
    return k ? out.multiplyScalar(1 / k) : out;
  }

  first(kind: number, out: Vector3): Vector3 {
    for (let i = 0; i < this.n; i++) if (this.kind[i] === kind) return out.copy(this.pts[i]);
    return out;
  }

  restOn(x: number, z: number, r: number): number {
    let top = -Infinity;
    for (let i = 0; i < this.n; i++) {
      const v = this.pts[i];
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < r) top = Math.max(top, v.y + Math.sqrt(r * r - d * d));
    }
    return Number.isFinite(top) ? top : this.highest() + r;
  }
}
