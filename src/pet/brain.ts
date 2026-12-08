import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import type { ActionKey, PetEvent, SpeciesId } from '../contract';
import { EYE, neutralPose, neutralProps } from './pose';
import type { Pose, Props } from './pose';
import { Care, GAINS, THRESH } from './care';
import type { Mood } from './care';
import type { World } from './world';
import { LCD_CELLS } from '../contract';
import { P_BODY, P_FOOTL, P_FOOTR, P_GEAR, P_HANDL, P_HANDR, P_HEAD, Rig, SP_BODY, SP_FACE } from './skeleton';
import { SPECIES } from '../contract';

export const FPS = 12;
const DT = 1 / FPS;
const TAU = Math.PI * 2;
const GRAVITY = 6.5;
const HEAD = 0.42;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const irnd = (a: number, b: number) => Math.floor(rnd(a, b + 1));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const HOP: [number, number][] = [
  [0.88, 0], [0.8, 0], [1.17, 0.05], [1.1, 0.12], [1.03, 0.155], [1.0, 0.165], [1.03, 0.14], [1.09, 0.07],
  [0.79, 0], [1.07, 0], [0.97, 0], [1.0, 0],
];

const _ax = new Vector3();
const _q = new Quaternion();
const _v = new Vector3();
const _m3 = new Matrix3();
const _m4 = new Matrix4();

class Faller {
  p = new Vector3();
  v = new Vector3();
  rest = false;
  impact = -1;
  bounces = 0;
  spin = new Quaternion();
  contain = true;
  constructor(public world: World, public radius: number, public bounce: number, public roll = false) {}
  step(): boolean {
    let hit = false;
    const n = 6, h = DT / n;
    for (let i = 0; i < n; i++) {
      if (this.rest) break;
      this.v.y -= GRAVITY * h;
      this.p.addScaledVector(this.v, h);
      const g = this.roll ? this.radius : 0;
      if (this.p.y < g) {
        this.p.y = g;
        if (this.v.y < -0.35) {
          this.v.y *= -this.bounce; hit = true; this.bounces++;
          const k = this.roll ? 0.55 : 0.8;
          this.v.x *= k; this.v.z *= k;
        } else {
          this.v.y = 0;
          const k = Math.max(0, 1 - (this.roll ? 2.6 : 8) * h);
          this.v.x *= k; this.v.z *= k;
          if (Math.hypot(this.v.x, this.v.z) < 0.03) { this.rest = true; this.v.set(0, 0, 0); }
        }
      }
      if (this.contain && this.p.y < this.radius + 0.06) {
        const pa = this.world.patch, m = this.radius * 0.6;
        if (this.p.x < pa.x0 + m) { this.p.x = pa.x0 + m; if (this.v.x < 0) this.v.x *= -0.6; }
        if (this.p.x > pa.x1 - m) { this.p.x = pa.x1 - m; if (this.v.x > 0) this.v.x *= -0.6; }
        if (this.p.z < pa.z0 + m) { this.p.z = pa.z0 + m; if (this.v.z < 0) this.v.z *= -0.6; }
        if (this.p.z > pa.z1 - m) { this.p.z = pa.z1 - m; if (this.v.z > 0) this.v.z *= -0.6; }
      }
      if (this.roll) {
        const sp = Math.hypot(this.v.x, this.v.z);
        if (sp > 1e-4) {
          _ax.set(this.v.z, 0, -this.v.x).normalize();
          _q.setFromAxisAngle(_ax, (sp * h) / this.radius);
          this.spin.premultiply(_q);
        }
      }
    }
    if (hit) this.impact = 0;
    else if (this.impact >= 0) this.impact++;
    return hit;
  }
  launch(vx: number, vy: number, vz: number) { this.v.set(vx, vy, vz); this.rest = false; }
}

interface Action {
  name: string;
  f: number;
  step(b: Brain): boolean;
  end?(b: Brain): void;
  soft?: boolean;
}

interface Finger {
  on: boolean; u: number; v: number; down: number; path: number; rub: number; lastRub: number;
  startedOnBody: boolean;
}

export class Brain {
  pose: Pose = neutralPose();
  props: Props = neutralProps();
  frame = 0;
  x = 0;
  z = 0;
  yaw = 0.35;
  act: Action | null = null;
  mood: Mood = 'content';
  species: SpeciesId;
  nextSpecies: SpeciesId | null = null;
  emit: (e: PetEvent) => void = () => undefined;

  gx = 0; gy = 0; gtx = 0; gty = 0; nextLook = 20;
  noLook = false; noBlink = false;
  blinkF = -1; nextBlink = 40;
  flop = 0; flopV = 0; tailW = 0; tailV = 0;
  prevSq = 1; prevHop = 0; prevVy = 0; prevYaw = 0.35; prevRoll = 0; prevPitch = 0;
  walkPh = 0;
  nextIdle = 50;
  tiltRoll = 0; tiltPitch = 0; leanR = 0; leanP = 0; dizzyMeter = 0;
  finger: Finger = { on: false, u: 0, v: 0, down: 0, path: 0, rub: 0, lastRub: -99, startedOnBody: false };
  petting = false;
  lastPetJoy = -999;
  bubbleT = 0;
  boing = -1;
  cheer = false;
  photoHeld = false;
  noLean = false;
  queued: ActionKey | null = null;
  queuedAt = 0;
  danceN = 0;
  trickN = 0;
  readonly rig = new Rig();
  egg: { cracks: number; hatch: number; wobT: number; wobA: number; next: number; selfWobs: number } | null = null;

  constructor(public care: Care, public world: World, species: SpeciesId) {
    this.species = species;
    this.mood = care.mood();
    [this.x, this.z] = world.home();
    if (!care.hatched) this.egg = { cracks: 0, hatch: -1, wobT: -99, wobA: 0, next: 10, selfWobs: 0 };
  }

  get busy(): boolean { return !!this.act && !this.act.soft; }

  start(a: Action) {
    const prev = this.act;
    this.act = a;
    prev?.end?.(this);
  }

  setWorld(w: World) {
    this.world = w;
    [this.x, this.z] = w.clampWalk(this.x, this.z);
  }

  step() {
    this.frame++;
    this.mood = this.care.mood();
    const p = this.pose;
    Object.assign(p, neutralPose());
    p.footL = [0, 0, 0];
    p.footR = [0, 0, 0];
    this.noLook = this.noBlink = this.noLean = false;
    this.props.bubble = 0;
    this.props.bubblePop = 0;
    this.props.dizzy = 0;
    this.props.flash = 0;
    const bu = this.props.burst;
    if (bu.age >= 0 && ++bu.age > 9) bu.age = -1;
    const pf = this.props.puff;
    if (pf.age >= 0 && ++pf.age > 11) pf.age = -1;
    this.stepConfetti();
    this.stepSoap();
    if (this.egg) {
      this.eggStep(p);
      if (this.egg) return;
      Object.assign(p, neutralPose());
      p.footL = [0, 0, 0];
      p.footR = [0, 0, 0];
    }
    if (this.cheer && !this.busy) {
      this.cheer = false;
      if (this.mood === 'asleep') this.spawnConfetti();
      else this.start(new Celebrate());
    }
    if (this.queued && !this.busy) {
      const k = this.queued;
      this.queued = null;
      if (this.frame - this.queuedAt < 12 * FPS) this.press(k);
    }
    this.baseline(p);
    if (this.act) {
      const a = this.act;
      const done = a.step(this);
      a.f++;
      if (done && this.act === a) { this.act = null; a.end?.(this); }
    } else this.idle(p);
    this.finish(p);
  }

  private baseline(p: Pose) {
    const t = this.frame * DT;
    p.x = this.x; p.z = this.z; p.yaw = this.yaw;
    const asleep = this.mood === 'asleep';
    const breath = Math.sin((t * TAU) / (asleep ? 3.6 : 2.4));
    p.sq = 1 + (asleep ? 0.035 : 0.018) * breath;
    let horn = 0.42;
    switch (this.mood) {
      case 'happy': horn = 0.3; p.mouthCurve = 0.7; break;
      case 'content': horn = 0.42; p.mouthCurve = 0.3; break;
      case 'hungry': horn = 0.95; p.sq -= 0.06; p.pitch = 0.08; p.mouthCurve = -0.55; p.armL = p.armR = -0.3; break;
      case 'tired': horn = 0.88; p.sq -= 0.05; p.lid = 0.62; p.roll = 0.06 * Math.sin(t * 1.4); p.pitch = 0.05 + 0.03 * Math.sin(t * 0.7); p.mouthOpen = 0.1; p.mouthWide = 0.7; p.mouthCurve = 0; p.gazeY = -0.3; break;
      case 'neglected': horn = 1.2; p.sq -= 0.1; p.pitch = 0.1; p.lid = 0.32; p.mouthCurve = -0.7; p.tailLift = -0.25; p.armL = p.armR = -0.35; p.gazeY = -0.4; break;
      case 'asleep': horn = 0.86; p.sq -= 0.08; p.eyeMode = EYE.sleep; p.mouthCurve = 0.25; p.armL = p.armR = -0.2; p.tailLift = -0.2; break;
    }
    p.hornL = p.hornR = horn;
  }

  homeYaw(): number {
    const [hx] = this.world.home();
    const off = this.x - hx;
    if (this.mood === 'neglected') return off >= 0 ? 0.85 : -0.85;
    if (this.mood === 'asleep') return off > 0.1 ? -0.2 : 0.2;
    if (this.mood === 'tired') return off > 0.08 ? -0.2 : 0.2;
    return off > 0.08 ? -0.38 : 0.38;
  }

  private idle(p: Pose) {
    const t = this.frame * DT;
    const f = this.finger;
    if (f.on && !this.petting && !f.startedOnBody && this.mood !== 'asleep' && this.mood !== 'neglected') {
      const w = this.fingerWorld(f.u, f.v);
      this.lookAt(w.look);
      const want = Math.atan2(w.look.x - this.x, w.look.z - this.z);
      this.turnToward(lerp(this.yaw, want, 0.6), 0.25);
      if (this.frame - f.down > 7 && w.ground) {
        const [tx, tz] = this.world.clampWalk(w.ground[0], w.ground[1]);
        if (Math.hypot(tx - this.x, tz - this.z) > 0.08) this.start(new WalkTo(tx, tz, 0.42, 2.8, true));
      }
      return;
    }
    this.turnToward(this.homeYaw() + (this.mood === 'neglected' ? 0 : this.gx * 0.22), this.mood === 'neglected' ? 0.12 : 0.1);
    if (Math.abs(wrap(this.homeYaw() - this.yaw)) > 0.25 && this.mood !== 'asleep') this.stepPose(0.45);
    this.lookIdle();
    if (this.mood === 'happy') {
      const k = Math.sin(t * TAU * 1.15);
      p.hop += Math.max(0, k) * 0.016;
      p.sq += 0.04 * k;
      p.mouthWide = 1.15;
      if (this.frame % 50 < 6) { p.eyeMode = EYE.happy; p.blush = 0.4; this.noBlink = true; }
    }
    if (this.mood === 'asleep') this.sleepBubble();
    if (--this.nextIdle <= 0) this.idleFidget();
  }

  private wanderTarget(speed: number, cadence: number): WalkTo {
    const [hx, hz] = this.world.home();
    const [tx, tz] = this.world.clampWalk(hx + rnd(-0.7, 0.7), hz + rnd(-0.55, 0.3));
    return new WalkTo(tx, tz, speed, cadence);
  }

  private idleFidget() {
    const m = this.mood;
    const r = Math.random();
    switch (m) {
      case 'happy':
        this.start(r < 0.4 ? new Hop(r < 0.12 ? 2 : 1) : r < 0.75 ? this.wanderTarget(0.38, 2.8) : new LookAround());
        this.nextIdle = irnd(36, 72);
        break;
      case 'content':
        this.start(r < 0.4 ? this.wanderTarget(0.34, 2.4) : r < 0.7 ? new LookAround() : new WeightShift());
        this.nextIdle = irnd(48, 110);
        break;
      case 'hungry':
        this.start(r < 0.6 ? new Rumble() : r < 0.8 ? new WeightShift() : this.wanderTarget(0.24, 2.4));
        this.nextIdle = irnd(48, 84);
        break;
      case 'tired':
        this.start(r < 0.6 ? new Yawn() : new Nod());
        this.nextIdle = irnd(48, 84);
        break;
      case 'neglected':
        this.start(r < 0.7 ? new GlanceBack() : new WeightShift());
        this.nextIdle = irnd(72, 140);
        break;
      case 'asleep':
        if (r < 0.3) this.start(new Stir());
        this.nextIdle = irnd(180, 360);
        break;
    }
  }

  private lookIdle() {
    if (this.frame < this.nextLook) return;
    const r = Math.random();
    if (this.mood === 'asleep') { this.gtx = 0; this.gty = 0; }
    else if (this.mood === 'hungry' && r < 0.35) { this.gtx = rnd(-0.2, 0.2); this.gty = -1; }
    else if (this.mood === 'neglected') { this.gtx = rnd(-0.6, 0.6); this.gty = rnd(-0.8, -0.3); }
    else if (r < 0.45) this.lookAt(this.world.camPos);
    else { this.gtx = rnd(-1, 1); this.gty = rnd(-0.6, 0.5); }
    this.nextLook = this.frame + irnd(16, 46);
  }

  private sleepBubble() {
    const period = 3.6 * FPS, n = 3, cycle = n * period + 14;
    const c = this.bubbleT++ % cycle;
    if (c >= n * period + 1) return;
    if (c >= n * period) { this.props.bubble = 0.085; this.props.bubblePop = 1; return; }
    const breath = Math.sin((this.frame * DT * TAU) / 3.6);
    this.props.bubble = 0.028 + 0.045 * (c / (n * period)) + 0.014 * breath;
  }

  private eggStep(p: Pose) {
    const e = this.egg!;
    p.x = this.x; p.z = this.z; p.yaw = 0.35;
    p.sq = 1 + 0.012 * Math.sin((this.frame * DT * TAU) / 2.4);
    if (e.hatch < 0 && this.frame >= e.next) {
      e.selfWobs++;
      this.wobble(0.09 + 0.02 * e.selfWobs);
      if (e.selfWobs >= 2) this.crack();
      e.next = this.frame + irnd(10, 13);
    }
    const k = this.frame - e.wobT;
    if (k < 20) p.roll = e.wobA * Math.sin(k * 1.6) * Math.exp(-k * 0.2);
    if (e.hatch >= 0) {
      const h = e.hatch++;
      p.roll = (h % 2 ? 1 : -1) * (0.05 + 0.012 * h);
      p.sq *= 1 + 0.05 * Math.sin(h * 2.1);
      if (h >= 9) { this.hatchOut(); return; }
    }
    this.props.egg = 1 + Math.min(1, e.cracks / 3);
  }

