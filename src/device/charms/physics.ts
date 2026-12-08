import { Quaternion, Vector3, Vector4 } from 'three';
import { DROP, dropLength, JUMP, LINK, SPLIT, type HangFrame } from './view';
import type { CharmModel } from './model';

export interface SimHost {
  ringPosition: Vector3;
  ringVelocity: Vector3;
  gravity: Vector3;
  facing?: Quaternion;
  pushOut(p: Vector3, radius: number): void;
}

const H = 1 / 240;
const MAX_STEPS = 24;
const ITER = 6;
const SWING_DAMP = Math.exp(-H * 2.1);
const SETTLE_DAMP = Math.exp(-H * 14);
const STICK = 7 * H * H;
const TW_K = (2 * Math.PI * 1.6) ** 2;
const TW_DAMP = Math.exp(-H * 3.6);
const TW_STICK = 0.25 * H * H;
const TW_INERTIA = 6;
const TW_LIMIT = 0.7;
const AIR = Math.exp(-H * 0.4);
const V_CALM = 1.5, W_CALM = 0.5, T_SLEEP = 0.35, A_WAKE = 6, G_WAKE = 0.01;
const V_QUIET = 0.2, W_QUIET = 0.1, T_QUIET = 1.5;
const HELD_POS = 0.012, HELD_TW = 0.03, T_HELD = 2;
const PSI_GAP = (2 * JUMP.wire + 0.04) / SPLIT.R;
const PSI_STICK = 0.002;
const SLOT_Z = [0.03, -0.03, 0.03];
const SLOT_TWIST = [-0.2, 0.05, 0.24];
const DEPTH_BIAS = 0.6;
const CLEAR = 0.03;
const SKIN = 0.06;
const AIMS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (let i = -5; i <= 12; i++) for (let j = -6; j <= 11; j++) {
    const a = i * 0.05, az = j * 0.06;
    out.push([Math.tan(a), az, Math.abs(a) + Math.abs(az) * (az < 0 ? 2 : 1.2)]);
  }
  return out.sort((p, q) => p[2] - q[2]);
})();
const REACH = 2.3;
const REACH_W = 1.6;
const LEFT = 0.3;
const LEFT_W = 3;
const BEAM = 14;
const REACH_CAP = 2.75;
const REACH_CAP_W = 12;
const OCC_W = 0.9;
const OCC_HIDE = 0.35;
const OCC_HIDE_W = 4;
const MOVE_W = 0.35;
const SETTLE_POS = 0.004;
const NEAR_RING = 0.35;
const SETTLE_TW = 0.004;
const FADE_TIME = 0.24;
const FACE_HZ = 1.5;
const FACE_K = (2 * Math.PI * FACE_HZ) ** 2;
const FACE_D = 2 * 0.72 * 2 * Math.PI * FACE_HZ;
const FACE_WAKE = 0.03;
const FACE_LAG = 0.5;
const TILT_WAKE = 0.03;
const TILT_LO = 0.08, TILT_HI = 0.45;

export class Body {
  readonly C = new Vector3();
  readonly Cp = new Vector3();
  readonly P = new Vector3();
  readonly Pp = new Vector3();
  psi = 0;
  tw = 0;
  twp = 0;
  rest = 0;
  readonly L: number;
  readonly gScale: number;
  readonly invMass: number;
  readonly kTw2: number;
  readonly couple: number;
  state: 'hang' | 'drop' = 'hang';
  fade = 1;
  delay = 0;
  settle = false;
  placed = false;
  readonly u = new Vector3(0, 1, 0);
  readonly F = new Vector3(0, 0, 1);
  readonly X = new Vector3(1, 0, 0);
  readonly rC = new Vector3();
  readonly rP = new Vector3();
  rTw = 0;
  readonly ru = new Vector3(0, 1, 0);
  readonly rF = new Vector3(0, 0, 1);
  readonly rX = new Vector3(1, 0, 0);
  readonly relC = new Vector3();
  readonly relP = new Vector3();
  readonly aim = new Vector3(0, 1, 0);
  readonly world: Vector3[];
  readonly colliders: Vector4[];
  readonly ring: Vector4[];
  readonly bound: number;
  readonly calmC = new Vector3();
  calmTw = 0;
  readonly heldC = new Vector3();
  heldTw = 0;

