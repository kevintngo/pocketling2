import {
  CylinderGeometry, InstancedMesh, Material, Matrix4, Mesh, Object3D, Quaternion, SphereGeometry, Vector3, DynamicDrawUsage,
  CapsuleGeometry, TubeGeometry, Curve,
} from 'three';
import type { Field } from './shape';

const R = 0.14;
const PITCH = 0.37;
export const GRAVITY = -981;
export const CHAIN = { count: 15, angle: 0, lean: 0.35, bulge: 1.5, spread: 1.2, drop: 2.6, back: 0.1 };
const MAX_BEND = (40 * Math.PI) / 180;
const MIN_SPAN = 2 * PITCH * Math.cos(MAX_BEND / 2);
const CLASP_LEN = 0.62;
const CLASP_R = 0.16;
export const RING_R = 0.52;
const RING_WIRE = 0.056;
const RING_PAD = 0.012;
const RING_N = 24;
const RING_COS = Float32Array.from({ length: RING_N }, (_, k) => Math.cos((k / RING_N) * Math.PI * 2));
const RING_SIN = Float32Array.from({ length: RING_N }, (_, k) => Math.sin((k / RING_N) * Math.PI * 2));
const TUNNEL = 0.03;
const RING_HIT = 0.3;
const FINE = 1;
const LINK_R = 0.035;
const SEG_T = [0.25, 0.5, 0.75] as const;
const SEG_MID = [0.5] as const;
const H = 1 / 240;
const MAX_STEPS = 24;
const DAMP = Math.exp(-H * 1.6);
const STICK = 10 * H * H;
const V_SLEEP = 0.12, T_SLEEP = 0.4, W_SLEEP = 0.05, W_WAKE = 0.1, A_WAKE = 2, G_WAKE = 0.05;
const ONE = new Vector3(1, 1, 1);

class Helix extends Curve<Vector3> {
  constructor() { super(); }
  getPoint(t: number, out = new Vector3()) {
    const a = t * Math.PI * 2 * 1.85 + 0.6;
    const r = RING_R;
    return out.set(Math.cos(a) * r, Math.sin(a) * r, (t - 0.5) * RING_WIRE * 2.1);
  }
}

export class Chain {
  readonly group = new Object3D();
  readonly ring: Mesh;
  readonly ringPosition = new Vector3();
  readonly ringVelocity = new Vector3();
  readonly ringRest = new Vector3();
  readonly gravity = new Vector3(0, GRAVITY, 0);
  private readonly n: number;
  private readonly ri: number;
  private readonly m: number;
  private readonly p: Float32Array;
  private readonly q: Float32Array;
  private readonly s0: Float32Array;
  private readonly o: Float32Array;
  private readonly rel: Float32Array;
  private readonly w: Float32Array;
  private readonly rest: Float32Array;
  private readonly clasp: number;
  private readonly balls: InstancedMesh;
  private readonly links: InstancedMesh;
  private readonly barrel: Mesh;
  private readonly local = new Vector3();
  private readonly tmp = new Vector3();
  private readonly m4 = new Matrix4();
  private readonly inv = new Matrix4();
  private readonly dev = new Matrix4();
  private readonly carry = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly pinA: Vector3;
  private readonly pinB: Vector3;
  motion = 0;
  asleep = false;
  private calm = 0;
  private acc = 0;
  private frames = 0;
  private readonly qa = new Quaternion();
  private readonly ta = new Vector3();
  private readonly qb = new Quaternion();
  private readonly tb = new Vector3();
  private readonly qs = new Quaternion();
  private readonly ts = new Vector3();
  private readonly qf = new Quaternion();
  private readonly qi = new Quaternion();
  private readonly sc = new Vector3();
  private readonly hole = new Vector3();
  private readonly holePrev = new Vector3();
  private readonly holeVel = new Vector3();
  private readonly grav = new Vector3();
  private readonly gSleep = new Vector3();
  private readonly ringPrev = new Vector3();
  private ringSeen = false;
  private readonly last: Float32Array;
  private lastOk = false;
  private coarse = false;
  private readonly ra = new Vector3();
  private readonly rb = new Vector3();
  private readonly rx = new Vector3();
  private readonly ry = new Vector3();
  private readonly rz = new Vector3();
  private readonly rp = new Vector3();
  private readonly rn = new Vector3();