  private wobble(a: number) {
    const e = this.egg!;
    e.wobT = this.frame;
    e.wobA = a * (Math.random() < 0.5 ? -1 : 1);
  }

  private crack() {
    const e = this.egg!;
    if (e.hatch >= 0) return;
    e.cracks++;
    if (e.cracks >= 3) e.hatch = 0;
  }

  knock() {
    const e = this.egg;
    if (!e || e.hatch >= 0 || this.frame - e.wobT < 4) return;
    this.wobble(0.2);
    this.crack();
    e.next = Math.max(e.next, this.frame + 10);
  }

  private hatchOut() {
    Object.assign(this.props.burst, { age: 0, x: this.x, y: 0.3, z: this.z });
    this.props.egg = 0;
    this.egg = null;
    this.care.hatched = true;
    this.care.save();
    this.yaw = 0.3;
    this.start(new Hatch(this));
    this.emit('hatch');
  }

  recover() {
    this.act = null;
    [this.x, this.z] = this.world.home();
    this.yaw = this.prevYaw = 0.35;
    this.gx = this.gy = this.gtx = this.gty = 0;
    this.flop = this.flopV = this.tailW = this.tailV = 0;
    this.prevSq = 1; this.prevHop = 0; this.prevVy = 0;
    this.walkPh = 0;
    this.tiltRoll = this.tiltPitch = this.leanR = this.leanP = 0;
    this.dizzyMeter = 0;
    this.finger.on = false;
    this.petting = false;
    this.photoHeld = false;
    this.queued = null;
    this.prevRoll = this.prevPitch = 0;
    const fresh = neutralProps();
    fresh.egg = this.props.egg;
    this.props = fresh;
    if (!Number.isFinite(this.frame)) this.frame = 0;
  }

  private finish(p: Pose) {
    if (this.boing >= 0) {
      p.sq *= [0.9, 1.07, 0.97, 1.01][this.boing] ?? 1;
      if (++this.boing > 3) this.boing = -1;
    }
    const vy = p.hop - this.prevHop;
    const ay = vy - this.prevVy;
    this.flopV += -this.flop * 0.42 - this.flopV * 0.36 - (p.sq - this.prevSq) * 1.5 - ay * 5;
    this.flop = clamp(this.flop + this.flopV, -0.5, 0.7);
    p.hornL = clamp(p.hornL + this.flop, 0.05, 1.6);
    p.hornR = clamp(p.hornR + this.flop, 0.05, 1.6);
    const dyaw = wrap(p.yaw - this.prevYaw);
    const dRoll = p.roll - this.prevRoll, dPitch = p.pitch - this.prevPitch;
    this.flopV += Math.min(0.5, (Math.abs(dRoll) + Math.abs(dPitch)) * 0.35 + Math.abs(dyaw) * 0.2);
    this.prevRoll = p.roll; this.prevPitch = p.pitch;
    this.tailV += -this.tailW * 0.4 - this.tailV * 0.3 - dyaw * 1.4;
    this.tailW = clamp(this.tailW + this.tailV, -1, 1);
    p.tail += this.tailW;
    this.prevSq = p.sq; this.prevHop = p.hop; this.prevVy = vy; this.prevYaw = p.yaw;

    if (this.frame >= this.nextBlink) {
      this.blinkF = 0;
      this.nextBlink = this.frame + (Math.random() < 0.2 ? 5 : irnd(30, 72));
    }
    if (this.blinkF >= 0) {
      const seq = [0.5, 0, 0.55];
      if (!this.noBlink && p.eyeMode === EYE.open) p.eyeOpen = Math.min(p.eyeOpen, seq[this.blinkF]);
      if (++this.blinkF >= seq.length) this.blinkF = -1;
    }
    if (!this.noLook) {
      this.gx += (this.gtx - this.gx) * 0.65;
      this.gy += (this.gty - this.gy) * 0.65;
    }
    p.gazeX = clamp(p.gazeX + this.gx, -1, 1);
    p.gazeY = clamp(p.gazeY + this.gy, -1, 1);
    this.leanR += (this.tiltRoll - this.leanR) * 0.45;
    this.leanP += (this.tiltPitch - this.leanP) * 0.45;
    if (!this.noLean) {
      p.roll += this.leanR;
      p.pitch += this.leanP;
    }
    for (const h of this.props.hearts) {
      if (!h.on) continue;
      h.age++;
      h.y += 0.03;
      h.x += Math.sin(h.age * 1.4) * 0.008;
      h.size = h.age < 3 ? [0.05, 0.085, 0.1][h.age] : h.age > 12 ? h.size * 0.72 : 0.1;
      if (h.age > 16) h.on = false;
    }
  }

  turnToward(target: number, rate: number): boolean {
    const d = wrap(target - this.yaw);
    this.yaw = wrap(this.yaw + clamp(d, -rate, rate));
    this.pose.yaw = this.yaw;
    return Math.abs(d) <= rate;
  }

  walkStep(tx: number, tz: number, speed: number, cadence: number, mx?: number, mz?: number): boolean {
    const dx = tx - this.x, dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.015) return true;
    const want = Math.atan2(dx, dz);
    const aligned = this.turnToward(want, 0.32) || Math.abs(wrap(want - this.yaw)) < 0.7;
    this.walkPh += TAU * cadence * DT * 0.5;
    if (aligned) {
      const v = Math.min(speed * DT, dist);
      [this.x, this.z] = this.world.clampWalk(this.x + (dx / dist) * v, this.z + (dz / dist) * v, mx, mz);
      this.pose.x = this.x; this.pose.z = this.z;
      this.stepPose(1);
    } else this.stepPose(0.5);
    if (Math.hypot(tx - this.x, tz - this.z) > dist - 1e-4 && dist < 0.05) return true;
    return false;
  }

  stepPose(amount: number) {
    const p = this.pose, ph = this.walkPh;
    const s = Math.sin(ph), c = Math.cos(ph);
    p.footL = [Math.max(0, s) * 0.05 * amount, c * 0.045 * amount, Math.max(0, s) * 0.5 * amount];
    p.footR = [Math.max(0, -s) * 0.05 * amount, -c * 0.045 * amount, Math.max(0, -s) * 0.5 * amount];
    p.roll += -s * 0.1 * amount;
    p.hop += Math.abs(s) * 0.016 * amount;
    p.sq += -0.035 * Math.cos(2 * ph) * amount;
    p.swingL = c * 0.6 * amount;
    p.swingR = -c * 0.6 * amount;
    p.armL += 0.15 * amount; p.armR += 0.15 * amount;
  }

  hopPose(f: number, scale = 1): boolean {
    if (f >= HOP.length) return true;
    const [s, h] = HOP[f];
    this.pose.sq *= lerp(1, s, scale);
    this.pose.hop += h * scale;
    if (h > 0.08) { this.pose.armL += 0.7 * scale; this.pose.armR += 0.7 * scale; }
    return false;
  }

  lookAt(w: Vector3) {
    const hx = w.x - this.x, hy = w.y - HEAD * this.pose.scale, hz = w.z - this.z;
    const c = Math.cos(-this.yaw), s = Math.sin(-this.yaw);
    const lx = c * hx + s * hz, lz = -s * hx + c * hz;
    this.gtx = clamp(Math.atan2(lx, Math.max(lz, 0.05)) / 0.9, -1, 1);
    this.gty = clamp(Math.atan2(hy, Math.hypot(lx, lz)) / 0.6, -1, 1);
  }

  spawnHeart(side = Math.random() < 0.5 ? -1 : 1) {
    const h = this.props.hearts.find((x) => !x.on);
    if (!h) return;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = side * 0.28, lz = 0.05;
    h.on = true;
    h.x = this.x + c * lx + s * lz;
    h.z = this.z - s * lx + c * lz;
    h.y = 0.62;
    h.size = 0.05;
    h.age = 0;
  }

  spawnConfetti() {
    const w = this.world;
    const list = this.props.confetti;
    list.forEach((c, i) => {
      const k = i / list.length;
      const z = lerp(w.patch.z0 - 0.4, w.patch.z1 + 0.3, (i * 0.618) % 1);
      const y = w.topY(z, 4) + rnd(0, 0.7) + k * 0.15;
      const x0 = w.offscreenX(-1, y, z, -0.15), x1 = w.offscreenX(1, y, z, -0.15);
      Object.assign(c, {
        on: true, x: lerp(x0, x1, rnd(0.02, 0.98)), y, z,
        vx: rnd(-0.15, 0.15), vy: rnd(-1.3, -0.9), vz: 0,
        rot: rnd(0, TAU), spin: rnd(-1.4, 1.4) * (i % 2 ? 1 : -1), flip: rnd(0, TAU), flipV: rnd(2.2, 3.4),
        colour: i % 5, landed: -1, life: irnd(5, 12), w: rnd(0.07, 0.09), h: rnd(0.038, 0.048),
      });
    });
  }

  private stepConfetti() {
    for (const c of this.props.confetti) {
      if (!c.on) continue;
      if (c.landed >= 0) {
        if (++c.landed > c.life) c.on = false;
        continue;
      }
      const ph = c.flip;
      c.vy += (-1.15 - c.vy) * 0.35;
      c.x += (c.vx + 0.22 * Math.cos(ph)) * DT;
      c.y += c.vy * DT;
      c.z += c.vz * DT;
      c.rot += c.spin * DT;
      c.flip += c.flipV * DT * TAU * 0.5;
      if (c.y <= 0) { c.y = 0; c.landed = 0; c.flip = 0; }
    }
  }

  private stepSoap() {
    const P = this.props, w = this.world;
    for (const s of P.soap) {
      if (!s.on) continue;
      s.age++;
      s.x += (s.vx + 0.06 * Math.sin(s.age * 0.5 + s.wob)) * DT;
      s.y += (s.vy + 0.03 * Math.sin(s.age * 0.37 + s.wob * 2)) * DT;
      s.z += s.vz * DT;
      if (s.age > 8 && !w.onScreen(_v.set(s.x, s.y, s.z), s.r * 1.4)) s.on = false;
    }
    for (const q of P.pops) if (q.age >= 0 && ++q.age > 3) q.age = -1;
    for (const k of P.sparks) if (k.on && ++k.age > k.life) k.on = false;
    for (const d of P.drops) {
      if (!d.on) continue;
      d.age++;
      d.vy -= GRAVITY * DT;
      d.x += d.vx * DT; d.y += d.vy * DT; d.z += d.vz * DT;
      if (d.y < 0 || d.age > 14) d.on = false;
    }
  }

  popAt(x: number, y: number, z: number, r: number) {
    const q = this.props.pops.find((o) => o.age < 0) ?? this.props.pops[0];
    Object.assign(q, { age: 0, x, y, z, r });
  }

  spark(x: number, y: number, z: number, size: number, life = 10) {
    const k = this.props.sparks.find((o) => !o.on);
    if (k) Object.assign(k, { on: true, x, y, z, age: 0, size, life });
  }

  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const d = this.props.drops.find((o) => !o.on);
    if (d) Object.assign(d, { on: true, x, y, z, vx, vy, vz, age: 0 });
  }

  rigged(): Rig { return this.rig.update(this.species, this.pose); }

  pinPoint(i: number, to: Vector3) {
    const p = this.pose, r = this.rigged();
    const v = r.pts[i];
    p.x += to.x - v.x; p.hop += to.y - v.y; p.z += to.z - v.z;
    r.shift(to.x - v.x, to.y - v.y, to.z - v.z);
  }

  roll(c: { idx: number; w: Vector3 }) {
    const p = this.pose, r = this.rigged();
    if (c.idx >= 0) {
      const v = r.pts[c.idx];
      const dx = c.w.x - v.x, dz = c.w.z - v.z;
      p.x += dx; p.z += dz;
      r.shift(dx, 0, dz);
    }
    const j = r.lowestIndex();
    const dy = -r.pts[j].y;
    p.hop += dy;
    r.shift(0, dy, 0);
    c.idx = j;
    c.w.copy(r.pts[j]);
  }

  settleFeet() {
    const p = this.pose, r = this.rigged();
    const low = r.lowest([P_FOOTL, P_FOOTR]);
    p.hop -= low;
    r.shift(0, -low, 0);
  }

  headTop(out: Vector3): Vector3 {
    return this.rigged().first(P_HEAD, out);
  }

  clearProps() {
    this.props.berry.on = false;
    this.props.ball.on = false;
    this.props.lolli.on = false;
    this.props.brush.on = false;
    for (const f of this.props.foam) f.r = 0;
  }

  fingerWorld(u: number, v: number) {
    const cam = this.world.camPos;
    const d = this.world.ray(u, v, new Vector3());
    const toCre = Math.hypot(this.x - cam.x, HEAD - cam.y, this.z - cam.z);
    const look = cam.clone().addScaledVector(d, toCre * 0.6);
    let ground: [number, number] | null = null;
    if (d.y < -1e-3) {
      const t = -cam.y / d.y;
      const gx = cam.x + d.x * t, gz = cam.z + d.z * t;
      if (this.world.inside(gx, gz, -0.1)) ground = [gx, gz];
    }
    return { look, ground };
  }

  onBody(u: number, v: number): boolean {
    const p = this.pose;
    _v.set(this.x, p.hop + 0.3 * p.sq * p.scale, this.z);
    const pr = this.world.project(_v);
    const r = 0.4 * p.scale * pr.cells;
    const dx = u * LCD_CELLS.x - pr.x, dy = v * LCD_CELLS.y - pr.y;
    return Math.hypot(dx / r, dy / (r * 1.1)) < 1;
  }

  press(k: ActionKey) {
    if (k === 'sleep') return;
    if (this.egg || this.act instanceof Hatch) { this.knock(); return; }
    if (this.mood === 'asleep') { if (!this.busy) this.start(new Stir()); return; }
    if (this.busy) { this.queued = k; this.queuedAt = this.frame; return; }
    const tired = this.care.energy < THRESH.tired;
    switch (k) {
      case 'feed': this.start(new Eat(this, this.care.food > THRESH.full)); break;
      case 'treat': this.start(this.care.food > THRESH.full ? new Refuse('full') : new Treat(this)); break;
      case 'wash': this.start(new Wash(this)); break;
      case 'play': this.start(tired ? new Refuse('tired') : new Play(this)); break;
      case 'bubbles': this.start(tired ? new Refuse('tired') : new Bubbles(this)); break;
      case 'dance': this.start(tired ? new Refuse('tired') : new Dance(this, this.danceN++ % 3)); break;
      case 'trick': this.start(tired ? new Refuse('tired') : new Trick(this, this.trickN++ % 3)); break;
    }
  }

  feed() { this.press('feed'); }
  play() { this.press('play'); }

  lights() {
    this.care.lights = !this.care.lights;
    this.mood = this.care.mood();
    this.bubbleT = 0;
    this.queued = null;
    if (this.egg) return;
    this.start(this.care.lights ? new Wake() : new Settle());
    this.clearProps();
  }

  greet() { if (!this.egg) this.start(new Greet()); }

  walkTo(x: number, z: number, speed = 0.34) {
    if (this.egg || this.mood === 'asleep') return;
    const [tx, tz] = this.world.clampWalk(x, z);
    this.start(new WalkTo(tx, tz, speed, speed > 0.4 ? 2.8 : 2.4));
  }

  dizzy() {
    if (this.egg) { this.knock(); return; }
    if (this.mood !== 'asleep') this.start(new Dizzy()); else this.start(new Stir());
  }

  celebrate() {
    if (this.egg || this.mood === 'asleep') { this.spawnConfetti(); return; }
    this.cheer = true;
  }

  changeSpecies(s: SpeciesId) {
    if (this.egg) { this.species = s; return; }
    if (s === this.species && !(this.act instanceof Puff)) { this.nextSpecies = null; return; }
    this.nextSpecies = s;
    if (this.act instanceof Puff && !this.act.swapped) return;
    this.start(new Puff());
  }

  bounce() { if (!this.egg) this.boing = 0; }

  posePhoto(): boolean {
    if (this.egg || this.mood === 'asleep' || this.busy || this.finger.on) return false;
    this.photoHeld = false;
    this.start(new PhotoPose());
    return true;
  }

  touch(phase: string, u: number, v: number) {
    const f = this.finger;
    if (this.egg) { if (phase === 'down') this.knock(); return; }
    const body = this.onBody(u, v);
    if (phase === 'down') {
      Object.assign(f, { on: true, u, v, down: this.frame, path: 0, rub: 0, lastRub: -99, startedOnBody: body });
      return;
    }
    if (!f.on) return;
    const d = Math.hypot(u - f.u, v - f.v);
    f.path += d;
    f.u = u; f.v = v;
    if (phase === 'move') {
      if (body && d > 0.002) {
        f.rub += d;
        f.lastRub = this.frame;
        if (f.rub > 0.05 && !(this.act instanceof Petted) && !this.busy) this.start(new Petted());
      }
      return;
    }
    f.on = false;
    const short = this.frame - f.down < 8 && f.path < 0.03;
    if (phase === 'up' && short) {
      if (body) {
        if (this.mood === 'asleep') this.start(new Stir());
        else if (!this.busy) this.start(new Boop());
      } else if (this.mood !== 'asleep' && this.mood !== 'neglected' && !this.busy) {
        const w = this.fingerWorld(u, v);
        if (w.ground) { const [tx, tz] = this.world.clampWalk(w.ground[0], w.ground[1]); this.start(new WalkTo(tx, tz, 0.42, 2.8, true)); }
      }
    }
  }
}