  constructor(readonly model: CharmModel, readonly frame: HangFrame, readonly slot: number) {
    const m = model.meta;
    this.L = frame.hangLen + LINK + dropLength(slot);
    const k = m.gyrSwing;
    this.gScale = (this.L * this.L) / (this.L * this.L + k * k);
    this.invMass = 1 / Math.max(0.3, m.mass);
    this.kTw2 = Math.max(0.04, m.gyrTwist * m.gyrTwist) * TW_INERTIA;
    let h = 0;
    for (const ch of model.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
    this.couple = (((h >>> 3) % 1000) / 1000 - 0.5) * 2.4;
    this.rest = SLOT_TWIST[slot] + (((h >>> 9) % 1000) / 1000 - 0.5) * 0.12;
    const top = frame.hangLen + JUMP.R - JUMP.wire;
    const extra: Vector4[] = [];
    const drop = dropLength(slot);
    const y0 = frame.hangLen + 2 * JUMP.R - 2 * JUMP.wire;
    const near: Vector4[] = [];
    const put = (c: Vector4) => (y0 + drop + JUMP.wire - c.y >= NEAR_RING ? extra : near).push(c);
    for (let k = 0; k < 8; k++) put(new Vector4(0, top + Math.cos((k * Math.PI) / 4) * JUMP.R, Math.sin((k * Math.PI) / 4) * JUMP.R, JUMP.wire + 0.015));
    for (let y = y0 + 0.08; y < y0 + drop - 0.04; y += 0.18) put(new Vector4(0, y, 0, DROP.width + DROP.wire));
    put(new Vector4(0, y0 + drop - 0.06, 0, DROP.wire + 0.02));
    this.ring = near;
    this.colliders = [...frame.colliders, ...extra];
    let bound = frame.bound;
    for (const c of extra) bound = Math.max(bound, Math.hypot(c.x, c.y, c.z) + c.w);
    this.bound = bound;
    this.world = this.colliders.map(() => new Vector3());
  }
}

interface Pose { aim: number; psi: number; tw: number; pts: Float32Array; reach: number; left: number; cost: number; cx: number; cy: number; cz: number; box: [number, number, number, number] }

function overlap(a: readonly number[], b: readonly number[], az: number, bz: number) {
  const ix = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
  const iy = Math.min(a[3], b[3]) - Math.max(a[2], b[2]);
  if (ix <= 0 || iy <= 0) return 0;
  const back = az < bz ? a : b;
  return (ix * iy) / Math.max(1e-3, (back[1] - back[0]) * (back[3] - back[2]));
}

const TW_KICK = 0.03;
const MU = 0.6;
const GRIP_LO = 0.2, GRIP_HI = 0.5;
function clampTw(x: number) { return Math.max(-TW_KICK, Math.min(TW_KICK, x)); }

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _q = new Vector3();
const _iq = new Quaternion();

export class CharmSim {
  readonly slots: (Body | null)[] = [];
  readonly drops: Body[] = [];
  onGone: ((b: Body) => void) | null = null;
  asleep = false;
  started = false;
  maxStep = 0;
  private acc = 0;
  private calm = 0;
  private quiet = 0;
  private held = 0;
  private readonly Oa = new Vector3();
  private readonly Ob = new Vector3();
  private readonly Os = new Vector3();
  private readonly OsPrev = new Vector3();
  private readonly vPrev = new Vector3();
  private readonly g = new Vector3(0, -981, 0);
  private gLen = 981;
  private readonly gSleep = new Vector3(0, -1, 0);
  private readonly down = new Vector3(0, -1, 0);
  private readonly side = new Vector3(1, 0, 0);
  private readonly nrm = new Vector3(0, 0, 1);
  private readonly up = new Vector3(0, 1, 0);
  private readonly face = new Vector3(0, 0, 1);
  private readonly faceT = new Vector3(0, 0, 1);
  private readonly faceSleep = new Vector3(0, 0, 1);
  private faceW = 0;
  private readonly gToy = new Vector3(0, -1, 0);
  private readonly gPlan = new Vector3(0, -1, 0);
  private readonly gToySleep = new Vector3(0, -1, 0);
  private tilt = 0;
  private lean = 0;
  private host: SimHost | null = null;
  private frameAccel = 0;
  private settling = false;
  private readonly hang: Body[] = [];
  private readonly ord: Body[] = [];

  constructor(count: number) {
    for (let i = 0; i < count; i++) this.slots.push(null);
  }

  add(b: Body, delay: number, hold = false) {
    b.delay = delay;
    b.settle = !this.started || hold;
    this.slots[b.slot] = b;
    if (this.started && b.delay <= 0 && !hold) this.activate(b);
    this.asleep = false;
    this.calm = this.quiet = this.held = 0;
  }

  remove(slot: number) {
    const b = this.slots[slot];
    if (!b) return;
    this.slots[slot] = null;
    this.onGone?.(b);
  }

  settleNow() {
    if (!this.started || !this.host) return false;
    for (const b of this.drops) this.onGone?.(b);
    this.drops.length = 0;
    for (const b of this.slots) if (b) { b.delay = 0; b.placed = false; }
    this.face.copy(this.faceT);
    this.faceW = 0;
    this.basis();
    this.Oa.copy(this.Ob); this.Os.copy(this.Ob); this.OsPrev.copy(this.Ob);
    this.acc = 0;
    this.presettle();
    this.output(0);
    return true;
  }

  release(slot: number) {
    const b = this.slots[slot];
    if (!b) return;
    this.slots[slot] = null;
    if (b.delay > 0 || !this.started) { this.onGone?.(b); return; }
    b.state = 'drop';
    this.drops.push(b);
    this.plan();
    this.asleep = false;
    this.calm = this.quiet = this.held = 0;
  }

  get moving() { return !this.asleep; }

  get pending() {
    for (const b of this.slots) if (b && b.delay > 0) return true;
    return false;
  }