  constructor(material: Material, anchor: { x: number; y: number; z: number }, holeR: number, private readonly sdf: Field, count: number) {
    this.n = count;
    this.ri = count;
    this.m = Math.floor((count - 1) / 2);
    const total = count + 1;
    this.p = new Float32Array(total * 3);
    this.q = new Float32Array(total * 3);
    this.o = new Float32Array(total * 3);
    this.s0 = new Float32Array(total * 3);
    this.rel = new Float32Array(total * 3);
    this.last = new Float32Array(total * 3);
    this.w = new Float32Array(total).fill(1);
    this.rest = new Float32Array(total).fill(PITCH);
    const a = (CHAIN.angle * Math.PI) / 180, c = holeR - R - 0.02;
    this.pinA = new Vector3(anchor.x + Math.cos(a) * c, anchor.y + Math.sin(a) * c, 0.3);
    this.pinB = new Vector3(anchor.x + Math.cos(a) * c, anchor.y + Math.sin(a) * c, CHAIN.back);
    this.w[0] = 0; this.w[count - 1] = 0;
    this.rest[count - 2] = 0.3;
    this.clasp = Math.round(count * 0.22);
    this.rest[this.clasp] = CLASP_LEN;
    this.w[this.clasp] = this.w[this.clasp + 1] = 0.35;
    this.w[this.m] = this.w[this.m + 1] = 0.6;
    this.w[this.ri] = 0.22;

    const ballGeo = new SphereGeometry(R, 20, 14);
    const linkGeo = new CylinderGeometry(0.03, 0.03, 1, 6, 1, true);
    this.balls = new InstancedMesh(ballGeo, material, count);
    this.links = new InstancedMesh(linkGeo, material, count);
    this.barrel = new Mesh(new CapsuleGeometry(CLASP_R, CLASP_LEN - 2 * CLASP_R + 0.12, 6, 18), material);
    this.ring = new Mesh(new TubeGeometry(new Helix(), 220, RING_WIRE, 10, false), material);
    this.balls.instanceMatrix.setUsage(DynamicDrawUsage);
    this.links.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const o of [this.balls, this.links, this.barrel, this.ring]) o.frustumCulled = false;
    this.group.add(this.balls, this.links, this.barrel, this.ring);
  }

  reset(device: Matrix4, settle: number) {
    const a = this.pinA, b = this.pinB, n = this.n;
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1);
      const x = a.x + CHAIN.spread * Math.sin(Math.PI * s);
      const y = a.y - CHAIN.drop * Math.sin(Math.PI * s);
      const z = a.z + (b.z - a.z) * s + CHAIN.bulge * Math.sin(Math.PI * s);
      this.place(i, this.tmp.set(x, y, z).applyMatrix4(device));
    }
    const mid = (this.m) * 3;
    this.place(this.ri, this.tmp.set(this.p[mid], this.p[mid + 1] - RING_R, this.p[mid + 2]));
    this.asleep = false;
    this.lastOk = false;
    this.frames = 0;
    this.calm = 0;
    this.acc = 0;
    this.coarse = true;
    for (let s = 0; s < settle * 120; s++) {
      if (s === Math.round(Math.max(0, settle - FINE) * 120)) {
        this.coarse = false;
        if (this.asleep) this.wake(device, 1 / 120);
        this.lastOk = false;
      }
      this.step(device, 1 / 120);
    }
    this.coarse = false;
    if (!this.asleep) this.sleep(device);
    this.frames = 0;
    const k = this.ri * 3;
    this.ringRest.set(this.rel[k], this.rel[k + 1], this.rel[k + 2]);
    this.ringSeen = false;
  }

  private place(i: number, v: Vector3) {
    const k = i * 3;
    this.p[k] = this.q[k] = this.o[k] = v.x;
    this.p[k + 1] = this.q[k + 1] = this.o[k + 1] = v.y;
    this.p[k + 2] = this.q[k + 2] = this.o[k + 2] = v.z;
  }

  private forEachFree(f: (i: number) => void) {
    for (let i = 1; i < this.n - 1; i++) f(i);
    f(this.ri);
  }

  step(device: Matrix4, dt: number) {
    const p = this.p, q = this.q, o = this.o, rel = this.rel, n = this.n;
    if (!(dt > 0) && this.frames > 0) return;
    device.decompose(this.tb, this.qb, this.sc);
    const hole = this.hole.copy(this.pinA).add(this.pinB).multiplyScalar(0.5).applyMatrix4(device);
    let spin = 0, accel = 0;
    if (this.frames === 0 || dt <= 0) {
      this.qa.copy(this.qb); this.ta.copy(this.tb); this.qf.copy(this.qb);
      this.holeVel.set(0, 0, 0);
    } else {
      spin = (2 * Math.acos(Math.min(1, Math.abs(this.qf.dot(this.qb))))) / dt;
      this.tmp.copy(hole).sub(this.holePrev).divideScalar(dt);
      if (this.frames > 1) accel = this.tmp.distanceTo(this.holeVel) / dt;
      this.holeVel.copy(this.tmp);
      this.qf.copy(this.qb);
    }
    this.holePrev.copy(hole);
    this.frames++;
    const g = this.grav.set(0, -1, 0).applyQuaternion(this.qi.copy(this.qb).invert());

    if (this.asleep) {
      if (spin > W_WAKE || accel > A_WAKE || g.angleTo(this.gSleep) > G_WAKE) this.wake(device, dt);
      else {
        for (let i = 0; i <= n; i++) {
          const k = i * 3;
          const v = this.local.set(rel[k], rel[k + 1], rel[k + 2]).applyMatrix4(device);
          p[k] = q[k] = o[k] = v.x; p[k + 1] = q[k + 1] = o[k + 1] = v.y; p[k + 2] = q[k + 2] = o[k + 2] = v.z;
        }
        this.qa.copy(this.qb); this.ta.copy(this.tb);
        this.acc = 0;
        this.motion = 0;
        this.trackRing(dt);
        return;
      }
    }

    this.acc += dt;
    let steps = Math.floor(this.acc / H + 1e-9);
    if (steps > MAX_STEPS) { this.acc = MAX_STEPS * H; steps = MAX_STEPS; }
    const span = this.acc;
    if (steps > 0) this.inv.compose(this.ta, this.qa, ONE).invert();
    for (let s = 1; s <= steps; s++) {
      const f = (s * H) / span;
      this.qs.slerpQuaternions(this.qa, this.qb, f);
      this.ts.lerpVectors(this.ta, this.tb, f);
      this.dev.compose(this.ts, this.qs, ONE);
      this.carry.multiplyMatrices(this.dev, this.inv);
      this.inv.copy(this.dev).invert();
      this.substep();
    }
    if (steps > 0) {
      const f = (steps * H) / span;
      this.qa.slerp(this.qb, f);
      this.ta.lerp(this.tb, f);
      this.acc = Math.max(0, span - steps * H);
    }

    const ex = this.acc / H, s0 = this.s0;
    this.inv.copy(device).invert();
    let moved = 0;
    this.forEachFree((i) => {
      const k = i * 3;
      const v = this.local.set(p[k] + (p[k] - s0[k]) * ex, p[k + 1] + (p[k + 1] - s0[k + 1]) * ex, p[k + 2] + (p[k + 2] - s0[k + 2]) * ex)
        .applyMatrix4(this.inv);
      if (i === this.ri && this.coarse) {
        const d = this.sdf(v.x, v.y, v.z) - RING_HIT;
        if (d < 0) this.push(v, d);
      } else if (i === this.ri) {
        const a = this.m * 3, b = (this.m + 1) * 3;
        this.ringOut(v, this.ra.set(rel[a], rel[a + 1], rel[a + 2]), this.rb.set(rel[b], rel[b + 1], rel[b + 2]));
      } else this.outside(v, i);
      moved = Math.max(moved, Math.hypot(v.x - rel[k], v.y - rel[k + 1], v.z - rel[k + 2]));
      rel[k] = v.x; rel[k + 1] = v.y; rel[k + 2] = v.z;
      v.applyMatrix4(device);
      o[k] = v.x; o[k + 1] = v.y; o[k + 2] = v.z;
    });
    const A = this.local.copy(this.pinA).applyMatrix4(device);
    o[0] = A.x; o[1] = A.y; o[2] = A.z;
    const B = this.local.copy(this.pinB).applyMatrix4(device);
    const last = (n - 1) * 3;
    o[last] = B.x; o[last + 1] = B.y; o[last + 2] = B.z;

    const speed = dt > 0 ? moved / dt : 0;
    this.motion = speed / 60;
    if (speed < V_SLEEP && spin < W_SLEEP && accel < A_WAKE) this.calm += dt;
    else this.calm = 0;
    if (this.calm > T_SLEEP) this.sleep(device);
    this.trackRing(dt);
  }

  private trackRing(dt: number) {
    const k = this.ri * 3, o = this.o;
    this.ringPosition.set(o[k], o[k + 1], o[k + 2]);
    if (this.ringSeen && dt > 0) {
      this.tmp.copy(this.ringPosition).sub(this.ringPrev).divideScalar(dt);
      this.ringVelocity.lerp(this.tmp, Math.min(1, dt * 40));
    } else this.ringVelocity.set(0, 0, 0);
    if (this.asleep) this.ringVelocity.multiplyScalar(0.5);
    this.ringPrev.copy(this.ringPosition);
    this.ringSeen = true;
  }

  private sleep(device: Matrix4) {
    const p = this.p, q = this.q, o = this.o, rel = this.rel;
    this.inv.copy(device).invert();
    for (let i = 0; i <= this.n; i++) {
      const k = i * 3;
      const v = this.local.set(o[k], o[k + 1], o[k + 2]).applyMatrix4(this.inv);
      rel[k] = v.x; rel[k + 1] = v.y; rel[k + 2] = v.z;
      p[k] = q[k] = o[k]; p[k + 1] = q[k + 1] = o[k + 1]; p[k + 2] = q[k + 2] = o[k + 2];
    }
    this.s0.set(p);
    device.decompose(this.tb, this.qb, this.sc);
    this.gSleep.set(0, -1, 0).applyQuaternion(this.qi.copy(this.qb).invert());
    this.asleep = true;
    this.calm = 0;
    this.motion = 0;
  }

  private wake(device: Matrix4, dt: number) {
    const p = this.p, q = this.q, s0 = this.s0, rel = this.rel;
    const r = dt > 0 ? H / dt : 0;
    this.forEachFree((i) => {
      const k = i * 3;
      const v = this.local.set(rel[k], rel[k + 1], rel[k + 2]).applyMatrix4(device);
      q[k] = p[k] - (v.x - p[k]) * r; q[k + 1] = p[k + 1] - (v.y - p[k + 1]) * r; q[k + 2] = p[k + 2] - (v.z - p[k + 2]) * r;
      s0[k] = q[k]; s0[k + 1] = q[k + 1]; s0[k + 2] = q[k + 2];
    });
    this.asleep = false;
    this.lastOk = false;
    this.calm = 0;
    this.acc = 0;
  }

  private substep() {
    const n = this.n, p = this.p, q = this.q, w = this.w;
    const last = (n - 1) * 3;
    const gx = this.gravity.x * H * H, gy = this.gravity.y * H * H, gz = this.gravity.z * H * H;
    this.s0.set(p);
    this.forEachFree((i) => {
      const k = i * 3;
      const c = this.tmp.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(this.carry);
      const cx = c.x - p[k], cy = c.y - p[k + 1], cz = c.z - p[k + 2];
      let rx = p[k] - q[k] - cx, ry = p[k + 1] - q[k + 1] - cy, rz = p[k + 2] - q[k + 2] - cz;
      const sp = Math.hypot(rx, ry, rz);
      const keep = sp > 0 ? Math.max(0, sp * DAMP - STICK) / sp : 0;
      rx *= keep; ry *= keep; rz *= keep;
      q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2];
      p[k] += cx + rx + gx; p[k + 1] += cy + ry + gy; p[k + 2] += cz + rz + gz;
    });
    const A = this.local.copy(this.pinA).applyMatrix4(this.dev);
    q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
    p[0] = A.x; p[1] = A.y; p[2] = A.z;
    const B = this.local.copy(this.pinB).applyMatrix4(this.dev);
    q[last] = p[last]; q[last + 1] = p[last + 1]; q[last + 2] = p[last + 2];
    p[last] = B.x; p[last + 1] = B.y; p[last + 2] = B.z;
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < n - 1; i++) this.link(i, i + 1, this.rest[i], 0.88);
      this.hang();
      for (let i = 1; i < n - 1; i++) this.spread(i - 1, i + 1, i === this.clasp || i === this.clasp + 1 ? this.rest[i - 1] + this.rest[i] - 0.02 : MIN_SPAN);
      const full = it % 2 === 1;
      for (let i = 1; i < n - 1; i++) this.collide(i);
      if (full || this.coarse) this.collide(this.ri);
      if (!this.coarse) for (let i = 0; i < n - 1; i++) this.segOut(i, i === this.clasp ? CLASP_R : LINK_R, i === this.clasp);
      if (it % 2 === 0) {
        for (let i = 1; i < n - 1; i++)
          for (let j = i + 2; j < n; j++) {
            const a = i * 3, b = j * 3;
            const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= 4 * R * R || d2 < 1e-10) continue;
            const d = Math.sqrt(d2), sum = w[i] + w[j] || 1, c = (2 * R - d) / d;
            p[a] -= dx * c * (w[i] / sum); p[a + 1] -= dy * c * (w[i] / sum); p[a + 2] -= dz * c * (w[i] / sum);
            p[b] += dx * c * (w[j] / sum); p[b + 1] += dy * c * (w[j] / sum); p[b + 2] += dz * c * (w[j] / sum);
          }
      }
    }
    const seen = this.last;
    this.forEachFree((i) => {
      const k = i * 3;
      const v = this.local.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(this.inv);
      seen[k] = v.x; seen[k + 1] = v.y; seen[k + 2] = v.z;
    });
    this.lastOk = true;
  }

  private hang() {
    const p = this.p, w = this.w, a = this.m * 3, b = (this.m + 1) * 3, r = this.ri * 3;
    const mx = (p[a] + p[b]) / 2, my = (p[a + 1] + p[b + 1]) / 2, mz = (p[a + 2] + p[b + 2]) / 2;
    const dx = p[r] - mx, dy = p[r + 1] - my, dz = p[r + 2] - mz;
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const wm = (w[this.m] + w[this.m + 1]) / 4, wr = w[this.ri];
    const c = (d - RING_R) / d / (wm + wr);
    p[r] -= dx * c * wr; p[r + 1] -= dy * c * wr; p[r + 2] -= dz * c * wr;
    const h = c * 0.5 * w[this.m], h2 = c * 0.5 * w[this.m + 1];
    p[a] += dx * h; p[a + 1] += dy * h; p[a + 2] += dz * h;
    p[b] += dx * h2; p[b + 1] += dy * h2; p[b + 2] += dz * h2;
  }

  private link(i: number, j: number, len: number, slack: number) {
    const p = this.p, w = this.w, a = i * 3, b = j * 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const target = d > len ? len : d < len * slack ? len * slack : d;
    if (target === d) return;
    const sum = w[i] + w[j];
    if (sum === 0) return;
    const c = (d - target) / d;
    p[a] += dx * c * (w[i] / sum); p[a + 1] += dy * c * (w[i] / sum); p[a + 2] += dz * c * (w[i] / sum);
    p[b] -= dx * c * (w[j] / sum); p[b + 1] -= dy * c * (w[j] / sum); p[b + 2] -= dz * c * (w[j] / sum);
  }

  private spread(i: number, j: number, min: number) {
    const p = this.p, w = this.w, a = i * 3, b = j * 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    if (d >= min) return;
    const sum = w[i] + w[j];
    if (sum === 0) return;
    const c = ((d - min) / d) * 0.5;
    p[a] += dx * c * (w[i] / sum); p[a + 1] += dy * c * (w[i] / sum); p[a + 2] += dz * c * (w[i] / sum);
    p[b] -= dx * c * (w[j] / sum); p[b + 1] -= dy * c * (w[j] / sum); p[b + 2] -= dz * c * (w[j] / sum);
  }

  private radius(i: number) {
    return i === this.clasp || i === this.clasp + 1 ? CLASP_R : R;
  }

  private normal(x: number, y: number, z: number) {
    const e = 0.01, f = this.sdf, n = this.rn;
    n.set(f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e));
    return n.divideScalar(n.length() || 1);
  }

  private push(l: Vector3, d: number) {
    l.addScaledVector(this.normal(l.x, l.y, l.z), -d);
  }

  private outside(l: Vector3, i: number) {
    const d = this.sdf(l.x, l.y, l.z) - this.radius(i);
    if (d >= 0) return false;
    this.push(l, d);
    return true;
  }

  private ringOut(c: Vector3, A: Vector3, B: Vector3) {
    const f = this.sdf, reach = RING_R + RING_WIRE + RING_PAD;
    if (f(c.x, c.y, c.z) > reach + 0.05) return false;
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      const Y = this.ry.copy(A).add(B).multiplyScalar(0.5).sub(c).normalize();
      const Z = this.rz.copy(B).sub(A);
      Z.addScaledVector(Y, -Z.dot(Y));
      if (Z.lengthSq() < 1e-8) Z.set(0, 0, 1);
      Z.normalize();
      const X = this.rx.crossVectors(Y, Z);
      let worst = 0;
      for (let s = 0; s < RING_N; s++) {
        const u = RING_COS[s] * RING_R, v = RING_SIN[s] * RING_R;
        const x = c.x + X.x * u + Y.x * v, y = c.y + X.y * u + Y.y * v, z = c.z + X.z * u + Y.z * v;
        const d = f(x, y, z) - RING_WIRE - RING_PAD;
        if (d < worst) { worst = d; this.rp.set(x, y, z); }
      }
      if (worst >= 0) break;
      c.addScaledVector(this.normal(this.rp.x, this.rp.y, this.rp.z), -worst);
      hit = true;
    }
    return hit;
  }

  private collide(i: number) {
    const p = this.p, k = i * 3;
    const l = this.local.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(this.inv);
    if (i === this.ri && this.coarse) {
      const d = this.sdf(l.x, l.y, l.z) - RING_HIT;
      if (d >= 0) return;
      this.push(l, d);
    } else if (i === this.ri) {
      const a = this.m * 3, b = (this.m + 1) * 3;
      const A = this.ra.set(p[a], p[a + 1], p[a + 2]).applyMatrix4(this.inv);
      const B = this.rb.set(p[b], p[b + 1], p[b + 2]).applyMatrix4(this.inv);
      if (!this.ringOut(l, A, B)) return;
    } else {
      const r = this.radius(i), f = this.sdf;
      const d = f(l.x, l.y, l.z) - r;
      if (d >= 0) return;
      const last = this.last;
      const px = last[k], py = last[k + 1], pz = last[k + 2];
      const before = this.lastOk && !this.coarse ? f(px, py, pz) - r : -1;
      const tx = l.x, ty = l.y, tz = l.z;
      this.push(l, d);
      if (before > -TUNNEL && f((px + l.x) / 2, (py + l.y) / 2, (pz + l.z) / 2) - r < -TUNNEL) {
        let lo = 0, hi = 1;
        for (let s = 0; s < 10; s++) {
          const t = (lo + hi) / 2;
          if (f(px + (tx - px) * t, py + (ty - py) * t, pz + (tz - pz) * t) - r < 0) hi = t;
          else lo = t;
        }
        const cx = px + (tx - px) * lo, cy = py + (ty - py) * lo, cz = pz + (tz - pz) * lo;
        const n = this.normal(cx, cy, cz), ox = l.x - tx, oy = l.y - ty, oz = l.z - tz;
        if ((n.x * ox + n.y * oy + n.z * oz) / (Math.hypot(ox, oy, oz) || 1) < -0.3) l.set(cx, cy, cz);
      }
    }
    l.applyMatrix4(this.dev);
    const q = this.q;
    p[k] = l.x; p[k + 1] = l.y; p[k + 2] = l.z;
    q[k] += (p[k] - q[k]) * 0.15; q[k + 1] += (p[k + 1] - q[k + 1]) * 0.15; q[k + 2] += (p[k + 2] - q[k + 2]) * 0.15;
  }

  private segOut(i: number, rad: number, dense: boolean) {
    const p = this.p, w = this.w, f = this.sdf, j = i + 1;
    const a = i * 3, b = j * 3;
    const A = this.ra.set(p[a], p[a + 1], p[a + 2]).applyMatrix4(this.inv);
    const B = this.rb.set(p[b], p[b + 1], p[b + 2]).applyMatrix4(this.inv);
    const ts = dense || A.distanceTo(B) > this.rest[i] * 1.2 ? SEG_T : SEG_MID;
    let hit = false;
    for (const t of ts) {
      const m = this.rp.lerpVectors(A, B, t);
      const d = f(m.x, m.y, m.z) - rad;
      if (d >= 0) continue;
      const wa = w[i] * (1 - t), wb = w[j] * t, sum = wa * (1 - t) + wb * t;
      if (sum < 1e-6) continue;
      const x0 = m.x, y0 = m.y, z0 = m.z;
      this.push(m, d);
      const k = 1 / sum, dx = (m.x - x0) * k, dy = (m.y - y0) * k, dz = (m.z - z0) * k;
      A.x += dx * wa; A.y += dy * wa; A.z += dz * wa;
      B.x += dx * wb; B.y += dy * wb; B.z += dz * wb;
      hit = true;
    }
    if (!hit) return;
    A.applyMatrix4(this.dev); B.applyMatrix4(this.dev);
    p[a] = A.x; p[a + 1] = A.y; p[a + 2] = A.z;
    p[b] = B.x; p[b + 1] = B.y; p[b + 2] = B.z;
  }

  sync() {
    const p = this.o, n = this.n, c = this.clasp;
    const dir = new Vector3(), mid = new Vector3(), s = new Vector3(1, 1, 1);
    const hidden = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) {
      if (i === c || i === c + 1) this.balls.setMatrixAt(i, hidden);
      else { this.m4.makeTranslation(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); this.balls.setMatrixAt(i, this.m4); }
      if (i === n - 1) { this.links.setMatrixAt(i, hidden); continue; }
      const j = i + 1;
      dir.set(p[j * 3] - p[i * 3], p[j * 3 + 1] - p[i * 3 + 1], p[j * 3 + 2] - p[i * 3 + 2]);
      const len = dir.length() || 1e-6;
      mid.set(p[i * 3] + dir.x / 2, p[i * 3 + 1] + dir.y / 2, p[i * 3 + 2] + dir.z / 2);
      this.quat.setFromUnitVectors(this.up, dir.multiplyScalar(1 / len));
      if (i === c) {
        this.barrel.position.copy(mid);
        this.barrel.quaternion.copy(this.quat);
        this.links.setMatrixAt(i, hidden);
        continue;
      }
      s.set(1, len, 1);
      this.m4.compose(mid, this.quat, s);
      this.links.setMatrixAt(i, this.m4);
    }
    this.balls.instanceMatrix.needsUpdate = true;
    this.links.instanceMatrix.needsUpdate = true;
    const a = this.m * 3, b = (this.m + 1) * 3, r = this.ri * 3;
    const Y = new Vector3((p[a] + p[b]) / 2 - p[r], (p[a + 1] + p[b + 1]) / 2 - p[r + 1], (p[a + 2] + p[b + 2]) / 2 - p[r + 2]).normalize();
    const Z = new Vector3(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
    Z.addScaledVector(Y, -Z.dot(Y));
    if (Z.lengthSq() < 1e-8) Z.set(0, 0, 1);
    Z.normalize();
    const X = new Vector3().crossVectors(Y, Z);
    this.m4.makeBasis(X, Y, Z);
    this.ring.quaternion.setFromRotationMatrix(this.m4);
    this.ring.position.set(p[r], p[r + 1], p[r + 2]);
  }
}