class WalkTo implements Action {
  name = 'walk'; f = 0; soft = true; settle = -1;
  constructor(public tx: number, public tz: number, public speed = 0.34, public cadence = 2.4, public faceCam = false) {}
  step(b: Brain) {
    if (this.settle >= 0) {
      const s = [0.93, 1.04, 0.99][this.settle++];
      b.pose.sq *= s;
      if (this.faceCam) b.lookAt(b.world.camPos);
      return this.settle >= 3;
    }
    if (b.finger.on && !b.finger.startedOnBody) {
      const w = b.fingerWorld(b.finger.u, b.finger.v);
      if (w.ground) [this.tx, this.tz] = b.world.clampWalk(w.ground[0], w.ground[1]);
      b.lookAt(w.look);
    } else b.lookAt(_v.set(this.tx + Math.sin(b.yaw) * 0.5, 0.3, this.tz + Math.cos(b.yaw) * 0.5));
    if (b.walkStep(this.tx, this.tz, this.speed, this.cadence) || this.f > 160) this.settle = 0;
    return false;
  }
}

class Hop implements Action {
  name = 'hop'; f = 0; soft = true;
  constructor(public n = 1, public scale = 1) {}
  step(b: Brain) {
    const k = this.f % HOP.length, i = Math.floor(this.f / HOP.length);
    if (i >= this.n) return true;
    b.hopPose(k, this.scale);
    if (k >= 2 && k <= 8) { b.pose.eyeMode = EYE.happy; b.noBlink = true; }
    return false;
  }
}

class LookAround implements Action {
  name = 'look'; f = 0; soft = true;
  side = Math.random() < 0.5 ? -1 : 1;
  gy = rnd(-0.1, 0.3);
  step(b: Brain) {
    const f = this.f;
    b.noLook = true;
    const ph = f < 10 ? this.side : f < 22 ? -this.side : 0;
    b.gtx = ph; b.gty = this.gy;
    b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
    b.pose.yaw += ph * 0.35 * Math.min(1, (f % 12) / 3);
    if (f === 10 || f === 22) b.pose.sq *= 0.97;
    return f >= 28;
  }
}

class WeightShift implements Action {
  name = 'shift'; f = 0; soft = true;
  side = Math.random() < 0.5 ? -1 : 1;
  step(b: Brain) {
    const k = Math.sin((Math.min(this.f, 10) / 10) * Math.PI);
    b.pose.roll += this.side * 0.09 * k;
    const foot: [number, number, number] = [0.035 * k, 0.01, 0.3 * k];
    if (this.side > 0) b.pose.footR = foot; else b.pose.footL = foot;
    b.pose.sq *= 1 - 0.03 * k;
    return this.f >= 11;
  }
}

class Rumble implements Action {
  name = 'rumble'; f = 0; soft = true;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noLook = true;
    b.gtx = 0; b.gty = -1;
    b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
    p.pitch += 0.08;
    p.armL = p.armR = -0.55;
    p.swingL = p.swingR = 0.9;
    if (f >= 5 && f < 13) {
      p.sq *= f % 2 ? 0.95 : 1.02;
      p.roll += f % 2 ? 0.035 : -0.035;
      p.mouthCurve = -0.9;
    }
    return f >= 20;
  }
}

class Yawn implements Action {
  name = 'yawn'; f = 0; soft = true;
  constructor(public refusing = false) {}
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true;
    const k = f < 3 ? f / 3 : f < 12 ? 1 : Math.max(0, 1 - (f - 12) / 4);
    p.sq *= 1 + 0.09 * k;
    p.pitch -= 0.12 * k;
    p.mouthOpen = k;
    p.mouthWide = 1 + 0.2 * k;
    p.tongue = k > 0.6 ? 1 : 0;
    p.armL += 0.9 * k; p.armR += 0.9 * k;
    if (k > 0.3) p.eyeMode = EYE.squeeze;
    if (f > 15) { p.lid = Math.max(p.lid, 0.6); p.sq *= 0.96; }
    if (this.refusing && f > 15) { p.hornL += 0.3; p.hornR += 0.3; }
    return f >= 22;
  }
}

class Nod implements Action {
  name = 'nod'; f = 0; soft = true;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    const k = f < 8 ? f / 8 : f < 12 ? 1 : f === 12 ? -0.4 : 0;
    p.pitch += 0.22 * k;
    p.lid = Math.max(p.lid, 0.55 + 0.45 * Math.max(0, k));
    if (k >= 1) p.eyeOpen = 0;
    if (f === 12) { p.sq *= 1.06; p.eyeSize = 1.08; }
    return f >= 16;
  }
}

class GlanceBack implements Action {
  name = 'glance'; f = 0; soft = true;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    const k = f < 4 ? f / 4 : f < 18 ? 1 : Math.max(0, 1 - (f - 18) / 4);
    p.yaw -= Math.sign(b.yaw) * 0.85 * k;
    b.noLook = true;
    if (k > 0.5) { b.lookAt(b.world.camPos); b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65; }
    p.mouthCurve = -0.8;
    p.lid = 0.25;
    return f >= 22;
  }
}

class Stir implements Action {
  name = 'stir'; f = 0; soft = true;
  side = 1;
  step(b: Brain) {
    const f = this.f, p = b.pose, P = b.props;
    if (b.mood !== 'asleep') return true;
    if (f === 0) this.side = sideOf(b);
    const s = this.side;
    b.noBlink = true;
    const over = f < 8 ? ease(f / 7) : 1 - ease((f - 8) / 12);
    localX(b, _a);
    p.roll -= s * 0.17 * over;
    p.yaw -= s * 0.42 * over;
    p.x -= _a.x * s * 0.035 * over; p.z -= _a.z * s * 0.035 * over;
    const inhale = f >= 1 && f < 9 ? Math.sin((Math.PI * (f - 1)) / 8) : 0;
    const exhale = f >= 8 && f < 16 ? Math.sin((Math.PI * (f - 8)) / 8) : 0;
    p.sq *= (f === 0 ? 0.93 : 1) * (1 + 0.11 * inhale - 0.1 * exhale);
    p.armL += 0.35 * inhale; p.armR += 0.35 * inhale;
    if (exhale > 0.2) { p.mouthOpen = 0.35 * exhale; p.mouthWide = 0.7; p.mouthCurve = 0; }
    p.peek = s * ([0, 0, 0, 0, 0, 0.45, 0.8, 1, 1, 1, 1, 0.85, 0.55, 0.3][f] ?? 0);
    if (f < 2) { P.bubble = 0.085; P.bubblePop = 1; }
    else if (f >= 13) P.bubble = 0.016 + 0.034 * ease((f - 13) / 8) + 0.004 * Math.sin(f * 0.9);
    if (f >= 21) { b.bubbleT = 63; return true; }
    return false;
  }
}

class Boop implements Action {
  name = 'boop'; f = 0; soft = true;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    const sq = [0.84, 0.9, 1.07, 1.02, 0.99, 1, 1, 1, 1, 1][f] ?? 1;
    p.sq *= sq;
    b.noBlink = true;
    if (f < 2) p.eyeMode = EYE.squeeze;
    else if (f < 5) { p.eyeSize = 1.12; b.lookAt(b.world.camPos); }
    else p.mouthCurve = 0.8;
    if (f === 3) b.care.add({ joy: 0.01 });
    return f >= 9;
  }
}

class Petted implements Action {
  name = 'petted'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    const fingerRubbing = b.finger.on && b.frame - b.finger.lastRub < 10;
    b.petting = fingerRubbing || f < 18;
    if (!b.petting) return true;
    if (b.mood === 'asleep') {
      p.mouthCurve = 1;
      p.blush = 0.6;
      p.sq *= f % 4 < 2 ? 0.96 : 0.98;
      return f >= 14 && !fingerRubbing;
    }
    b.noBlink = true;
    p.eyeMode = EYE.happy;
    p.blush = 1;
    p.mouthCurve = 1;
    p.sq *= f < 2 ? [0.9, 0.85][f] : f % 4 < 2 ? 0.86 : 0.9;
    p.roll += (b.finger.u - 0.5) * 0.25 * (f % 8 < 4 ? 1 : 0.6);
    p.hornL += f % 4 < 2 ? -0.12 : 0.05;
    p.hornR += f % 4 < 2 ? 0.05 : -0.12;
    p.armL += 0.35; p.armR += 0.35;
    if (f === 4) b.spawnHeart(-1);
    if (f === 13 || (f > 13 && f % 20 === 13)) b.spawnHeart(1);
    if (b.frame - b.lastPetJoy > 36) { b.care.add(GAINS.pet); b.lastPetJoy = b.frame; }
    return false;
  }
  end(b: Brain) {
    b.petting = false;
    b.emit('pet');
  }
}

class Dizzy implements Action {
  name = 'dizzy'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true; b.noLook = true;
    if (f < 30) {
      p.eyeMode = EYE.spiral;
      p.spin = -f * 1.1;
      p.roll += 0.15 * Math.sin(f * 0.9);
      p.pitch += 0.09 * Math.cos(f * 0.9);
      p.yaw += 0.22 * Math.sin(f * 0.45);
      p.sq *= 1 + 0.04 * Math.sin(f * 1.8);
      p.mouthOpen = 0.25;
      p.mouthCurve = f % 4 < 2 ? 0.8 : -0.8;
      p.hornL += 0.25 * Math.sin(f * 0.9); p.hornR -= 0.25 * Math.sin(f * 0.9);
      b.props.dizzy = 1 + f * 0.55;
      return false;
    }
    const k = f - 30;
    p.roll += [0.12, -0.12, 0.08, -0.06, 0, 0, 0, 0][k] ?? 0;
    p.eyeMode = k < 3 ? EYE.squeeze : EYE.open;
    return k >= 7;
  }
}

class Greet implements Action {
  name = 'greet'; f = 0; soft = true;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    const low = b.mood === 'hungry' || b.mood === 'neglected' || b.mood === 'tired';
    const n = low ? 12 : 24;
    b.noBlink = true;
    b.lookAt(b.world.camPos);
    b.turnToward(low ? 0.3 : b.homeYaw() * 0.5, 0.25);
    if (f < n) {
      b.hopPose(f % 12, low ? 0.55 : f < 12 ? 1 : 0.8);
      p.eyeMode = EYE.happy;
      p.mouthCurve = 1;
      p.blush = 0.5;
      if (f === 6) b.spawnHeart(-1);
      return false;
    }
    return f >= n + 2;
  }
}