  step(dt: number, host: SimHost): boolean {
    this.host = host;
    dt = Math.min(0.1, Math.max(0, dt));
    this.g.copy(host.gravity);
    this.gLen = this.g.length();
    this.aimFace(host);
    this.basis();
    this.Ob.copy(host.ringPosition);
    if (!this.started) {
      this.started = true;
      this.face.copy(this.faceT);
      this.faceW = 0;
      this.basis();
      this.Oa.copy(this.Ob); this.Os.copy(this.Ob); this.OsPrev.copy(this.Ob);
      this.vPrev.copy(host.ringVelocity);
      this.presettle();
      this.output(0);
      return !this.asleep;
    }
    this.frameAccel = dt > 0 ? _a.copy(host.ringVelocity).sub(this.vPrev).length() / dt : 0;
    this.vPrev.copy(host.ringVelocity);
    for (const b of this.slots) if (b && b.delay > 0) {
      b.delay -= dt;
      if (b.delay <= 0) { this.activate(b); this.asleep = false; this.calm = this.quiet = this.held = 0; }
    }
    if (this.asleep) {
      if (!this.shouldWake()) {
        for (const b of this.slots) if (b && b.delay <= 0) {
          b.C.copy(this.Ob).add(b.relC); b.Cp.copy(b.C);
          b.P.copy(this.Ob).add(b.relP); b.Pp.copy(b.P);
          b.rC.copy(b.C); b.rP.copy(b.P); b.rTw = b.tw;
        }
        this.Oa.copy(this.Ob); this.Os.copy(this.Ob); this.OsPrev.copy(this.Ob);
        this.acc = 0;
        return this.pending;
      }
      this.wake(host.ringVelocity);
    }
    this.acc += dt;
    let steps = Math.floor(this.acc / H + 1e-9);
    if (steps > MAX_STEPS) { steps = MAX_STEPS; this.acc = steps * H; }
    const span = this.acc;
    for (let s = 1; s <= steps; s++) {
      _q.lerpVectors(this.Oa, this.Ob, (s * H) / span);
      this.substep(_q);
      if (this.asleep) break;
    }
    if (this.asleep) {
      this.Oa.copy(this.Ob); this.acc = 0;
      for (const b of this.slots) if (b && b.delay <= 0) { b.rC.copy(this.Ob).add(b.relC); b.rP.copy(this.Ob).add(b.relP); b.rTw = b.tw; }
      return this.pending;
    }
    if (steps > 0) {
      this.Oa.lerp(this.Ob, (steps * H) / span);
      this.acc = Math.max(0, span - steps * H);
    }
    this.output(this.acc / H);
    return true;
  }

  private aimFace(host: SimHost) {
    const up = this.up.copy(this.g);
    if (up.lengthSq() < 1e-6) up.set(0, -1, 0);
    up.normalize().negate();
    const q = host.facing;
    const f = _b.set(0, 0, 1), x = _c.set(1, 0, 0);
    if (q) { f.applyQuaternion(q); x.applyQuaternion(q); }
    f.addScaledVector(up, -f.dot(up));
    x.addScaledVector(up, -x.dot(up));
    const t = this.faceT.crossVectors(x, up).add(f);
    if (t.lengthSq() < 1e-6) t.set(0, 0, 1).addScaledVector(up, -up.z);
    t.normalize();
    if (q) this.gToy.copy(up).negate().applyQuaternion(_iq.copy(q).invert());
    else this.gToy.copy(this.gPlan);
    const a = Math.acos(Math.max(-1, Math.min(1, this.gToy.dot(this.gPlan))));
    const k = Math.max(0, Math.min(1, (a - TILT_LO) / (TILT_HI - TILT_LO)));
    this.tilt = k * k * (3 - 2 * k);
    const u = Math.acos(Math.max(-1, Math.min(1, -this.gToy.y)));
    const e = q ? Math.max(0, Math.min(1, (u - TILT_LO) / (TILT_HI - TILT_LO))) : 0;
    this.lean = e * e * (3 - 2 * e);
  }

  private turn() {
    const f = this.face, t = this.faceT, up = this.up;
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() < 1e-8) f.copy(t);
    f.normalize();
    const a = Math.atan2(_b.crossVectors(f, t).dot(up), f.dot(t));
    this.faceW += (FACE_K * a - FACE_D * this.faceW) * H;
    let r = this.faceW * H;
    if (Math.abs(a - r) > FACE_LAG) r = a - Math.sign(a - r) * FACE_LAG;
    _b.crossVectors(up, f);
    f.multiplyScalar(Math.cos(r)).addScaledVector(_b, Math.sin(r)).normalize();
    this.basis();
  }

  private basis() {
    const n = this.nrm.copy(this.face);
    const d = this.down.copy(this.g);
    if (d.lengthSq() < 1e-6) d.set(0, -1, 0);
    d.normalize();
    d.addScaledVector(n, -d.dot(n));
    if (d.lengthSq() < 1e-6) d.set(0, -1, 0);
    d.normalize();
    this.side.crossVectors(n, d);
  }

  private ringPoint(O: Vector3, psi: number, slot: number, out: Vector3) {
    return out.copy(O).addScaledVector(this.down, Math.cos(psi) * SPLIT.R).addScaledVector(this.side, Math.sin(psi) * SPLIT.R).addScaledVector(this.nrm, SLOT_Z[slot]);
  }