class Hatch implements Action {
  name = 'hatch'; f = 0; soft = false;
  ex: number; ez: number; lx: number; lz: number;
  constructor(b: Brain) {
    this.ex = b.x; this.ez = b.z;
    const side = b.x > b.world.home()[0] + 0.2 ? -1 : 1;
    [this.lx, this.lz] = b.world.clampWalk(this.ex + side * 0.42, this.ez + 0.08);
  }
  end(b: Brain) { b.props.shell.on = false; }
  step(b: Brain) {
    const f = this.f, p = b.pose, sh = b.props.shell;
    const ex = this.ex, ez = this.ez;
    b.noBlink = true;

    sh.on = f < 30;
    sh.s = f < 26 ? 1 : Math.max(0.05, 1 - (f - 25) / 4);
    const CAP = [[0.14, -0.5, -0.02, 0], [0.26, -1.1, -0.06, -0.04], [0.31, -1.7, -0.12, -0.09], [0.29, -2.2, -0.18, -0.14],
      [0.2, -2.6, -0.24, -0.2], [0.06, -2.95, -0.28, -0.26], [-0.31, -3.14, -0.3, -0.3]];
    const [up, rx, dx, dz] = CAP[Math.min(f, CAP.length - 1)];
    const rock = f >= 6 ? 0.14 * Math.sin((f - 6) * 1.8) * Math.exp(-(f - 6) * 0.35) : 0;
    Object.assign(sh.cap, { x: ex + dx, y: 0.43 + up, z: ez + dz, rx: rx + rock, rz: 0.15 * Math.min(1, f / 4), px: 0, py: 0.43 });
    const tip = f < 12 ? 0 : f < 16 ? Math.min(1.42, 0.09 * (f - 11) ** 2) : [1.42, 1.3, 1.42, 1.38][f - 16] ?? 1.42;
    const wob = f < 4 ? 0.09 * Math.sin(f * 2.2) * (1 - f / 4) : 0;
    Object.assign(sh.cup, { x: ex - 0.17, y: 0.06, z: ez, rx: 0, rz: tip + wob, px: -0.17, py: 0.06 });

    if (f < 8) {
      const [sc, hop, sq, l] = [[0.5, 0.09, 0.9, 0], [0.66, 0.2, 1.14, 0.12], [0.82, 0.28, 1.08, 0.4], [0.93, 0.24, 1.0, 0.7],
        [1, 0.1, 0.96, 0.92], [1, 0, 0.8, 1], [1, 0, 1.08, 1], [1, 0, 0.98, 1]][f];
      p.scale = sc;
      p.hop += hop;
      p.sq *= sq;
      b.x = lerp(ex, this.lx, l);
      b.z = lerp(ez, this.lz, l);
      p.x = b.x; p.z = b.z;
      p.eyeMode = f < 5 ? EYE.squeeze : EYE.open;
      p.armL = p.armR = f < 5 ? 0.9 : 0.1;
      p.mouthOpen = f < 4 ? 0.5 : 0;
      return false;
    }
    if (f < 20) {
      b.lookAt(b.world.camPos);
      p.eyeSize = 1.15;
      p.eyeOpen = [1, 1, 1, 0.5, 0, 0.5, 1, 1, 1, 0.5, 0, 0.5][f - 8];
      p.mouthOpen = 0.18;
      p.mouthWide = 0.6;
      p.hornL -= 0.15; p.hornR -= 0.15;
      return false;
    }
    if (f < 32) {
      b.hopPose(f - 20);
      p.eyeMode = EYE.happy;
      p.mouthCurve = 1;
      p.blush = 0.6;
      if (f === 23) b.spawnHeart(1);
      return false;
    }
    return f >= 33;
  }
}

class Settle implements Action {
  name = 'settle'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.turnToward(b.homeYaw(), 0.12);
    if (f < 16) {
      const k = f < 3 ? f / 3 : f < 9 ? 1 : Math.max(0, 1 - (f - 9) / 4);
      p.mouthOpen = k;
      p.tongue = k > 0.6 ? 1 : 0;
      p.eyeMode = k > 0.3 ? EYE.squeeze : EYE.sleep;
      p.sq *= 1 + 0.08 * k;
      p.armL += 0.8 * k; p.armR += 0.8 * k;
      return false;
    }
    const k = Math.min(1, (f - 16) / 6);
    p.sq *= lerp(1.04, 1, k);
    return f >= 24;
  }
}

class Wake implements Action {
  name = 'wake'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true;
    if (f < 2) { p.eyeMode = EYE.squeeze; p.sq *= 0.9; return false; }
    if (f < 10) {
      const k = Math.min(1, (f - 1) / 3);
      p.eyeMode = EYE.squeeze;
      p.sq *= 1 + 0.17 * k;
      p.armL += 1.3 * k; p.armR += 1.3 * k;
      p.pitch -= 0.12 * k;
      p.mouthOpen = 0.8 * k;
      p.tongue = 1;
      p.hornL -= 0.2 * k; p.hornR -= 0.2 * k;
      return false;
    }
    if (f < 13) { p.sq *= 0.92 + (f - 10) * 0.03; p.eyeMode = EYE.sleep; return false; }
    if (f < 15) { p.eyeOpen = f === 13 ? 0.45 : 0.8; return false; }
    if (f < 23) { p.roll += [0.08, -0.08, 0.06, -0.05, 0.03, 0, 0, 0][f - 15]; b.lookAt(b.world.camPos); return false; }
    return true;
  }
}

class Celebrate implements Action {
  name = 'cheer'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    if (f === 0) b.spawnConfetti();
    b.noBlink = true;
    b.lookAt(b.world.camPos);
    b.turnToward(b.homeYaw() * 0.4, 0.2);
    if (f < 4) {
      const k = [0.3, 0.7, 1, 1][f];
      p.sq *= 1 - 0.16 * k;
      p.armL -= 0.3 * k; p.armR -= 0.3 * k;
      p.eyeMode = EYE.squeeze;
      p.mouthCurve = 0.6;
      return false;
    }
    const j = f - 4;
    const JUMP: [number, number, number][] = [
      [1.24, 0.12, 1.6], [1.12, 0.3, 1.8], [1.04, 0.42, 1.9], [1.0, 0.46, 1.9], [1.02, 0.42, 1.8], [1.08, 0.28, 1.6],
      [1.1, 0.08, 1.2], [0.74, 0, 0.5], [0.86, 0, 0.6], [1.12, 0.1, 1.4], [1.06, 0.2, 1.6], [1.03, 0.22, 1.6],
      [1.06, 0.14, 1.4], [1.08, 0.03, 1.0], [0.82, 0, 0.4], [1.06, 0, 0.6], [0.97, 0, 0.4], [1.0, 0, 0.3],
    ];
    if (j < JUMP.length) {
      const [sq, hop, arm] = JUMP[j];
      p.sq *= sq;
      p.hop += hop;
      p.armL += arm; p.armR += arm;
      p.swingL = p.swingR = -0.3;
      p.eyeMode = EYE.happy;
      p.mouthOpen = hop > 0.05 ? 0.7 : 0.35;
      p.mouthCurve = 1;
      p.blush = 0.8;
      if (j === 3) b.spawnHeart(-1);
      if (j === 11) b.spawnHeart(1);
      return false;
    }
    p.mouthCurve = 1;
    p.blush = 0.4;
    p.eyeMode = j < JUMP.length + 4 ? EYE.happy : EYE.open;
    return j >= JUMP.length + 6;
  }
}

class Puff implements Action {
  name = 'puff'; f = 0; soft = false;
  swapped = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true;
    if (f < 3) {
      p.sq *= [0.94, 0.86, 0.82][f];
      p.eyeMode = EYE.squeeze;
      p.armL -= 0.3; p.armR -= 0.3;
      return false;
    }
    if (f === 3) {
      const pf = b.props.puff;
      Object.assign(pf, { age: 0, x: b.x, y: 0.36 * p.scale, z: b.z, size: 1 });
      p.sq *= 1.14;
      return false;
    }
    if (f === 5 && b.nextSpecies) {
      b.species = b.nextSpecies;
      b.nextSpecies = null;
      this.swapped = true;
    }
    if (f < 8) { p.sq *= 1.04; p.eyeMode = EYE.squeeze; return false; }
    const k = f - 8;
    if (k < 6) {
      p.sq *= [1.12, 0.9, 1.05, 0.98, 1.01, 1][k];
      p.hop += [0.05, 0, 0, 0, 0, 0][k];
      p.eyeSize = k < 3 ? 1.12 : 1;
      p.armL += k < 2 ? 0.8 : 0; p.armR += k < 2 ? 0.8 : 0;
      b.lookAt(b.world.camPos);
      p.mouthCurve = 0.9;
      return false;
    }
    return true;
  }
}

class PhotoPose implements Action {
  name = 'photo'; f = 0; soft = false;
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true;
    b.lookAt(b.world.camPos);
    const done = b.turnToward(0.12, 0.3);
    if (f < 2 || (!done && f < 8)) { p.sq *= 0.96; return false; }
    const k = f - 2;
    p.armL += 0.6; p.armR += 0.6;
    p.mouthCurve = 1;
    p.mouthWide = 1.1;
    p.blush = 0.5;
    p.eyeSize = 1.08;
    if (k === 0) p.sq *= 1.06;
    if (k >= 3) b.photoHeld = true;
    return k >= 10;
  }
  end(b: Brain) { b.photoHeld = false; }
}

class Eat implements Action {
  name = 'eat'; f = 0; soft = false;
  berry: Faller;
  phase: 'drop' | 'walk' | 'bite' | 'gulp' | 'joy' | 'shake' | 'poof' = 'drop';
  pf = 0;
  notice = -1;
  bites = 0;
  sx = 0; sz = 0;
  constructor(b: Brain, public refuse: boolean) {
    this.berry = new Faller(b.world, 0.07, 0.42);
    const [hx] = b.world.home();
    const side = b.x > hx + 0.05 ? -1 : b.x < hx - 0.05 ? 1 : Math.random() < 0.5 ? -1 : 1;
    const pa = b.world.patch;
    let bx = b.x + side * rnd(0.28, 0.36), bz = b.z + rnd(0.24, 0.32);
    if (bx < pa.x0 + 0.15 || bx > pa.x1 - 0.15) bx = b.x - side * rnd(0.28, 0.36);
    bx = clamp(bx, pa.x0 + 0.15, pa.x1 - 0.15);
    bz = clamp(bz, pa.z0 + 0.15, pa.z1 - 0.12);
    this.berry.p.set(bx, b.world.topY(bz, 6), bz);
    Object.assign(b.props.berry, { on: true, x: bx, y: this.berry.p.y, z: bz, sq: 1, bites: 0, scale: 1.25 });
  }
  go(ph: Eat['phase']) { this.phase = ph; this.pf = 0; }
  step(b: Brain) {
    const P = b.props.berry, p = b.pose, be = this.berry;
    const hit = be.step();
    P.x = be.p.x; P.y = be.p.y; P.z = be.p.z;
    P.sq = be.impact === 0 ? 0.62 : be.impact === 1 ? 1.18 : be.impact === 2 ? 0.95 : 1;
    P.biteYaw = Math.atan2(b.x - P.x, b.z - P.z);
    const berryAt = _v.set(P.x, P.y + 0.07, P.z);
    if (this.phase !== 'bite' && this.phase !== 'gulp' && this.phase !== 'joy') { b.lookAt(berryAt); b.noLook = false; }
    if (hit && be.bounces === 1) this.notice = 0;
    this.pf++;
    switch (this.phase) {
      case 'drop': {
        if (this.notice >= 0 && this.notice < HOP.length) {
          b.hopPose(this.notice++, 0.55);
          p.eyeSize = 1.15;
          b.turnToward(Math.atan2(P.x - b.x, P.z - b.z), 0.2);
        } else if (this.notice < 0 && be.p.y < 1.3) {
          p.eyeSize = 1.1;
          p.hornL -= 0.15; p.hornR -= 0.15;
        }
        if (be.rest && this.notice >= HOP.length) {
          if (this.refuse) { this.go('shake'); break; }
          const dx = b.x - P.x, dz = b.z - P.z, d = Math.hypot(dx, dz) || 1;
          [this.sx, this.sz] = b.world.clampWalk(P.x + (dx / d) * 0.34, P.z + (dz / d) * 0.34, 0.2, 0.12);
          this.go('walk');
        }
        return false;
      }
      case 'walk': {
        const arrived = b.walkStep(this.sx, this.sz, 0.36, 2.8);
        p.eyeSize = 1.1;
        if (arrived || this.pf > 90) {
          if (b.turnToward(Math.atan2(P.x - b.x, P.z - b.z), 0.3)) this.go('bite');
          else b.stepPose(0.4);
        }
        return false;
      }
      case 'bite': {
        const k = (this.pf - 1) % 9;
        const row = [
          [-0.06, 1.04, 0.55, 0], [-0.13, 1.08, 1.0, 0], [0.27, 0.88, 0, 0.08], [0.16, 0.93, 0, 0.04],
          [0.08, 1.04, 0, 0], [0.08, 0.95, 0, 0], [0.06, 1.04, 0, 0], [0.06, 0.96, 0, 0], [0.02, 1.0, 0, 0],
        ][k];
        b.noBlink = true;
        p.pitch += row[0];
        p.sq *= row[1];
        p.mouthOpen = row[2];
        p.mouthWide = 1.25;
        p.x += Math.sin(b.yaw) * row[3]; p.z += Math.cos(b.yaw) * row[3];
        if (k < 2) { p.eyeSize = 1.15; p.hornL -= 0.1; p.hornR -= 0.1; }
        else if (k === 2) {
          p.eyeMode = EYE.squeeze;
          this.bites++;
          P.bites = this.bites;
          if (this.bites >= 3) P.on = false;
        } else {
          p.eyeMode = EYE.happy;
          p.blush = 0.7;
          p.mouthCurve = k % 2 ? 1 : -0.6;
          p.mouthWide = 0.8;
          p.roll += k % 2 ? 0.05 : -0.05;
          p.hornL += k % 2 ? 0.12 : -0.05; p.hornR += k % 2 ? -0.05 : 0.12;
        }
        if (k >= 4) P.sq = 1;
        else if (k === 2 || k === 3) P.sq = 0.88;
        if (k === 8 && this.bites >= 3) this.go('gulp');
        return false;
      }
      case 'gulp': {
        const k = this.pf - 1;
        p.sq *= [1.1, 1.13, 0.94, 1.0][k] ?? 1;
        p.eyeMode = k < 2 ? EYE.squeeze : EYE.open;
        if (k === 0) { b.care.add(GAINS.feed); b.emit('feed'); }
        if (k >= 3) this.go('joy');
        return false;
      }
      case 'joy': {
        const k = this.pf - 1;
        b.lookAt(b.world.camPos);
        b.hopPose(k, 0.8);
        p.eyeMode = EYE.happy;
        p.mouthCurve = 1;
        p.blush = 0.5;
        b.noBlink = true;
        if (k === 4) b.spawnHeart();
        return k >= HOP.length;
      }
      case 'shake': {
        const k = this.pf - 1;
        b.noBlink = true;
        if (k < 6) { b.turnToward(Math.atan2(P.x - b.x, P.z - b.z), 0.2); p.eyeSize = 1.05; return false; }
        const j = k - 6;
        const yaws = [0.4, 0.4, -0.4, -0.4, 0.34, 0.34, -0.3, -0.3, 0.14, 0];
        if (j < yaws.length) {
          b.turnToward(b.homeYaw() * 0.4, 0.3);
          p.yaw += yaws[j];
          p.eyeMode = EYE.squeeze;
          p.mouthCurve = -0.9;
          p.armL += 0.5; p.armR += 0.5;
          p.sq *= j % 2 ? 0.97 : 1.0;
          return false;
        }
        p.mouthCurve = -0.4;
        if (j > 14) this.go('poof');
        return false;
      }
      case 'poof': {
        const k = this.pf - 1;
        P.scale = [1.0, 0.62, 0.25][k] ?? 0;
        if (k >= 3) { P.on = false; return true; }
        return false;
      }
    }
    return false;
  }
  end(b: Brain) {
    const P = b.props.berry;
    if (P.on && this.phase !== 'poof') {
      Object.assign(b.props.puff, { age: 2, x: P.x, y: P.y + 0.07, z: P.z, size: 0.35 });
    }
    P.on = false;
  }
}

class Play implements Action {
  name = 'play'; f = 0; soft = false;
  ball: Faller;
  phase: 'throw' | 'chase' | 'butt' | 'joy' = 'throw';
  pf = 0;
  hits = 0;
  notice = -1;
  next: [number, number];
  constructor(b: Brain) {
    this.ball = new Faller(b.world, 0.12, 0.42, true);
    const [hx] = b.world.home();
    const side = b.x > hx ? -1 : 1;
    const land = this.spot(b, b.x + side * 0.4, b.z + 0.3);
    this.next = this.spot(b, hx - side * rnd(0.25, 0.45), b.z + rnd(-0.1, 0.25));
    const fz = clamp(b.z + rnd(-0.3, 0.1), b.world.patch.z0, b.world.patch.z1);
    const from = new Vector3(0, 1.5, fz);
    from.x = b.world.offscreenX(side, from.y, from.z, 0.25);
    this.ball.p.copy(from);
    const T = 1.05;
    this.ball.v.set((land[0] - from.x) / T, (0.12 - from.y + 0.5 * GRAVITY * T * T) / T, (land[1] - from.z) / T);
    Object.assign(b.props.ball, { on: true, x: from.x, y: from.y, z: from.z, r: this.ball.radius });
  }
  spot(b: Brain, x: number, z: number): [number, number] {
    return b.world.clampWalk(x, z, 0.3, 0.28);
  }
  go(ph: Play['phase']) { this.phase = ph; this.pf = 0; }
  syncBall(b: Brain) {
    const B = b.props.ball, ba = this.ball;
    B.x = ba.p.x; B.y = ba.p.y; B.z = ba.p.z;
    _m3.setFromMatrix4(_m4.makeRotationFromQuaternion(ba.spin));
    B.rot = _m3.toArray();
    if (!ba.contain && !b.world.onScreen(ba.p, ba.radius * 1.2)) B.on = false;
  }
  step(b: Brain) {
    const p = b.pose, ba = this.ball;
    const hit = ba.step();
    this.syncBall(b);
    this.pf++;
    const at = ba.p;
    if (this.phase !== 'joy') b.lookAt(at);
    if (hit && ba.bounces === 1 && this.hits === 0) this.notice = 0;
    if (this.f > 12 * 25) return true;
    switch (this.phase) {
      case 'throw': {
        if (this.notice >= 0 && this.notice < HOP.length) {
          b.hopPose(this.notice++, 0.7);
          p.eyeSize = 1.15;
          if (this.notice > 2 && this.notice < 9) p.eyeMode = EYE.happy;
          b.turnToward(Math.atan2(at.x - b.x, at.z - b.z), 0.2);
        } else if (this.notice < 0) p.eyeSize = 1.1;
        if (this.notice >= HOP.length && ba.bounces >= 1) this.go('chase');
        return false;
      }
      case 'chase': {
        const dx = at.x - b.x, dz = at.z - b.z, d = Math.hypot(dx, dz) || 1;
        let ax = this.next[0] - at.x, az = this.next[1] - at.z + 0.3;
        const al = Math.hypot(ax, az) || 1;
        ax /= al; az /= al;
        const [tx, tz] = b.world.clampWalk(at.x - ax * 0.4, at.z - az * 0.4);
        const arrived = Math.hypot(tx - b.x, tz - b.z) < 0.05 || b.walkStep(tx, tz, 0.6, 3.4);
        p.eyeSize = 1.1;
        p.mouthCurve = 0.8;
        const close = d < 0.46 && Math.hypot(tx - b.x, tz - b.z) < 0.06;
        if ((arrived || close) && (ba.rest || Math.hypot(ba.v.x, ba.v.z) < 0.25) && at.y < ba.radius + 0.06) {
          if (b.turnToward(Math.atan2(dx, dz), 0.35)) this.go('butt');
        }
        if (this.pf > 12 * 6) this.go('butt');
        return false;
      }
      case 'butt': {
        const k = this.pf - 1;
        const row = [[-0.2, 0.88, 0], [-0.26, 0.84, -0.02], [0.42, 1.1, 0.1], [0.3, 1.04, 0.07], [0.1, 0.96, 0.02], [0.0, 1.02, 0]][k];
        if (!row) {
          this.go(this.hits >= 3 ? 'joy' : 'chase');
          return false;
        }
        p.pitch += row[0];
        p.sq *= row[1];
        p.x += Math.sin(b.yaw) * row[2];
        p.z += Math.cos(b.yaw) * row[2];
        p.eyeMode = k < 2 ? EYE.open : k < 4 ? EYE.squeeze : EYE.happy;
        p.eyeSize = k < 2 ? 1.12 : 1;
        p.hornL -= k >= 2 && k < 4 ? 0.25 : 0; p.hornR -= k >= 2 && k < 4 ? 0.25 : 0;
        b.noBlink = true;
        if (k === 2) {
          this.hits++;
          if (this.hits === 1) { b.care.add(GAINS.play); b.emit('play'); }
          const fx = Math.sin(b.yaw);
          if (this.hits >= 3) {
            ba.contain = false;
            const out = Math.sign(at.x - b.world.home()[0] + fx * 0.3) || 1;
            ba.launch(out * 2.6, 2.9, -0.5);
          } else {
            const [lx, lz] = this.next;
            const T = 0.62;
            ba.launch((lx - at.x) / T, 2.0, (lz - at.z) / T);
            const [hx] = b.world.home();
            this.next = this.spot(b, hx + Math.sign(at.x - hx || 1) * rnd(0.25, 0.5), at.z + rnd(-0.2, 0.2));
          }
        }
        return false;
      }
      case 'joy': {
        const k = this.pf - 1;
        if (k < 8) { b.lookAt(at); p.eyeSize = 1.1; return false; }
        b.lookAt(b.world.camPos);
        b.turnToward(b.homeYaw(), 0.2);
        b.hopPose((k - 8) % HOP.length, 0.9);
        p.eyeMode = EYE.happy;
        p.mouthCurve = 1;
        b.noBlink = true;
        return k >= 8 + HOP.length * 2;
      }
    }
    return false;
  }
  end(b: Brain) {
    const B = b.props.ball;
    if (B.on && this.ball.contain) Object.assign(b.props.puff, { age: 2, x: B.x, y: B.y, z: B.z, size: 0.45 });
    B.on = false;
  }
}

const ease = (t: number) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _e = new Vector3();
const STICK = 0.42, GRIP = 0.34, HAND_IN = 0.025, ROLL_MARGIN = 0.12;
const HOLD_TILT: Partial<Record<SpeciesId, number>> = { shroomp: 1.0 };

function cheer(p: Pose, a = 1.2, w = 0) {
  p.armL += a + w; p.armR += a - w;
  p.swingL = p.swingR = 0.1;
  p.stretchL = p.stretchR = 1 + 0.3 * Math.min(1, a / 1.2);
}

function sideOf(b: Brain): number { return Math.sin(b.yaw) >= 0 ? -1 : 1; }

function localX(b: Brain, out: Vector3): Vector3 { return out.set(Math.cos(b.yaw), 0, -Math.sin(b.yaw)); }

function mouthAt(b: Brain, out: Vector3, forward: number): Vector3 {
  const sp = Math.max(0, SPECIES.indexOf(b.species));
  const B = SP_BODY[sp], F = SP_FACE[sp];
  b.rigged();
  return b.rig.world(0, B[0] + F[2], B[3] * 0.97 + forward, out);
}

class Refuse implements Action {
  name = 'refuse'; f = 0; soft = false;
  constructor(public kind: 'tired' | 'full') {}
  step(b: Brain) {
    const f = this.f, p = b.pose;
    b.noBlink = true;
    b.turnToward(b.homeYaw() * 0.5, 0.15);
    const shake = (j: number, amp: number) => {
      const yaws = [1, 1, -1, -1, 0.8, 0.8, -0.6, -0.6, 0.25, 0];
      if (j >= 0 && j < yaws.length) p.yaw += yaws[j] * amp;
    };
    if (this.kind === 'tired') {
      if (f < 16) {
        const k = f < 3 ? f / 3 : f < 11 ? 1 : Math.max(0, 1 - (f - 11) / 4);
        p.sq *= 1 + 0.08 * k;
        p.pitch -= 0.1 * k;
        p.mouthOpen = k;
        p.mouthWide = 1 + 0.2 * k;
        p.tongue = k > 0.6 ? 1 : 0;
        p.armL += 0.8 * k; p.armR += 0.8 * k;
        if (k > 0.3) p.eyeMode = EYE.squeeze; else p.lid = Math.max(p.lid, 0.6);
        return false;
      }
      const j = f - 16;
      shake(j, 0.24);
      p.lid = Math.max(p.lid, 0.62);
      p.hornL += 0.35; p.hornR += 0.35;
      p.mouthCurve = -0.6;
      p.sq *= 0.95;
      p.armL -= 0.3; p.armR -= 0.3;
      p.gazeY = -0.3;
      return j >= 16;
    }
    if (f < 9) {
      p.armL = p.armR = -0.25;
      p.swingL = p.swingR = 1.25;
      p.sq *= f % 3 === 1 ? 0.96 : 1.0;
      p.eyeMode = f > 1 ? EYE.happy : EYE.open;
      p.mouthCurve = 0.5;
      p.mouthWide = 0.8;
      b.gtx = 0; b.gty = -0.7; b.noLook = true;
      b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
      return false;
    }
    const j = f - 9;
    shake(j, 0.36);
    if (j < 10) { p.eyeMode = EYE.squeeze; p.mouthCurve = -0.8; p.armL += 0.4; p.armR += 0.4; }
    else { p.mouthCurve = -0.3; p.sq *= j === 10 ? 1.04 : 1; b.lookAt(b.world.camPos); }
    return j >= 16;
  }
}