  private activate(b: Body) {
    b.delay = 0;
    this.plan();
    this.ringPoint(this.Os, b.psi, b.slot, b.P);
    b.Pp.copy(b.P);
    const sgn = b.slot === 0 ? -1 : b.slot === 2 ? 1 : (b.couple > 0 ? 1 : -1);
    const len = b.settle ? b.L : b.L - 0.32;
    b.tw = b.twp = b.settle ? b.rest : b.rest + 0.45 * sgn;
    this.aimDir(b, _q);
    b.C.copy(b.P).addScaledVector(_q, len);
    b.Cp.copy(b.C);
    if (!b.settle) b.Cp.addScaledVector(this.side, -7 * sgn * H).addScaledVector(this.nrm, 3 * H);
    this.frames(b);
    b.placed = true;
  }

  private aimDir(b: Body, out: Vector3) {
    return out.copy(this.side).multiplyScalar(b.aim.x).addScaledVector(this.down, b.aim.y).addScaledVector(this.nrm, b.aim.z).normalize();
  }

  private plan() {
    const live = this.slots.filter((o): o is Body => !!o && o.state === 'hang');
    if (!live.length) return;
    this.gPlan.copy(this.gToy);
    this.tilt = 0;
    const saved = live.map((o) => [o.C.clone(), o.P.clone(), o.tw, o.psi] as const);
    const out = this.outward();
    const opts = live.map((b, i) => this.options(b, out, b.placed ? saved[i][0] : null));
    const pen = (r: number) => REACH_W * Math.max(0, r - REACH) + REACH_CAP_W * Math.max(0, r - REACH_CAP);
    let beams: { pick: number[]; reach: number; cost: number }[] = [{ pick: [], reach: -Infinity, cost: 0 }];
    for (let k = 0; k < live.length; k++) {
      const next: { pick: number[]; reach: number; cost: number }[] = [];
      for (let loose = 0; loose < 2 && !next.length; loose++) {
        for (const s of beams) {
          for (let i = 0; i < opts[k].length; i++) {
            const o = opts[k][i];
            const reach = Math.max(s.reach, o.reach);
            let cost = s.cost - (s.pick.length ? pen(s.reach) : 0) + pen(reach) + o.cost;
            for (let m = 0; m < s.pick.length; m++) cost += OCC_W * this.hidden(opts[m][s.pick[m]], o);
            if (next.length >= BEAM && cost >= next[next.length - 1].cost) continue;
            if (!loose && s.pick.some((j, m) => this.clash(opts[m][j], o, live[m], live[k]))) continue;
            let at = next.length;
            while (at > 0 && next[at - 1].cost > cost) at--;
            next.splice(at, 0, { pick: [...s.pick, i], reach, cost });
            if (next.length > BEAM) next.pop();
          }
        }
      }
      beams = next;
    }
    let chosen = beams[0];
    for (const cand of beams) {
      live.forEach((b, k) => b.aim.set(AIMS[opts[k][cand.pick[k]].aim][0] * out, 1, AIMS[opts[k][cand.pick[k]].aim][1]).normalize());
      this.spread(live);
      if (live.some((b) => this.shellHit(b))) continue;
      let ok = true;
      for (let i = 0; i < live.length && ok; i++) for (let j = i + 1; j < live.length && ok; j++) if (this.touching(live[i], live[j], CLEAR * 0.5)) ok = false;
      if (ok) { chosen = cand; break; }
    }
    live.forEach((b, k) => b.aim.set(AIMS[opts[k][chosen.pick[k]].aim][0] * out, 1, AIMS[opts[k][chosen.pick[k]].aim][1]).normalize());
    this.spread(live);
    this.rest(live);
    live.forEach((o, i) => {
      if (!o.placed) return;
      o.C.copy(saved[i][0]); o.P.copy(saved[i][1]); o.tw = saved[i][2]; o.psi = saved[i][3];
      this.frames(o);
    });
  }

  private outward() {
    const host = this.host;
    if (!host) return 1;
    const inside = (s: number) => {
      _a.copy(this.Os).addScaledVector(this.side, s * 0.8);
      _b.copy(_a);
      host.pushOut(_b, 0.01);
      return _a.distanceToSquared(_b) > 1e-8;
    };
    const l = inside(-1), r = inside(1);
    return r && !l ? -1 : 1;
  }