class Treat implements Action {
  name = 'treat'; f = 0; soft = false;
  phase: 'look' | 'catch' | 'bring' | 'lick' | 'crunch' | 'toss' | 'joy' = 'look';
  pf = 0;
  side: number;
  vy = 0;
  stick: Faller;
  flying = false;
  spin = 0;
  constructor(b: Brain) {
    this.side = sideOf(b);
    this.stick = new Faller(b.world, 0.05, 0.3);
    this.stick.contain = false;
    Object.assign(b.props.lolli, { on: false, size: 1, spin: rnd(0, TAU) });
  }
  go(ph: Treat['phase']) { this.phase = ph; this.pf = 0; }
  hand(b: Brain, out: Vector3) { return b.rigged().centroid(this.side > 0 ? P_HANDL : P_HANDR, out); }
  arm(b: Brain, raise: number, swing: number, stretch = 1) {
    const p = b.pose;
    if (this.side > 0) { p.armL = raise; p.swingL = swing; p.stretchL = stretch; } else { p.armR = raise; p.swingR = swing; p.stretchR = stretch; }
  }
  place(b: Brain, candy: Vector3, axis: Vector3, len = STICK) {
    const L = b.props.lolli, cam = b.world.camPos;
    axis.normalize();
    L.len = len;
    L.x = candy.x; L.y = candy.y; L.z = candy.z;
    L.ax = axis.x; L.ay = axis.y; L.az = axis.z;
    _e.set(cam.x - candy.x, cam.y - candy.y, cam.z - candy.z).normalize();
    if (Math.abs(_e.dot(axis)) > 0.95) _e.set(0, 0, 1);
    L.nx = _e.x; L.ny = _e.y; L.nz = _e.z;
  }
  holdAxis(b: Brain, h: Vector3, wob: number, out: Vector3): Vector3 {
    const t = HOLD_TILT[b.species] ?? 0;
    const ox = h.x - b.x, oz = h.z - b.z, ol = Math.hypot(ox, oz) || 1;
    localX(b, _b);
    return out.set((ox / ol) * Math.sin(t), Math.cos(t), (oz / ol) * Math.sin(t)).addScaledVector(_b, wob).normalize();
  }
  holdUp(b: Brain, wob: number) {
    const h = this.hand(b, _a);
    this.holdAxis(b, h, wob, _c);
    this.place(b, _e.copy(h).addScaledVector(_c, GRIP), _c, GRIP + HAND_IN);
  }
  toMouth(b: Brain, k: number, gap: number) {
    const h = this.hand(b, _a).clone();
    const up = this.holdAxis(b, h, 0, new Vector3());
    const start = h.clone().addScaledVector(up, GRIP);
    localX(b, _b);
    const m = mouthAt(b, new Vector3(), 0.088 + gap).addScaledVector(_b, this.side * 0.04);
    const ky = ease(Math.min(1, k * 1.6)), kx = ease(k);
    const cpos = new Vector3(lerp(start.x, m.x, kx), lerp(start.y, m.y, ky), lerp(start.z, m.z, kx));
    const ax = cpos.clone().sub(h);
    const d = ax.length();
    if (d > STICK - 0.04) cpos.copy(h).addScaledVector(ax.normalize(), STICK - 0.04);
    this.place(b, cpos, ax.lengthSq() > 1e-6 ? ax : up.clone(), Math.min(STICK, cpos.distanceTo(h) + HAND_IN));
  }
  step(b: Brain) {
    const p = b.pose, L = b.props.lolli;
    this.pf++;
    b.noBlink = true;
    const k = this.pf - 1;
    switch (this.phase) {
      case 'look': {
        const r = ease(k / 4);
        this.arm(b, lerp(0, 1.95, r), 0.25);
        p.sq *= 1 - 0.04 * r;
        p.eyeSize = 1.12;
        p.mouthOpen = 0.18; p.mouthWide = 0.6;
        p.hornL -= 0.12; p.hornR -= 0.12;
        b.turnToward(b.homeYaw() * 0.6, 0.15);
        if (k === 2) {
          const h = this.hand(b, _a);
          const top = b.world.topY(h.z, -2) + STICK + 0.1;
          L.on = true;
          L.size = 1;
          const ax = this.holdAxis(b, h, 0, _b.clone());
          this.place(b, _e.set(h.x + ax.x * GRIP, Math.max(top, h.y + 1.2), h.z + ax.z * GRIP), _c.set(0, 1, 0));
          this.vy = 0;
        }
        if (L.on) {
          b.lookAt(_b.set(L.x, L.y, L.z));
          if (k > 2) {
            this.vy -= GRAVITY * DT;
            const h = this.hand(b, _a);
            const ax = this.holdAxis(b, h, 0, _c);
            L.x = h.x + ax.x * GRIP; L.z = h.z + ax.z * GRIP;
            L.y += this.vy * DT;
            if (L.y - GRIP * ax.y <= h.y) { this.holdUp(b, 0); this.go('catch'); }
          }
        }
        return false;
      }
      case 'catch': {
        this.arm(b, 1.95 - ([0.4, 0.22, 0.08][k] ?? 0), 0.25);
        p.sq *= [0.92, 0.97, 1.04, 1, 1, 1][k] ?? 1;
        p.eyeMode = k >= 1 ? EYE.happy : EYE.squeeze;
        p.mouthCurve = 1; p.mouthOpen = k >= 1 && k < 4 ? 0.45 : 0.1; p.blush = 0.6;
        this.holdUp(b, 0.16 * Math.sin(k * 1.9) * Math.exp(-k * 0.45));
        b.lookAt(_b.set(L.x, L.y, L.z));
        if (k === 1) b.spawnHeart(-this.side);
        if (k >= 6) this.go('bring');
        return false;
      }
      case 'bring': {
        const r = ease(k / 7);
        this.arm(b, lerp(1.95, 0.7, r), lerp(0.25, 1.45, r));
        this.toMouth(b, r, 0.05);
        p.eyeSize = 1.1; p.mouthOpen = 0.2 * r; p.blush = 0.5;
        b.lookAt(_b.set(L.x, L.y, L.z));
        if (k >= 7) this.go('lick');
        return false;
      }
      case 'lick': {
        const j = k % 10, n = Math.floor(k / 10);
        this.arm(b, 0.7, 1.45);
        p.eyeMode = EYE.happy;
        p.blush = 0.8;
        b.gtx = 0; b.gty = 0; b.noLook = true;
        let gap = 0.04;
        if (j < 3) { p.pitch -= 0.03 * j; p.mouthOpen = 0.15 * j; }
        else if (j < 6) {
          p.pitch += 0.1; p.roll += this.side * 0.07;
          p.mouthOpen = 0.55; p.tongue = 1; p.mouthWide = 1.05;
          gap = -0.005;
          if (j === 4) L.size = Math.max(0.3, L.size - 0.23);
        } else {
          p.mouthCurve = 1; p.mouthWide = 0.9;
          p.roll += (j % 2 ? 0.035 : -0.035);
          p.hornL += j % 2 ? 0.1 : -0.04; p.hornR += j % 2 ? -0.04 : 0.1;
          if (j === 7 && n === 1) b.spawnHeart(this.side);
        }
        this.toMouth(b, 1, gap);
        if (k >= 29) this.go('crunch');
        return false;
      }
      case 'crunch': {
        this.arm(b, 0.7, 1.45);
        p.blush = 1;
        if (k < 3) {
          p.mouthOpen = [0.5, 0.8, 0.4][k]; p.pitch += 0.12; p.eyeMode = EYE.happy;
          this.toMouth(b, 1, [0.0, -0.06, -0.11][k]);
          if (k === 2) {
            L.size = 0;
            b.care.add(GAINS.treat);
            b.emit('treat');
          }
          return false;
        }
        p.mouthOpen = 0; p.mouthWide = 0.65; p.mouthCurve = 0.9;
        p.sq *= k % 2 ? 0.97 : 1.02;
        p.eyeMode = EYE.happy;
        this.toMouth(b, 1, -0.11);
        if (k >= 10) this.go('toss');
        return false;
      }
      case 'toss': {
        if (!this.flying) {
          const r = ease(k / 3);
          this.arm(b, lerp(0.7, 2.5, r), lerp(1.45, -0.6, r));
          const h = this.hand(b, _a);
          localX(b, _b);
          _c.set(0, 1, 0).addScaledVector(_b, -this.side * 0.4 * r).normalize();
          this.place(b, _e.copy(h).addScaledVector(_c, GRIP * 0.8), _c, GRIP * 0.8 + HAND_IN);
          if (k >= 3) {
            this.flying = true;
            this.stick.p.set(L.x, L.y, L.z);
            localX(b, _b);
            this.stick.launch(_b.x * this.side * 2.3, 2.6, _b.z * this.side * 2.3 - 0.6);
          }
          p.eyeMode = EYE.happy; p.mouthCurve = 1;
          return false;
        }
        this.stepStick(b);
        this.arm(b, lerp(2.5, 0.2, ease((k - 4) / 4)), 0);
        b.lookAt(_b.set(L.x, L.y, L.z));
        p.eyeSize = 1.08;
        if (k >= 10 || !L.on) this.go('joy');
        return false;
      }
      case 'joy': {
        if (this.flying) this.stepStick(b);
        b.lookAt(b.world.camPos);
        b.turnToward(b.homeYaw(), 0.2);
        if (k < HOP.length) b.hopPose(k, 0.7);
        p.eyeMode = EYE.happy; p.mouthCurve = 1; p.blush = 0.5;
        if (k >= HOP.length + 2 && L.on && k > 30) { this.poof(b); }
        return k >= HOP.length + 2 && !L.on;
      }
    }
    return false;
  }
  stepStick(b: Brain) {
    const L = b.props.lolli, s = this.stick;
    s.step();
    this.spin += 0.95;
    _c.set(Math.sin(this.spin) * 0.3, Math.cos(this.spin), Math.sin(this.spin));
    this.place(b, _e.copy(s.p), _c);
    if (!b.world.onScreen(s.p, 0.45)) { L.on = false; this.flying = false; }
  }
  poof(b: Brain) {
    const L = b.props.lolli;
    if (L.on) Object.assign(b.props.puff, { age: 2, x: L.x, y: L.y, z: L.z, size: 0.4 });
    L.on = false;
    this.flying = false;
  }
  end(b: Brain) { this.poof(b); }
}

interface FoamSpot { dx: number; dz: number; y: number; r: number; at: number }

class Wash implements Action {
  name = 'wash'; f = 0; soft = false;
  phase: 'foam' | 'brush' | 'scrub' | 'lift' | 'rinse' | 'shake' | 'shine' = 'foam';
  pf = 0;
  quick: boolean;
  strokes: number;
  inc: number;
  spots: FoamSpot[] = [];
  wink: number;
  bx = 0; by = 0; bz = 0;
  cx: number; cz: number;
  constructor(b: Brain) {
    this.quick = b.care.clean > 0.97;
    this.strokes = this.quick ? 2 : 6;
    this.inc = Math.max(0, 1 - b.care.clean) / this.strokes;
    this.wink = sideOf(b);
    this.cx = b.x; this.cz = b.z;
    const n = this.quick ? 7 : 11;
    const s = b.pose.scale;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + 0.35 + rnd(-0.12, 0.12);
      const rr = (0.3 + 0.05 * (i % 2)) * s;
      this.spots.push({ dx: Math.sin(a) * rr, dz: Math.cos(a) * rr, y: (0.05 + 0.035 * (i % 3)) * s, r: (0.085 + 0.012 * ((i * 7) % 3)) * s, at: 1 + i * (this.quick ? 1.2 : 1.4) });
    }
    if (!this.quick) {
      for (const a of [-0.6, 0.15, 0.85]) {
        const rr = 0.3 * s;
        this.spots.push({ dx: Math.sin(a + b.yaw) * rr, dz: Math.cos(a + b.yaw) * rr, y: 0.17 * s, r: 0.075 * s, at: 15 + a * 2 });
      }
    }
  }
  go(ph: Wash['phase']) { this.phase = ph; this.pf = 0; }
  grow(age: number) { return age < 0 ? 0 : age < 1 ? 0.45 : age < 2 ? 0.88 : age < 3 ? 1.1 : 1; }
  pile(b: Brain, t: number, shrink: number) {
    const F = b.props.foam;
    this.spots.forEach((s, i) => {
      const k = this.grow(t - s.at) * shrink;
      Object.assign(F[i], { x: this.cx + s.dx, y: s.y * (0.6 + 0.4 * shrink), z: this.cz + s.dz, r: s.r * k });
    });
  }
  suds(b: Brain, n: number, shrink: number) {
    const F = b.props.foam;
    const base = this.spots.length;
    b.headTop(_a);
    localX(b, _b);
    for (let i = 0; i < 3; i++) {
      const f = F[base + i];
      if (!f) continue;
      const on = i < n;
      const ox = [-0.07, 0.06, 0.0][i], oy = [0.0, 0.01, 0.05][i];
      f.x = _a.x + _b.x * ox; f.y = _a.y + oy - 0.02; f.z = _a.z + _b.z * ox;
      f.r = on ? [0.06, 0.055, 0.05][i] * b.pose.scale * shrink : 0;
    }
  }
  topUnder(b: Brain, x: number, z: number): number {
    const r = b.rigged();
    localX(b, _c);
    let top = 0;
    for (let i = 0; i < r.count; i++) {
      const v = r.pts[i];
      const k = r.kind[i];
      if (k !== P_BODY && k !== P_GEAR && k !== P_HEAD) continue;
      const dx = v.x - x, dz = v.z - z;
      const along = dx * _c.x + dz * _c.z, across = -dx * _c.z + dz * _c.x;
      if (Math.abs(along) < 0.15 && Math.abs(across) < 0.09) top = Math.max(top, v.y);
    }
    return top;
  }
  splay(b: Brain, amt: number) {
    if (b.species !== 'tumblenub' && b.species !== 'fuzzle') return;
    b.pose.hornL += amt; b.pose.hornR += amt;
  }
  brush(b: Brain, ox: number, lift: number, roll: number) {
    const R = b.props.brush;
    b.headTop(_a);
    localX(b, _b);
    const x = _a.x + _b.x * ox, z = _a.z + _b.z * ox;
    const y = this.topUnder(b, x, z) - 0.008 + lift;
    Object.assign(R, { on: true, x, y, z, yaw: b.yaw, roll, pitch: 0.3 });
  }
  step(b: Brain) {
    const p = b.pose;
    this.pf++;
    const k = this.pf - 1;
    b.noBlink = true;
    b.turnToward(b.homeYaw() * 0.5, 0.12);
    switch (this.phase) {
      case 'foam': {
        this.pile(b, k, 1);
        b.gtx = 0; b.gty = -0.75; b.noLook = true;
        b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
        p.eyeSize = 1.1;
        p.mouthOpen = k > 3 ? 0.3 : 0; p.mouthCurve = 1;
        p.armL += 0.55; p.armR += 0.55;
        p.sq *= k % 4 === 1 ? 0.96 : 1;
        const last = Math.max(...this.spots.map((s) => s.at)) + 3;
        if (k >= last) this.go('brush');
        return false;
      }
      case 'brush': {
        this.pile(b, 99, 1);
        const r = ease(k / 7);
        this.splay(b, 0.5 * ease(Math.min(1, k / 5)));
        this.brush(b, 0, lerp(1.4, 0, r), 0);
        b.lookAt(_c.set(b.props.brush.x, b.props.brush.y, b.props.brush.z));
        p.eyeSize = 1.12;
        p.mouthOpen = 0.2;
        if (k >= 7) { p.sq *= 0.94; p.wink = this.wink; }
        if (k >= 8) this.go('scrub');
        return false;
      }
      case 'scrub': {
        this.pile(b, 99, 1);
        const j = k % 4, n = Math.floor(k / 4);
        const ox = [0.075, 0.0, -0.075, 0.0][j];
        this.splay(b, 0.5);
        this.brush(b, ox, 0, [0.14, 0, -0.14, 0][j]);
        p.wink = this.wink;
        p.mouthCurve = 0.9; p.mouthOpen = j % 2 ? 0.25 : 0.1; p.mouthWide = 1.1;
        p.blush = 0.6;
        p.sq *= j % 2 ? 1.0 : 0.95;
        p.roll += -ox * 0.7;
        p.hornL += j === 0 ? 0.18 : j === 2 ? -0.1 : 0; p.hornR += j === 2 ? 0.18 : j === 0 ? -0.1 : 0;
        b.gtx = 0; b.gty = 0.6; b.noLook = true;
        b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
        if (j === 1) b.care.add({ clean: this.inc });
        this.suds(b, Math.min(3, n + 1), 1);
        if (k >= this.strokes * 4 - 1) { if (b.care.clean < 0.999 && !this.quick) b.care.set({ clean: 1 }); this.go('lift'); }
        return false;
      }
      case 'lift': {
        this.pile(b, 99, 1);
        this.suds(b, 3, 1);
        const up = [0.03, 0.08, 0.16, 0.28, 0.45, 0.68, 0.96, 1.3][k] ?? 1.3;
        this.splay(b, 0.5 * (1 - ease(Math.min(1, k / 6))));
        this.brush(b, 0, up, 0);
        const R = b.props.brush;
        b.lookAt(_c.set(R.x, R.y, R.z));
        p.wink = k < 2 ? this.wink : 0;
        p.mouthCurve = 1;
        if (k >= 7 || !b.world.onScreen(_c, 0.3)) { R.on = false; if (k >= 7) this.go('rinse'); }
        return false;
      }
      case 'rinse': {
        const sh = Math.max(0, 1 - (k + 1) / 7);
        this.pile(b, 99, sh * sh * (3 - 2 * sh) * 0.85 + (sh > 0 ? 0.15 * sh : 0));
        this.suds(b, 3, sh);
        p.mouthCurve = 1; p.eyeMode = k > 2 ? EYE.happy : EYE.open;
        b.lookAt(b.world.camPos);
        if (k >= 7) { for (const f of b.props.foam) f.r = 0; this.go('shake'); }
        return false;
      }
      case 'shake': {
        const len = this.quick ? 8 : 12;
        b.noLean = true;
        if (k < 2) { p.sq *= [0.94, 0.9][k]; p.eyeMode = EYE.squeeze; return false; }
        const j = k - 2;
        if (j < len) {
          const amp = 0.48 * (1 - j / (len + 2));
          p.yaw += (j % 2 ? -1 : 1) * amp;
          p.roll += (j % 2 ? 1 : -1) * 0.1 * (1 - j / len);
          p.eyeMode = EYE.squeeze;
          p.mouthCurve = 0.6; p.mouthOpen = 0.2;
          p.armL += 0.5; p.armR += 0.5;
          if (j % 2 === 0 && j < len - 2) {
            localX(b, _a);
            for (const sgn of [1, -1]) {
              const s = sgn * (j % 4 === 0 ? 1 : -1);
              b.drop(b.x + _a.x * s * 0.3, rnd(0.25, 0.45) * p.scale, b.z + _a.z * s * 0.3 + 0.05,
                _a.x * s * rnd(1.0, 1.5), rnd(1.3, 1.9), _a.z * s * rnd(1.0, 1.5) + rnd(0, 0.3));
            }
          }
          return false;
        }
        p.sq *= j === len ? 1.05 : 1;
        if (j >= len + 1) this.go('shine');
        return false;
      }
      case 'shine': {
        b.lookAt(b.world.camPos);
        p.eyeMode = k < 12 ? EYE.happy : EYE.open;
        p.mouthCurve = 1; p.mouthWide = 1.15; p.blush = 0.7;
        p.sq *= 1.03;
        p.armL += 0.5; p.armR += 0.5;
        if (k === 0) { b.care.add(GAINS.wash); b.emit('wash'); }
        const S = [[-0.32, 0.58, 0.095, 0], [0.34, 0.4, 0.08, 2], [-0.12, 0.82, 0.075, 4], [0.24, 0.74, 0.09, 6], [-0.38, 0.24, 0.07, 8]];
        localX(b, _a);
        for (const [ox, oy, sz, at] of S) {
          if (k === at) b.spark(b.x + _a.x * ox * p.scale, oy * p.scale, b.z + _a.z * ox * p.scale + 0.12, sz * p.scale, 9);
        }
        return k >= 16;
      }
    }
    return false;
  }
  end(b: Brain) {
    const R = b.props.brush;
    if (R.on) Object.assign(b.props.puff, { age: 2, x: R.x, y: R.y + 0.05, z: R.z, size: 0.4 });
    R.on = false;
    let any = false;
    for (const f of b.props.foam) { if (f.r > 0) any = true; f.r = 0; }
    if (any) Object.assign(b.props.puff, { age: 1, x: b.x, y: 0.12, z: b.z, size: 0.9 });
  }
}

const JUMP: [number, number, number][] = [
  [0.88, 0, -0.3], [0.8, 0, -0.4], [1.18, 0.1, 1.1], [1.1, 0.22, 1.25], [1.04, 0.31, 1.3], [1.0, 0.35, 1.3], [1.0, 0.36, 1.3],
  [1.02, 0.32, 1.25], [1.05, 0.22, 1.15], [1.08, 0.09, 0.9], [0.8, 0, 0.3], [1.06, 0, 0.2], [0.98, 0, 0.1],
];

class Bubbles implements Action {
  name = 'bubbles'; f = 0; soft = false;
  spawned = 0;
  pops = 0;
  emitted = false;
  jump = -1;
  side: number;
  finale = -1;
  reach = 0.7;
  constructor(b: Brain) {
    const [hx] = b.world.home();
    this.side = b.x > hx ? -1 : 1;
    b.rigged();
    this.reach = b.rig.highest([P_HEAD, P_GEAR]);
  }
  spawn(b: Brain, i: number) {
    const s = b.props.soap.find((o) => !o.on);
    if (!s) return;
    const decoy = i === 3;
    const pa = b.world.patch;
    const z = clamp(decoy ? b.z - 0.55 : b.z + rnd(-0.1, 0.06), pa.z0 + 0.1, pa.z1 - 0.1);
    const y = 0.52 + rnd(0, 0.14) + (decoy ? 0.2 : 0);
    const side = i % 2 === 0 ? this.side : -this.side;
    const x = b.world.offscreenX(-side, y, z, 0.12);
    Object.assign(s, { on: true, x, y, z, r: rnd(0.072, 0.092), vx: side * rnd(0.3, 0.36), vy: rnd(0.04, 0.065), vz: 0, age: 0, wob: rnd(0, TAU) });
  }
  target(b: Brain) {
    let best = null as Props['soap'][number] | null, bt = Infinity;
    for (const s of b.props.soap) {
      if (!s.on || Math.abs(s.z - b.z) > 0.28 || s.y > this.reach + 0.55) continue;
      const toward = (b.x - s.x) * s.vx > 0 || Math.abs(b.x - s.x) < 0.3;
      const t = Math.abs(b.x - s.x) / Math.max(0.05, Math.abs(s.vx)) + (toward ? 0 : 6);
      if (t < bt) { bt = t; best = s; }
    }
    return best;
  }
  contact(b: Brain) {
    const r = b.rigged();
    for (const s of b.props.soap) {
      if (!s.on) continue;
      for (let i = 0; i < r.count; i++) {
        const k = r.kind[i];
        if (k !== P_HEAD && k !== P_GEAR && k !== P_HANDL && k !== P_HANDR && k !== P_BODY) continue;
        if (r.pts[i].distanceTo(_a.set(s.x, s.y, s.z)) < s.r + 0.012) {
          s.on = false;
          b.popAt(s.x, s.y, s.z, s.r);
          this.pops++;
          b.spawnHeart(s.x > b.x ? 1 : -1);
          if (!this.emitted && this.pops >= 2) this.reward(b);
          break;
        }
      }
    }
  }
  reward(b: Brain) {
    this.emitted = true;
    b.care.add(GAINS.bubbles);
    b.emit('bubbles');
  }
  step(b: Brain) {
    const p = b.pose, f = this.f;
    b.noBlink = true;
    if (this.spawned < 4 && f === 3 + this.spawned * 14) this.spawn(b, this.spawned++);
    if (this.finale >= 0) {
      const k = this.finale++;
      b.lookAt(b.world.camPos);
      b.turnToward(b.homeYaw(), 0.2);
      if (this.pops > 0) {
        b.hopPose(k, 0.8);
        p.eyeMode = EYE.happy; p.mouthCurve = 1; p.blush = 0.5;
      } else { p.mouthCurve = -0.2; p.sq *= k === 2 ? 0.95 : 1; }
      return k >= HOP.length + 2;
    }
    if (this.jump >= 0) {
      const j = this.jump++;
      const [sq, hop, arm] = JUMP[j];
      p.sq *= sq; p.hop += hop;
      if (arm > 0) cheer(p, arm); else { p.armL += arm; p.armR += arm; }
      p.eyeMode = j >= 2 && j < 10 ? EYE.happy : EYE.open;
      p.mouthOpen = hop > 0.05 ? 0.55 : 0.15; p.mouthCurve = 1;
      const t = this.target(b);
      if (t) b.lookAt(_a.set(t.x, t.y, t.z));
      if (j >= 2 && j <= 9) this.contact(b);
      if (this.jump >= JUMP.length) this.jump = -1;
      return false;
    }
    if (this.pops >= 3 || f > 12 * 11 || (this.pops >= 2 && f > 12 * 8) || (this.spawned >= 4 && !this.target(b) && f > 60)) {
      if (!this.emitted && this.pops > 0) this.reward(b);
      this.finale = 0;
      return false;
    }
    const t = this.target(b);
    if (!t) {
      b.lookAt(b.world.camPos);
      b.turnToward(b.homeYaw(), 0.15);
      p.eyeSize = 1.06;
      return false;
    }
    b.lookAt(_a.set(t.x, t.y, t.z));
    p.eyeSize = 1.12; p.mouthCurve = 0.9;
    const lead = 0.55;
    const px = t.x + t.vx * lead, py = t.y + t.vy * lead;
    const [tx] = b.world.clampWalk(px, b.z);
    const dx = tx - b.x;
    if (Math.abs(px - b.x) < 0.09 && py - t.r < this.reach + 0.36 && py > this.reach - 0.05) { this.jump = 0; return false; }
    if (Math.abs(dx) > 0.03) b.walkStep(tx, b.z, 0.55, 3.2);
    else b.turnToward(Math.atan2(t.x - b.x, 0.8), 0.25);
    return false;
  }
}

class Dance implements Action {
  name = 'dance'; f = 0; soft = false;
  plant: number;
  pivot = new Vector3();
  pivotIdx = -1;
  yaw0: number;
  constructor(b: Brain, public kind: number) {
    this.plant = sideOf(b);
    this.yaw0 = b.yaw;
  }
  tada(b: Brain, k: number) {
    const p = b.pose;
    cheer(p);
    p.eyeMode = k < 6 ? EYE.happy : EYE.open;
    p.mouthOpen = k < 5 ? 0.5 : 0; p.mouthCurve = 1; p.mouthWide = 1.15; p.blush = 0.6;
    p.sq *= [1.06, 1.02, 1.0][k] ?? 1;
    b.lookAt(b.world.camPos);
  }
  step(b: Brain) {
    b.noBlink = true;
    b.noLean = true;
    const done = this.kind === 0 ? this.spin(b) : this.kind === 1 ? this.shuffle(b) : this.hop(b);
    if (done) { b.care.add(GAINS.dance); b.emit('dance'); }
    return done;
  }
  spin(b: Brain): boolean {
    const p = b.pose, f = this.f;
    const free = -this.plant;
    const lift = (k: number) => {
      const ft: [number, number, number] = [0.06 * k, -0.03 * k, 0.7 * k];
      if (free > 0) p.footL = ft; else p.footR = ft;
    };
    if (f === 0) {
      const r = b.rigged();
      const kind = this.plant > 0 ? P_FOOTL : P_FOOTR;
      for (let i = 0; i < r.count; i++) if (r.kind[i] === kind) { this.pivotIdx = i; break; }
      this.pivot.copy(r.pts[this.pivotIdx]);
    }
    if (f < 4) {
      const k = (f + 1) / 4;
      lift(k);
      p.armL += 0.9 * k; p.armR += 0.9 * k;
      p.sq *= 1 - 0.06 * k;
      p.eyeSize = 1.08; p.mouthCurve = 1;
      b.lookAt(b.world.camPos);
    } else if (f < 24) {
      const k = ease((f - 3) / 20);
      b.yaw = this.yaw0 + 2 * TAU * k;
      p.yaw = b.yaw;
      lift(1);
      p.armL += 1.1; p.armR += 1.1;
      p.eyeMode = EYE.happy; p.mouthOpen = 0.45; p.mouthCurve = 1; p.blush = 0.6;
      b.gtx = b.gty = 0; b.noLook = true;
    } else if (f < 26) {
      b.yaw = wrap(this.yaw0);
      p.yaw = b.yaw;
      lift(f === 24 ? 0.3 : 0);
      p.sq *= f === 24 ? 0.9 : 1.04;
      p.armL += 1.0; p.armR += 1.0;
      p.eyeMode = EYE.happy; p.mouthCurve = 1;
    } else this.tada(b, f - 26);
    if (this.pivotIdx >= 0) {
      b.pinPoint(this.pivotIdx, this.pivot);
      b.x = p.x; b.z = p.z;
      p.hop = Math.max(0, p.hop);
    }
    return f >= 35;
  }
  shuffle(b: Brain): boolean {
    const p = b.pose, f = this.f;
    const d = 0.12;
    const steps = [1, 1, -1, -1];
    const n = Math.floor(f / 6), j = f % 6;
    let s = 0, fL = 0, fR = 0, liftL = 0, liftR = 0;
    let pos = 0;
    for (let i = 0; i < Math.min(n, steps.length); i++) pos += steps[i] * d;
    if (n < steps.length) {
      const dir = steps[n];
      const leadL = dir > 0;
      const a = ease((j + 1) / 2), m = ease((j - 1) / 2), t = ease((j - 3) / 2);
      const lead = a * dir * d, trail = t * dir * d;
      s = pos + m * dir * d;
      fL = pos + (leadL ? lead : trail);
      fR = pos + (leadL ? trail : lead);
      const arc = (k: number) => (k > 0 && k < 1 ? 0.05 * Math.sin(Math.PI * k) : 0);
      liftL = leadL ? arc((j + 1) / 2.5) : arc((j - 3) / 2.5);
      liftR = leadL ? arc((j - 3) / 2.5) : arc((j + 1) / 2.5);
      p.roll += dir * 0.05 * Math.sin(Math.PI * clamp((j - 1) / 3, 0, 1));
      p.sq *= j === 0 || j === 3 ? 0.95 : 1;
      const sw = Math.sin((f / 6) * Math.PI);
      p.armL += 0.9 + 0.3 * sw; p.armR += 0.9 - 0.3 * sw;
      p.swingL = 0.7 * sw; p.swingR = -0.7 * sw;
      p.eyeMode = EYE.happy; p.mouthOpen = 0.35; p.mouthCurve = 1; p.blush = 0.5;
      p.hornL += j === 0 ? 0.15 : 0; p.hornR += j === 3 ? 0.15 : 0;
    } else {
      s = pos; fL = pos; fR = pos;
      this.tada(b, f - steps.length * 6);
    }
    p.sideL = fL - s;
    p.sideR = -(fR - s);
    p.footL = [liftL, 0, liftL * 6];
    p.footR = [liftR, 0, liftR * 6];
    localX(b, _a);
    p.x = b.x + _a.x * s;
    p.z = b.z + _a.z * s;
    b.settleFeet();
    return f >= steps.length * 6 + 8;
  }
  hop(b: Brain): boolean {
    const p = b.pose, f = this.f;
    b.lookAt(b.world.camPos);
    if (f < 3) {
      p.sq *= [0.94, 0.86, 0.82][f];
      p.armL -= 0.4; p.armR -= 0.4;
      p.eyeMode = EYE.squeeze; p.mouthCurve = 0.8;
      return false;
    }
    const H = [0.13, 0.27, 0.37, 0.43, 0.45, 0.43, 0.35, 0.21, 0.07];
    const S = [1.2, 1.12, 1.05, 1.0, 1.0, 1.0, 1.02, 1.06, 1.1];
    const k = f - 3;
    if (k < H.length) {
      p.hop += H[k]; p.sq *= S[k];
      cheer(p, 1.25);
      p.footL = [0.03, 0.02, 0.5]; p.footR = [0.03, 0.02, 0.5];
      p.eyeMode = EYE.happy; p.mouthOpen = 0.6; p.mouthCurve = 1; p.blush = 0.7;
      if (k === 3) b.spawnHeart(-1);
      return false;
    }
    const m = k - H.length;
    if (m < 3) { p.sq *= [0.78, 0.92, 1.05][m]; cheer(p, 1.1); p.eyeMode = EYE.happy; p.mouthCurve = 1; return false; }
    const w = m - 3;
    if (w < 10) {
      const B = [0.04, 0.08, 0.04, 0, 0.04, 0.08, 0.04, 0, 0, 0];
      p.hop += B[w]; p.sq *= B[w] === 0 && w < 8 ? 0.94 : 1.02;
      const wave = w % 4 < 2 ? 1 : -1;
      cheer(p, 1.0, 0.3 * wave);
      p.eyeMode = EYE.happy; p.mouthOpen = 0.4; p.mouthCurve = 1; p.blush = 0.6;
      if (w === 5) b.spawnHeart(1);
      return false;
    }
    this.tada(b, w - 10);
    return w >= 16;
  }
}