  private options(b: Body, out: number, was: Vector3 | null): Pose[] {
    const list: Pose[] = [];
    const cs = b.colliders;
    const own = b.frame.colliders.length;
    for (let k = 0; k < AIMS.length; k++) {
      b.aim.set(AIMS[k][0] * out, 1, AIMS[k][1]).normalize();
      this.pose(b);
      if (this.shellHit(b)) continue;
      const pts = new Float32Array(cs.length * 3);
      let reach = -Infinity, left = Infinity;
      const box: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < cs.length; i++) {
        const p = b.world[i];
        pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z;
        _a.copy(p).sub(this.Os);
        const x = _a.dot(this.side) * out, y = -_a.dot(this.down), r = cs[i].w;
        reach = Math.max(reach, x + r);
        left = Math.min(left, x - r);
        if (i < own) { box[0] = Math.min(box[0], x - r); box[1] = Math.max(box[1], x + r); box[2] = Math.min(box[2], y - r); box[3] = Math.max(box[3], y + r); }
      }
      const cost = AIMS[k][2] + LEFT_W * Math.max(0, -LEFT - left) + (was ? MOVE_W * was.distanceTo(b.C) : 0);
      list.push({ aim: k, psi: b.psi, tw: b.tw, pts, reach, left, cost, cx: b.C.x, cy: b.C.y, cz: b.C.z, box });
    }
    if (!list.length) {
      b.aim.set(AIMS[AIMS.length - 1][0] * out, 1, AIMS[AIMS.length - 1][1]).normalize();
      this.pose(b);
      list.push({ aim: AIMS.length - 1, psi: b.psi, tw: b.tw, pts: new Float32Array(b.world.flatMap((p) => [p.x, p.y, p.z])), reach: 9, left: 0, cost: 99, cx: b.C.x, cy: b.C.y, cz: b.C.z, box: [0, 0, 0, 0] });
    }
    return list.sort((p, q) => p.cost - q.cost);
  }

  private hidden(a: Pose, b: Pose) {
    const f = overlap(a.box, b.box, a.cz, b.cz);
    return f + (OCC_HIDE_W / OCC_W) * Math.max(0, f - OCC_HIDE);
  }

  private rest(live: Body[]) {
    const chosen = live.map((b) => b.aim.clone());
    const order = live.map((_, i) => i).sort((i, j) => chosen[j].y - chosen[i].y);
    const blocked = (b: Body) => this.shellHit(b) || live.some((o) => o !== b && this.touching(b, o, CLEAR * 0.5));
    for (const i of order) {
      const b = live[i];
      const psi = b.psi;
      let lo = 0, hi = 1;
      for (let it = 0; it < 9; it++) {
        const t = (lo + hi) / 2;
        b.aim.set(chosen[i].x * t, chosen[i].y * t + (1 - t), chosen[i].z * t).normalize();
        this.poseAt(b, psi);
        if (blocked(b)) lo = t; else hi = t;
      }
      b.aim.set(chosen[i].x * hi, chosen[i].y * hi + (1 - hi), chosen[i].z * hi).normalize();
      this.poseAt(b, psi);
    }
    this.spread(live);
    let ok = !live.some((b) => this.shellHit(b));
    for (let i = 0; i < live.length && ok; i++) for (let j = i + 1; j < live.length && ok; j++) if (this.touching(live[i], live[j], CLEAR * 0.25)) ok = false;
    if (!ok) {
      live.forEach((b, i) => b.aim.copy(chosen[i]));
      this.spread(live);
    }
  }

  private clash(a: Pose, b: Pose, ba: Body, bb: Body) {
    const reach = ba.bound + bb.bound + CLEAR;
    const dx = a.cx - b.cx, dy = a.cy - b.cy, dz = a.cz - b.cz;
    if (dx * dx + dy * dy + dz * dz > reach * reach) return false;
    const ca = ba.colliders, cb = bb.colliders;
    for (let i = 0; i < ca.length; i++) {
      const x = a.pts[i * 3], y = a.pts[i * 3 + 1], z = a.pts[i * 3 + 2];
      for (let j = 0; j < cb.length; j++) {
        const r = ca[i].w + cb[j].w + CLEAR;
        const ex = x - b.pts[j * 3], ey = y - b.pts[j * 3 + 1], ez = z - b.pts[j * 3 + 2];
        if (ex * ex + ey * ey + ez * ez < r * r) return true;
      }
    }
    return false;
  }

  private pose(b: Body) {
    let psi = 0;
    for (let i = 0; i < 4; i++) psi = this.poseAt(b, psi);
    this.poseAt(b, psi);
  }

  private poseAt(b: Body, psi: number) {
    b.tw = b.rest;
    b.psi = psi;
    this.aimDir(b, _q);
    this.ringPoint(this.Os, psi, b.slot, b.P);
    b.C.copy(b.P).addScaledVector(_q, b.L);
    this.frames(b);
    const cs = b.colliders;
    for (let i = 0; i < cs.length; i++) this.colliderWorld(b, cs[i], b.world[i]);
    _a.copy(b.C).sub(this.Os);
    return Math.atan2(_a.dot(this.side), _a.dot(this.down));
  }

  private spread(live: Body[]) {
    const want = live.map(() => 0);
    const psi = live.map(() => 0);
    for (let it = 0; it < 8; it++) {
      live.forEach((b, i) => { want[i] = this.poseAt(b, psi[i]); });
      const order = live.map((_, i) => i).sort((i, j) => want[i] - want[j]);
      const p = order.map((i) => want[i]);
      for (let pass = 0; pass < 12; pass++) {
        for (let i = 0; i < p.length - 1; i++) {
          const gap = p[i + 1] - p[i] - PSI_GAP;
          if (gap < 0) { p[i] += gap * 0.5; p[i + 1] -= gap * 0.5; }
        }
      }
      order.forEach((i, k) => { psi[i] = p[k]; });
    }
    live.forEach((b, i) => this.poseAt(b, psi[i]));
  }

  private touching(a: Body, b: Body, margin: number) {
    const reach = a.bound + b.bound + margin;
    if (a.C.distanceToSquared(b.C) > reach * reach) return false;
    const ca = a.colliders, cb = b.colliders;
    for (let i = 0; i < ca.length; i++) for (let j = 0; j < cb.length; j++) {
      const r = ca[i].w + cb[j].w + margin;
      if (a.world[i].distanceToSquared(b.world[j]) < r * r) return true;
    }
    return false;
  }

  private shellHit(b: Body) {
    const host = this.host;
    if (!host) return false;
    _c.copy(b.C);
    host.pushOut(_c, b.bound + SKIN + 0.02);
    if (_c.distanceToSquared(b.C) < 1e-12) return false;
    for (let i = 0; i < b.colliders.length; i++) {
      _d.copy(b.world[i]);
      host.pushOut(_d, b.colliders[i].w + SKIN + 0.02);
      if (_d.distanceToSquared(b.world[i]) > 1e-8) return true;
    }
    for (const c of b.ring) {
      this.colliderWorld(b, c, _c);
      _d.copy(_c);
      host.pushOut(_d, c.w + 0.005);
      if (_d.distanceToSquared(_c) > 1e-8) return true;
    }
    return false;
  }

  private presettle() {
    for (const i of [1, 0, 2]) { const b = this.slots[i]; if (b) { b.settle = true; this.activate(b); b.settle = false; } }
    this.asleep = false;
    this.calm = this.quiet = this.held = 0;
    this.settling = true;
    for (let i = 0; i < 240 * 4 && !this.asleep; i++) this.substep(this.Ob);
    this.settling = false;
    for (let i = 0; i < 240 * 3 && !this.asleep; i++) this.substep(this.Ob);
    if (!this.asleep) this.sleep();
  }

  private shouldWake() {
    if (this.drops.length) return true;
    if (this.frameAccel > A_WAKE) return true;
    if (this.faceT.dot(this.faceSleep) < Math.cos(FACE_WAKE)) return true;
    if (this.gToy.dot(this.gToySleep) < Math.cos(TILT_WAKE)) return true;
    _a.copy(this.g).normalize();
    if (_a.angleTo(this.gSleep) > G_WAKE) return true;
    const host = this.host!;
    for (const b of this.slots) {
      if (!b || b.delay > 0) continue;
      _b.copy(this.Ob).add(b.relC);
      _c.copy(_b);
      host.pushOut(_c, b.bound);
      if (_c.distanceToSquared(_b) < 1e-12) continue;
      b.C.copy(_b); b.P.copy(this.Ob).add(b.relP);
      this.frames(b);
      for (const c of b.colliders) {
        this.colliderWorld(b, c, _c);
        _d.copy(_c);
        host.pushOut(_d, c.w);
        if (_d.distanceToSquared(_c) > 4e-6) return true;
      }
    }
    return false;
  }

  private sleep() {
    for (const b of this.slots) if (b && b.delay <= 0) {
      b.relC.copy(b.C).sub(this.Os);
      b.relP.copy(b.P).sub(this.Os);
      b.Cp.copy(b.C); b.Pp.copy(b.P); b.twp = b.tw;
    }
    this.gSleep.copy(this.g).normalize();
    this.faceSleep.copy(this.face);
    this.gToySleep.copy(this.gToy);
    this.faceW = 0;
    this.asleep = true;
    this.calm = this.quiet = this.held = 0;
  }

  private wake(v: Vector3) {
    for (const b of this.slots) if (b && b.delay <= 0) {
      b.C.copy(this.Ob).add(b.relC); b.Cp.copy(b.C).addScaledVector(v, -H);
      b.P.copy(this.Ob).add(b.relP); b.Pp.copy(b.P).addScaledVector(v, -H);
    }
    this.Os.copy(this.Ob);
    this.OsPrev.copy(this.Ob).addScaledVector(v, -H);
    this.Oa.copy(this.Ob);
    this.acc = 0;
    this.asleep = false;
    this.calm = this.quiet = this.held = 0;
  }

  private frames(b: Body) {
    const u = b.u.copy(b.P).sub(b.C);
    const l = u.length();
    if (l < 1e-6) u.copy(this.down).negate(); else u.multiplyScalar(1 / l);
    const F = _a.copy(this.nrm).addScaledVector(u, -u.dot(this.nrm));
    if (F.lengthSq() < 0.04) F.addScaledVector(this.down, 0.3).addScaledVector(u, -u.dot(_b.copy(this.down).multiplyScalar(0.3)));
    F.normalize();
    _b.crossVectors(u, F);
    const c = Math.cos(b.tw), s = Math.sin(b.tw);
    b.F.copy(F).multiplyScalar(c).addScaledVector(_b, s).normalize();
    b.X.crossVectors(u, b.F);
  }

  private colliderWorld(b: Body, c: Vector4, out: Vector3) {
    return out.copy(b.C).addScaledVector(b.X, c.x).addScaledVector(b.u, c.y).addScaledVector(b.F, c.z);
  }

  private substep(at: Vector3) {
    this.OsPrev.copy(this.Os);
    const O = this.Os.copy(at);
    this.turn();
    const g = this.g;
    const hang = this.hang;
    hang.length = 0;
    for (const b of this.slots) if (b && b.delay <= 0) hang.push(b);
    for (const b of hang) {
      _a.copy(b.C).sub(O);
      const target = Math.atan2(_a.dot(this.side), _a.dot(this.down));
      const dp = target - b.psi;
      if (Math.abs(dp) > PSI_STICK) b.psi += (dp - Math.sign(dp) * PSI_STICK) * 0.3;
    }
    const ord = this.ord;
    ord.length = 0;
    for (const b of hang) ord.push(b);
    ord.sort((a, c) => a.psi - c.psi);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < ord.length - 1; i++) {
        const a = ord[i], c = ord[i + 1];
        const gap = c.psi - a.psi - PSI_GAP;
        if (gap < 0) { a.psi += gap * 0.5; c.psi -= gap * 0.5; }
      }
    }
    for (const b of hang) {
      b.Pp.copy(b.P);
      this.ringPoint(O, b.psi, b.slot, b.P);
      this.host!.pushOut(b.P, JUMP.wire + 0.015);
      const vP = _b.copy(b.P).sub(b.Pp);
      const vr = _c.copy(b.C).sub(b.Cp).sub(vP).multiplyScalar(this.settling ? SETTLE_DAMP : SWING_DAMP);
      const m = vr.length();
      if (m > 0) vr.multiplyScalar(Math.max(0, m - STICK) / m);
      const vx = vr.dot(b.X) / H, vf = vr.dot(b.F) / H;
      const twA = b.couple * (vx * vf) / (Math.hypot(vx, vf) + 3);
      b.Cp.copy(b.C);
      _d.copy(this.side).multiplyScalar(b.aim.x).addScaledVector(this.down, b.aim.y).addScaledVector(this.nrm, b.aim.z);
      if (this.tilt > 0) _d.lerp(this.down, this.tilt).normalize();
      b.C.add(vP).add(vr).addScaledVector(_d, this.gLen * b.gScale * H * H);
      let w = (b.tw - b.twp) * (this.settling ? SETTLE_DAMP : TW_DAMP);
      const wm = Math.abs(w);
      w = wm > TW_STICK ? w - Math.sign(w) * TW_STICK : 0;
      b.twp = b.tw;
      b.tw += w + (-TW_K * (b.tw - b.rest) + twA) * H * H;
    }
    for (const b of this.drops) {
      const v = _a.copy(b.C).sub(b.Cp).multiplyScalar(AIR);
      b.Cp.copy(b.C);
      b.C.add(v).addScaledVector(g, H * H);
      const w = (b.tw - b.twp) * AIR;
      b.twp = b.tw;
      b.tw += w;
      b.Pp.copy(b.P);
      b.P.add(_b.copy(b.C).sub(b.Cp));
      b.fade -= H / FADE_TIME;
    }
    for (let it = 0; it < ITER; it++) {
      for (const b of hang) {
        const d = _a.copy(b.C).sub(b.P);
        const l = d.length();
        if (l > b.L) b.C.copy(b.P).addScaledVector(d, b.L / l);
        else if (l < b.L * 0.78 && l > 1e-6) b.C.copy(b.P).addScaledVector(d, (b.L * 0.78) / l);
        this.frames(b);
      }
      for (const b of this.drops) this.frames(b);
      for (const b of hang) this.shell(b);
      for (const b of this.drops) this.shell(b);
      for (let i = 0; i < hang.length; i++) for (let j = i + 1; j < hang.length; j++) this.pair(hang[i], hang[j]);
      for (const b of hang) {
        const e = b.tw - b.rest;
        if (Math.abs(e) > TW_LIMIT) {
          b.tw = b.rest + Math.sign(e) * TW_LIMIT;
          if ((b.tw - b.twp) * e > 0) b.twp = b.tw;
        }
      }
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const b = this.drops[i];
      if (b.fade <= 0) { this.drops.splice(i, 1); this.onGone?.(b); }
    }
    let maxV = 0, maxW = 0;
    for (const b of hang) {
      _a.copy(b.C).sub(b.Cp).sub(_b.copy(b.P).sub(b.Pp));
      maxV = Math.max(maxV, _a.length() / H);
      maxW = Math.max(maxW, Math.abs(b.tw - b.twp) / H);
    }
    this.maxStep = maxV;
    const still = Math.abs(this.faceW) < 0.02 && this.face.dot(this.faceT) > 1 - 2e-5;
    let calm = still && this.drops.length === 0 && this.frameAccel < A_WAKE && maxV < V_CALM && maxW < W_CALM;
    if (calm) {
      for (const b of hang) {
        _a.copy(b.C).sub(O);
        if (_a.distanceToSquared(b.calmC) > SETTLE_POS * SETTLE_POS || Math.abs(b.tw - b.calmTw) > SETTLE_TW) calm = false;
      }
    }
    if (calm) this.calm += H;
    else {
      this.calm = 0;
      for (const b of hang) { b.calmC.copy(b.C).sub(O); b.calmTw = b.tw; }
    }
    if (still && this.drops.length === 0 && this.frameAccel < A_WAKE && maxV < V_QUIET && maxW < W_QUIET) this.quiet += H;
    else this.quiet = 0;
    let held = still && this.drops.length === 0 && this.frameAccel < A_WAKE;
    if (held) {
      for (const b of hang) {
        _a.copy(b.C).sub(O);
        if (_a.distanceToSquared(b.heldC) > HELD_POS * HELD_POS || Math.abs(b.tw - b.heldTw) > HELD_TW) held = false;
      }
    }
    if (held) this.held += H;
    else {
      this.held = 0;
      for (const b of hang) { b.heldC.copy(b.C).sub(O); b.heldTw = b.tw; }
    }
    if (this.calm >= T_SLEEP || this.quiet >= T_QUIET || this.held >= T_HELD) this.sleep();
  }

  private shell(b: Body) {
    const host = this.host!;
    _a.copy(b.C);
    host.pushOut(_a, b.bound + SKIN);
    if (_a.distanceToSquared(b.C) < 1e-14) return;
    const cs = b.colliders, n = cs.length;
    for (let k = 0; k < n + b.ring.length; k++) {
      const c = k < n ? cs[k] : b.ring[k - n];
      this.colliderWorld(b, c, _b);
      _c.copy(_b);
      host.pushOut(_c, c.w + (k < n ? SKIN : 0));
      const dx = _c.x - _b.x, dy = _c.y - _b.y, dz = _c.z - _b.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 1e-14) continue;
      const dl = Math.sqrt(d2);
      _d.set(dx / dl, dy / dl, dz / dl);
      const r = _q.copy(_b).sub(b.C);
      const arm = _a.crossVectors(r, _d).dot(b.u);
      const w = 1 + (arm * arm) / b.kTw2;
      b.C.addScaledVector(_d, dl / w);
      b.tw += clampTw(((arm / b.kTw2) * dl) / w);
      const s = this.lean * Math.max(0, Math.min(1, (_d.dot(this.up) - GRIP_LO) / (GRIP_HI - GRIP_LO)));
      const vt = _a.copy(b.C).sub(b.Cp);
      if (s > 0) vt.addScaledVector(_c.copy(b.P).sub(b.Pp), -s);
      vt.addScaledVector(_d, -vt.dot(_d));
      const m = vt.length(), lim = MU * s * dl;
      b.Cp.addScaledVector(vt, m <= lim ? 1 : Math.max(0.12, lim / m));
    }
  }

  private pair(a: Body, b: Body) {
    const ab = a.bound + b.bound;
    if (a.C.distanceToSquared(b.C) > ab * ab) return;
    const ca = a.colliders, cb = b.colliders;
    for (let i = 0; i < ca.length; i++) this.colliderWorld(a, ca[i], a.world[i]);
    for (let j = 0; j < cb.length; j++) this.colliderWorld(b, cb[j], b.world[j]);
    for (let i = 0; i < ca.length; i++) {
      for (let j = 0; j < cb.length; j++) {
        const pa = a.world[i], pb = b.world[j];
        const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
        const rr = ca[i].w + cb[j].w;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-12) continue;
        const dist = Math.sqrt(d2);
        const n = _d.set(dx / dist, dy / dist, dz / dist);
        const ux = n.x, uy = n.y, uz = n.z;
        const nz = n.dot(this.nrm);
        n.addScaledVector(this.nrm, -nz * (1 - DEPTH_BIAS)).normalize();
        const pen = (rr - dist) / Math.max(0.35, n.x * ux + n.y * uy + n.z * uz);
        const ra = _q.copy(pa).sub(a.C);
        const armA = _a.crossVectors(ra, n).dot(a.u);
        const rb = _q.copy(pb).sub(b.C);
        const armB = _a.crossVectors(rb, n).dot(b.u);
        const wa = a.invMass * (1 + (armA * armA) / a.kTw2);
        const wb = b.invMass * (1 + (armB * armB) / b.kTw2);
        const lam = pen / (wa + wb);
        const sa = lam * a.invMass, sb = lam * b.invMass;
        a.C.addScaledVector(n, -sa);
        b.C.addScaledVector(n, sb);
        a.tw -= clampTw((armA / a.kTw2) * sa);
        b.tw += clampTw((armB / b.kTw2) * sb);
        for (const p of a.world) p.addScaledVector(n, -sa);
        for (const p of b.world) p.addScaledVector(n, sb);
      }
    }
  }

  private output(ex: number) {
    const O = this.Ob;
    for (const b of this.slots) {
      if (!b || b.delay > 0) continue;
      this.extrap(b, O, ex);
    }
    for (const b of this.drops) this.extrap(b, O, ex);
  }

  private extrap(b: Body, O: Vector3, ex: number) {
    _a.copy(b.C).sub(this.Os);
    _b.copy(b.Cp).sub(this.OsPrev);
    b.rC.copy(O).add(_a).addScaledVector(_a.sub(_b), ex);
    _a.copy(b.P).sub(this.Os);
    _b.copy(b.Pp).sub(this.OsPrev);
    b.rP.copy(O).add(_a).addScaledVector(_a.sub(_b), ex);
    b.rTw = b.tw + (b.tw - b.twp) * ex;
  }

  renderFrame(b: Body) {
    const u = b.ru.copy(b.rP).sub(b.rC);
    const l = u.length();
    if (l < 1e-6) u.copy(this.down).negate(); else u.multiplyScalar(1 / l);
    const F = _a.copy(this.nrm).addScaledVector(u, -u.dot(this.nrm));
    if (F.lengthSq() < 0.04) F.addScaledVector(this.down, 0.3);
    F.normalize();
    _b.crossVectors(u, F);
    const c = Math.cos(b.rTw), s = Math.sin(b.rTw);
    b.rF.copy(F).multiplyScalar(c).addScaledVector(_b, s).normalize();
    b.rX.crossVectors(u, b.rF);
    return b;
  }
}