class Trick implements Action {
  name = 'trick'; f = 0; soft = false;
  contact = { idx: -1, w: new Vector3() };
  phase = 'walk';
  pf = 0;
  rx = 0; rz = 0; rdir = 1; yaw0 = 0;
  ball: Faller | null = null;
  onHead = -1;
  bounce = 0;
  spinQ = new Quaternion();
  constructor(b: Brain, public kind: number) {
    this.yaw0 = b.yaw;
    if (kind === 1) {
      const [lo] = b.world.clampWalk(-99, b.z, ROLL_MARGIN, 0.3);
      const [hi, z] = b.world.clampWalk(99, b.z, ROLL_MARGIN, 0.3);
      this.rdir = b.x > (lo + hi) / 2 ? -1 : 1;
      const span = Math.min(hi - lo, 2 * Math.PI * 0.21);
      this.rx = (lo + hi) / 2 - this.rdir * span / 2;
      this.rz = z;
    }
    if (kind === 2) this.throwBall(b);
  }
  go(ph: string) { this.phase = ph; this.pf = 0; }
  tada(b: Brain, k: number) {
    const p = b.pose;
    cheer(p);
    p.eyeMode = k < 6 ? EYE.happy : EYE.open;
    p.mouthOpen = k < 5 ? 0.5 : 0; p.mouthCurve = 1; p.mouthWide = 1.15; p.blush = 0.6;
    p.sq *= [1.06, 1.02, 1.0][k] ?? 1;
    b.lookAt(b.world.camPos);
  }
  finish(b: Brain) { b.emit('trick'); b.care.add(GAINS.trick); }
  step(b: Brain) {
    b.noBlink = true;
    b.noLean = true;
    const done = this.kind === 0 ? this.twirl(b) : this.kind === 1 ? this.roll(b) : this.balance(b);
    if (done) this.finish(b);
    return done;
  }
  twirl(b: Brain): boolean {
    const p = b.pose, f = this.f;
    const H = [0.12, 0.25, 0.35, 0.42, 0.46, 0.47, 0.45, 0.4, 0.31, 0.19, 0.06];
    const S = [1.08, 1.04, 1.01, 1.0, 1.0, 1.0, 1.0, 1.0, 1.01, 1.03, 1.06];
    const tuck = () => {
      p.armL = p.armR = 0.3; p.swingL = p.swingR = 0;
      p.footL = [0.03, 0.02, 0.45]; p.footR = [0.03, 0.02, 0.45];
    };
    if (f < 4) {
      p.sq *= [0.95, 0.89, 0.85, 0.87][f];
      p.armL -= 0.3; p.armR -= 0.3;
      p.eyeMode = f < 1 ? EYE.open : EYE.squeeze; p.mouthCurve = 0.8;
      b.lookAt(b.world.camPos);
      return false;
    }
    const k = f - 4;
    if (k < H.length) {
      const a = TAU * ease(k / (H.length - 1));
      b.yaw = this.yaw0 + a;
      p.yaw = b.yaw;
      p.hop += H[k]; p.sq *= S[k];
      tuck();
      p.eyeMode = EYE.happy; p.mouthOpen = 0.45; p.mouthCurve = 1; p.blush = 0.6;
      b.gtx = b.gty = 0; b.noLook = true;
      return false;
    }
    b.yaw = wrap(this.yaw0);
    p.yaw = b.yaw;
    const m = k - H.length;
    if (m < 5) {
      p.hop += [0, 0, 0.05, 0.04, 0][m];
      p.sq *= [0.8, 0.92, 1.04, 1.02, 0.95][m];
      cheer(p, 0.5 + 0.15 * m);
      p.eyeMode = m < 2 ? EYE.squeeze : EYE.happy; p.mouthCurve = 1; p.mouthOpen = 0.3;
      b.lookAt(b.world.camPos);
      return false;
    }
    const t = m - 5;
    this.tada(b, t);
    p.sq *= t < 10 ? 1.02 : 1;
    localX(b, _a);
    const SP = [[-0.36, 0.72, 0.1, 0], [0.38, 0.84, 0.085, 2], [0.04, 1.02, 0.075, 4]];
    for (const [ox, oy, sz, at] of SP) {
      if (t === at) b.spark(b.x + _a.x * ox * p.scale, oy * p.scale, b.z + _a.z * ox * p.scale + 0.12, sz * p.scale, 10);
    }
    return t >= 14;
  }
  roll(b: Brain): boolean {
    const p = b.pose;
    this.pf++;
    const k = this.pf - 1;
    const face = this.rdir > 0 ? Math.PI / 2 : -Math.PI / 2;
    switch (this.phase) {
      case 'walk': {
        const there = b.walkStep(this.rx, this.rz, 0.5, 3.0, ROLL_MARGIN, 0.3) || Math.hypot(this.rx - b.x, this.rz - b.z) < 0.03;
        p.eyeSize = 1.06; p.mouthCurve = 0.8;
        if (there || k > 12 * 6) { if (b.turnToward(face, 0.35)) this.go('tuck'); else b.stepPose(0.5); }
        return false;
      }
      case 'tuck': {
        const t = ease((k + 1) / 5);
        p.scale = lerp(1, 0.72, t);
        p.pitch = 0.5 * t;
        p.sq *= 1 - 0.08 * t;
        p.armL = p.armR = lerp(0, -0.3, t); p.swingL = p.swingR = 1.3 * t;
        p.footL = [0.0, 0.05 * t, 0.4 * t]; p.footR = [0.0, 0.05 * t, 0.4 * t];
        p.eyeMode = t > 0.4 ? EYE.squeeze : EYE.open; p.mouthCurve = 0.6;
        b.roll(this.contact);
        b.x = p.x; b.z = p.z;
        if (k >= 4) this.go('roll');
        return false;
      }
      case 'roll': {
        const t = ease((k + 1) / 15);
        p.scale = 0.72;
        p.pitch = lerp(0.5, TAU, t);
        p.sq *= 0.92;
        p.armL = p.armR = -0.3; p.swingL = p.swingR = 1.3;
        p.footL = [0.0, 0.05, 0.4]; p.footR = [0.0, 0.05, 0.4];
        p.eyeMode = EYE.squeeze; p.mouthCurve = 0.6;
        b.roll(this.contact);
        b.x = p.x; b.z = p.z;
        if (k >= 14) this.go('up');
        return false;
      }
      case 'up': {
        const t = ease((k + 1) / 4);
        p.scale = lerp(0.72, 1, t);
        p.pitch = 0;
        p.sq *= [0.9, 1.12, 1.04, 1.0, 1.0, 1.0][k] ?? 1;
        cheer(p, 1.2 * t);
        p.eyeMode = k < 2 ? EYE.squeeze : EYE.happy; p.mouthCurve = 1; p.mouthOpen = 0.4;
        b.settleFeet();
        if (k >= 5) this.go('turn');
        return false;
      }
      case 'turn': {
        p.eyeMode = EYE.happy; p.mouthCurve = 1;
        const [ix, iz] = b.world.clampWalk(b.x, b.z);
        if (Math.hypot(ix - b.x, iz - b.z) > 0.02 && k < 60) { b.walkStep(ix, iz, 0.4, 2.8, ROLL_MARGIN, 0.2); return false; }
        if (b.turnToward(b.homeYaw() * 0.6, 0.3) || k > 70) this.go('tada');
        else b.stepPose(0.6);
        return false;
      }
      default:
        this.tada(b, k);
        return k >= 8;
    }
  }
  throwBall(b: Brain) {
    const ball = new Faller(b.world, 0.12, 0.42, true);
    ball.contain = false;
    this.ball = ball;
    const [hx] = b.world.home();
    const side = b.x > hx ? -1 : 1;
    b.rigged();
    const y = b.rig.restOn(b.x, b.z, ball.radius);
    const from = new Vector3(0, 1.45, b.z - 0.15);
    from.x = b.world.offscreenX(side, from.y, from.z, 0.25);
    ball.p.copy(from);
    const T = 1.15;
    ball.v.set((b.x - from.x) / T, (y - from.y + 0.5 * GRAVITY * T * T) / T, (b.z - from.z) / T);
    ball.rest = false;
    Object.assign(b.props.ball, { on: true, x: from.x, y: from.y, z: from.z, r: ball.radius });
    this.phase = 'throw';
  }
  syncBall(b: Brain) {
    const B = b.props.ball, ba = this.ball!;
    B.x = ba.p.x; B.y = ba.p.y; B.z = ba.p.z;
    _m3.setFromMatrix4(_m4.makeRotationFromQuaternion(ba.spin));
    B.rot = _m3.toArray();
  }
  balance(b: Brain): boolean {
    const p = b.pose, ba = this.ball!, B = b.props.ball;
    this.pf++;
    const k = this.pf - 1;
    switch (this.phase) {
      case 'throw': {
        ba.v.y -= GRAVITY * DT;
        ba.p.addScaledVector(ba.v, DT);
        _ax.set(ba.v.z, 0, -ba.v.x).normalize();
        ba.spin.premultiply(_q.setFromAxisAngle(_ax, 0.25));
        this.syncBall(b);
        b.lookAt(ba.p);
        p.eyeSize = 1.12;
        p.armL += 0.9; p.armR += 0.9;
        p.sq *= ba.v.y < 0 && ba.p.y < 1.0 ? 0.96 : 1;
        b.rigged();
        const top = b.rig.restOn(ba.p.x, ba.p.z, ba.radius);
        if ((ba.v.y < 0 && ba.p.y <= Math.max(top, 0.5)) || k > 20) { this.onHead = 0; this.go('catch'); }
        return false;
      }
      case 'catch': {
        p.sq *= [0.86, 0.94, 1.04, 1.0, 1.0, 1.0][k] ?? 1;
        p.eyeMode = k < 2 ? EYE.squeeze : EYE.happy;
        p.armL += 1.2; p.armR += 1.2;
        this.bounce = [0, 0.06, 0.085, 0.06, 0, 0.018, 0][k] ?? 0;
        this.headBall(b, 0);
        if (k >= 6) this.go('hold');
        return false;
      }
      case 'hold': {
        const ox = 0.045 * Math.sin(k * 0.42) + 0.018 * Math.sin(k * 1.27);
        p.roll += -ox * 2.4;
        const wave = Math.sin(k * 0.9);
        p.armL += 1.25 + 0.35 * wave; p.armR += 1.25 - 0.35 * wave;
        p.mouthOpen = 0.22; p.tongue = 1; p.mouthCurve = 0.5;
        p.eyeSize = 1.05;
        b.gtx = 0; b.gty = 1; b.noLook = true;
        b.gx += (b.gtx - b.gx) * 0.65; b.gy += (b.gty - b.gy) * 0.65;
        if (ox > 0.03) p.footL = [0.025, 0, 0.3]; else if (ox < -0.03) p.footR = [0.025, 0, 0.3];
        this.bounce = 0;
        this.headBall(b, ox);
        if (k >= 38) this.go('toss');
        return false;
      }
      case 'toss': {
        if (k < 2) { p.sq *= [0.92, 0.86][k]; this.headBall(b, 0); return false; }
        if (k === 2) {
          p.sq *= 1.14; p.hop += 0.05;
          const [hx] = b.world.home();
          const out = Math.sign(b.x - hx) || 1;
          ba.launch(out * 2.1, 3.1, -0.4);
          this.onHead = -1;
        }
        ba.step();
        this.syncBall(b);
        if (!b.world.onScreen(ba.p, ba.radius * 1.2)) B.on = false;
        b.lookAt(ba.p);
        p.eyeSize = 1.1; p.mouthCurve = 1;
        if (k > 6 && (!B.on || k > 30)) this.go('tada');
        return false;
      }
      default: {
        if (B.on) {
          ba.step();
          this.syncBall(b);
          if (!b.world.onScreen(ba.p, ba.radius * 1.2)) B.on = false;
        }
        this.tada(b, k);
        return k >= 8 && !B.on;
      }
    }
  }
  headBall(b: Brain, ox: number) {
    const ba = this.ball!;
    b.headTop(_a);
    localX(b, _b);
    const x = _a.x + _b.x * ox, z = _a.z + _b.z * ox;
    const y = b.rig.restOn(x, z, ba.radius) + this.bounce;
    const dx = x - ba.p.x;
    ba.p.set(x, y, z);
    _ax.set(0, 0, 1).applyAxisAngle(_e.set(0, 1, 0), b.yaw);
    ba.spin.premultiply(_q.setFromAxisAngle(_ax, -dx / ba.radius));
    this.syncBall(b);
  }
  end(b: Brain) {
    const B = b.props.ball;
    if (B.on) Object.assign(b.props.puff, { age: 2, x: B.x, y: B.y, z: B.z, size: 0.45 });
    if (this.kind === 2) B.on = false;
    b.pose.scale = 1;
  }
}
