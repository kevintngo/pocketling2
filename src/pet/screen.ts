import { Color, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import { EYES, LCD_CELLS, MAX_LEVEL, PATTERNS } from '../contract';
import type { ActionKey, Look, Needs, PetEvent, PetScreen, Progress, SceneId, TouchPhase } from '../contract';
import { Brain, FPS } from './brain';
import { Care, GREET_AFTER_H, MAX_AWAY_H } from './care';
import { hex, lin, mixLin } from './colour';
import type { RGB } from './colour';
import { buildPalette, cleanLook, lookKey, PAL_SIZE, sceneLight } from './look';
import { fitCamera, loadPictures, loadScenes } from './scenes';
import type { Cam, Pictures, SceneData } from './scenes';
import { Strip } from './strip';
import { Thumbs } from './thumbs';
import { TUNE } from './tune';
import { emptyFx, PetView, STRIP_H } from './view';
import type { FxState } from './view';
import { World } from './world';

const W = LCD_CELLS.x, H = LCD_CELLS.y;
const FX_DT = 1 / TUNE.fxFps;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const fin = (x: number, or = 0) => (Number.isFinite(x) ? x : or);

interface Shown { data: SceneData; cam: Cam; pics: Pictures }

const _v = new Vector3(), _k = new Vector3(), _s = new Vector3();

export class Screen {
  readonly view = new PetView();
  readonly care = new Care();
  readonly strip: Strip;
  readonly thumbs: Thumbs;
  readonly api: PetScreen;
  private firstShown: (() => void) | null = null;
  private readonly firstFrame = new Promise<void>((done) => { this.firstShown = done; });
  brain: Brain | null = null;
  world: World | null = null;
  look: Look;
  shown: Look;
  scenes: SceneData[] | null = null;
  cur: Shown | null = null;
  next: Shown | null = null;
  want: SceneId;
  private pics = new Map<SceneId, Promise<Pictures>>();
  private loadedPics = new Map<SceneId, Pictures>();
  private compiled = false;
  private failed = 0;
  private retryAt = 0;

  readonly fx: FxState = emptyFx();
  night = 0;
  power = 0;
  wipe = -1;
  private switched = false;
  flash = 0;
  level = 1;
  fraction = 0;
  shownLevel = 1;
  levelTick = -1;
  blink = false;
  private blinkT = 0;
  private fxAcc = 0;
  private stepAcc = 0;
  private sinceStep = 1;
  private kick = false;
  private palKey = '';
  private readonly pal = new Float32Array(PAL_SIZE * 3);
  private saveT = 0;
  private spin = 0;
  private hiddenAt = 0;
  private photoWait: { resolve: (b: Blob) => void; reject: (e: unknown) => void; t: number } | null = null;
  private stripDirty = true;
  backlight = 1;
  onEvent: ((e: PetEvent) => void) | null = null;
  time = 0;

  constructor(readonly renderer: WebGLRenderer, init: { look: Look; scene: SceneId }) {
    this.look = cleanLook(init.look);
    this.shown = { ...this.look };
    this.want = init.scene;
    this.care.load();
    this.strip = new Strip(W, STRIP_H, this.view.strip.image.data as Uint8Array);
    this.thumbs = new Thumbs(this.view, renderer);
    this.clearPanel();
    this.view.compile(renderer).then(() => { this.compiled = true; }, () => { this.compiled = true; });
    this.requestScene(this.want);
    addEventListener('pagehide', this.save);
    document.addEventListener('visibilitychange', this.onVisibility);
    renderer.domElement.addEventListener('webglcontextrestored', this.onRestored);
    this.api = this.makeApi();
  }

  private readonly save = () => this.care.save();

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') { this.save(); this.hiddenAt = Date.now(); return; }
    if (this.hiddenAt) {
      const hours = clamp(fin((Date.now() - this.hiddenAt) / 3.6e6), 0, MAX_AWAY_H);
      const b = this.brain;
      if (this.care.hatched) this.care.advance(hours);
      if (b && hours > GREET_AFTER_H && this.care.lights && !b.egg) b.greet();
      this.hiddenAt = 0;
    }
    this.view.invalidate();
    this.stripDirty = true;
  };

  private readonly onRestored = () => {
    this.view.invalidate();
    this.view.strip.needsUpdate = true;
    this.stripDirty = true;
  };

  private clearPanel() {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const c = new Color();
    r.getClearColor(c);
    const a = r.getClearAlpha();
    r.setRenderTarget(this.view.target);
    r.setClearColor(0x050607, 1);
    r.clear(true, false, false);
    r.setRenderTarget(prev);
    r.setClearColor(c, a);
  }

  private sceneData(id: SceneId): SceneData | null {
    return this.scenes?.find((s) => s.id === id) ?? null;
  }

  requestScene(id: SceneId) {
    this.want = id;
    const known = this.pics.get(id);
    if (known) return;
    const p = loadScenes().then((doc) => {
      this.scenes = doc.scenes;
      const s = this.sceneData(id);
      if (!s) throw new Error(`no scene ${id}`);
      return loadPictures(s);
    });
    this.pics.set(id, p);
    p.then((pics) => {
      this.loadedPics.set(id, pics);
      this.failed = 0;
    }, () => {
      this.pics.delete(id);
      this.failed++;
      this.retryAt = this.time + Math.min(8, 1 + this.failed);
    });
  }

  private readyScene(id: SceneId): Shown | null {
    const pics = this.loadedPics.get(id);
    const data = this.sceneData(id);
    if (!pics || !data) return null;
    return { data, pics, cam: fitCamera(data) };
  }

  private boot(): boolean {
    if (this.cur) return true;
    if (!this.compiled) return false;
    const s = this.readyScene(this.want);
    if (!s) return false;
    this.cur = s;
    this.world = new World(s.cam);
    const b = new Brain(this.care, this.world, this.look.species);
    b.emit = (e) => this.emit(e);
    this.brain = b;
    this.night = this.care.lights ? 0 : 1;
    if (!this.care.fresh && this.care.awayHours > GREET_AFTER_H && this.care.lights && this.care.hatched) b.greet();
    b.step();
    return true;
  }

  emit(e: PetEvent) {
    try { this.onEvent?.(e); } catch (err) { queueMicrotask(() => { throw err; }); }
  }

  update(dt: number): boolean {
    dt = clamp(fin(dt), 0, 1);
    this.time += dt;
    if (this.care.hatched) this.care.advance(dt / 3600);
    this.saveT += dt;
    if (this.saveT > 10) { this.saveT = 0; this.save(); }
    if (!this.cur && this.time >= this.retryAt && !this.pics.has(this.want)) this.requestScene(this.want);
    if (!this.boot()) return false;
    const b = this.brain!;

    const s = Math.abs(this.spin);
    b.dizzyMeter = Math.max(0, b.dizzyMeter + (s > 5 ? (s - 5) * 0.12 * dt : -0.5 * dt));
    if (b.dizzyMeter > 1) { b.dizzyMeter = 0; if (b.act?.name !== 'dizzy') { b.dizzy(); this.kick = true; } }

    let changed = false;
    this.fxAcc += dt;
    let fxSteps = 0;
    while (this.fxAcc >= FX_DT && fxSteps < 4) { this.fxAcc -= FX_DT; fxSteps++; if (this.stepFx()) changed = true; }
    if (this.fxAcc > FX_DT) this.fxAcc = 0;

    this.stepAcc += dt;
    this.sinceStep += dt;
    let n = 0;
    if (this.kick && this.stepAcc < 1 / FPS && this.sinceStep >= 0.5 / FPS) this.stepAcc = 1 / FPS;
    this.kick = false;
    while (this.stepAcc >= 1 / FPS && n < 3) { this.stepAcc -= 1 / FPS; this.stepBrain(); n++; }
    if (this.stepAcc > 1 / FPS) this.stepAcc = 0;
    if (n > 0) { changed = true; this.sinceStep = 0; }

    if (this.photoWait && (b.photoHeld || this.time - this.photoWait.t > 2.5 || !(b.act && b.act.name === 'photo'))) this.takePhoto();

    if (!changed && !this.stripDirty) return false;
    const drew = this.draw();
    if (drew && this.firstShown) { this.firstShown(); this.firstShown = null; }
    return drew;
  }

  private stepBrain() {
    const b = this.brain!;
    if (!Number.isFinite(b.frame) || !Number.isFinite(b.x) || !Number.isFinite(b.z)) b.recover();
    b.step();
    if (b.species === this.look.species || b.egg) this.shown = { ...this.look };
  }

  private stepFx(): boolean {
    let ch = false;
    const target = this.care.lights ? 0 : 1;
    if (this.night !== target) {
      const step = FX_DT / TUNE.nightSeconds;
      this.night = target > this.night ? Math.min(target, this.night + step) : Math.max(target, this.night - step);
      ch = true;
    }
    if (this.power < 1) { this.power = Math.min(1, this.power + FX_DT / TUNE.powerSeconds); ch = true; }
    if (this.wipe < 0 && this.cur && this.cur.data.id !== this.want) {
      const s = this.readyScene(this.want);
      if (s) { this.next = s; this.wipe = 0; this.switched = false; }
      else if (!this.pics.has(this.want) && this.time >= this.retryAt) this.requestScene(this.want);
    }
    if (this.wipe >= 0 && this.next) {
      this.wipe = Math.min(1, this.wipe + FX_DT / TUNE.wipeSeconds);
      if (!this.switched && this.wipe * 1.18 >= this.creatureFront()) this.switchCamera();
      if (this.wipe >= 1) {
        if (!this.switched) this.switchCamera();
        this.cur = this.next;
        this.next = null;
        this.wipe = -1;
      }
      ch = true;
    }
    if (this.flash > 0) { this.flash--; ch = true; }
    this.blinkT += FX_DT;
    if (this.blinkT >= 0.4) {
      this.blinkT = 0;
      this.blink = !this.blink;
      this.stripDirty = true;
    }
    if (this.levelTick >= 0) {
      this.levelTick += 0.5;
      if (this.levelTick > 9) { this.levelTick = -1; this.shownLevel = this.level; }
      this.stripDirty = true;
    }
    const bl = 1 + (TUNE.nightBacklight - 1) * this.night;
    if (bl !== this.backlight) this.backlight = bl;
    return ch;
  }

  private creatureFront(): number {
    const b = this.brain, w = this.world;
    if (!b || !w) return 0.5;
    const pr = w.project(_v.set(b.x, 0.3, b.z));
    return (pr.x / W) * 0.78 + (pr.y / H) * 0.22 + 0.06;
  }

  private switchCamera() {
    this.switched = true;
    const b = this.brain, w = this.world, nx = this.next;
    if (!b || !w || !nx) return;
    const pr = w.project(_v.set(b.x, 0, b.z));
    w.cam = nx.cam;
    const g = w.ground(pr.x / W, pr.y / H);
    if (g) { b.x = g.x; b.z = g.z; }
    b.setWorld(w);
  }

  private keyLight(cam: Cam, out: Vector3): Vector3 {
    const sun = _s.copy(cam.sun.day).lerp(cam.sun.night, this.night).normalize();
    const b = this.brain!;
    const toCam = _k.set(cam.pos.x - b.x, cam.pos.y - 0.3, cam.pos.z - b.z).normalize();
    out.copy(sun).multiplyScalar(1 - TUNE.frontLight).addScaledVector(toCam, TUNE.frontLight);
    out.y += 0.35;
    return out.normalize();
  }

  private palette(sd: SceneData) {
    const key = `${lookKey(this.shown)}|${sd.id}|${this.night.toFixed(4)}`;
    if (key === this.palKey) return;
    this.palKey = key;
    const light = sceneLight(sd.key.day, sd.key.night, sd.ambientTint.day, sd.ambientTint.night, this.night);
    buildPalette(this.shown, light, true, this.pal);
  }

  private shadowMul(sd: SceneData): [number, number, number] {
    const m = mixLin(lin(hex(sd.shadow.day.multiply)), lin(hex(sd.shadow.night.multiply)), this.night);
    return m as [number, number, number];
  }

  private draw(): boolean {
    const b = this.brain!, w = this.world!;
    const sd = this.next && this.switched ? this.next.data : this.cur!.data;
    this.palette(sd);
    const sun = _s.copy(w.cam.sun.day).lerp(w.cam.sun.night, this.night).normalize().clone();
    const key = this.keyLight(w.cam, new Vector3());
    const lookV: [number, number, number] = [PATTERNS.indexOf(this.shown.pattern), EYES.indexOf(this.shown.eyes), b.egg ? 0 : this.care.dirt()];
    if (!this.view.setLive(w.cam, b.pose, b.props, this.shown.species, lookV, key, sun, this.pal)) {
      b.recover();
      return false;
    }
    this.project2D();
    const fx = this.fx;
    fx.nightA = this.night;
    fx.nightB = this.night;
    fx.wipe = this.wipe;
    fx.power = this.power;
    fx.flash = this.flash > 0;
    fx.shadowMul = this.shadowMul(sd);
    const a = this.cur!.pics;
    this.view.setFx(fx, [a.day, a.night], this.next ? [this.next.pics.day, this.next.pics.night] : null);
    if (this.stripDirty) {
      this.stripDirty = false;
      if (this.renderStrip()) { this.view.strip.needsUpdate = true; this.view.touchStrip(); }
    }
    return this.view.draw(this.renderer);
  }

  renderStrip(): boolean {
    return this.strip.render({
      needs: this.needs(), level: this.level, fraction: this.fraction,
      shownLevel: this.shownLevel, tick: this.levelTick < 0 ? -1 : Math.floor(this.levelTick), blink: this.blink,
    });
  }

  needs(): Needs {
    const c = this.care;
    return { food: c.food, joy: c.joy, energy: c.energy, clean: c.clean };
  }

  private project2D() {
    const b = this.brain!, w = this.world!, P = b.props, p = b.pose, fx = this.fx;
    const put = (arr: number[], i: number, x: number, y: number, z: number, q: number) => { arr[i] = x; arr[i + 1] = y; arr[i + 2] = z; arr[i + 3] = q; };
    P.hearts.forEach((h, i) => {
      if (!h.on) { put(fx.hearts, i * 4, 0, 0, 0, 0); return; }
      const pr = w.project(_v.set(h.x, h.y, h.z));
      put(fx.hearts, i * 4, pr.x, pr.y, h.size * pr.cells, 1);
    });
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const local = (lx: number, ly: number, lz: number) => _v.set(b.x + c * lx * p.scale + s * lz * p.scale, p.hop + ly * p.sq * p.scale, b.z - s * lx * p.scale + c * lz * p.scale);
    if (P.bubble > 0) {
      const side = s >= 0 ? 1 : -1;
      const pm = w.project(local(0.06 * side, 0.3, 0.3));
      const r = P.bubble * pm.cells;
      put(fx.bubble, 0, pm.x + side * (r * 0.95 + 1), pm.y - r * 0.15, r, P.bubblePop);
    } else put(fx.bubble, 0, 0, 0, 0, 0);
    if (P.dizzy > 0) {
      const pd = w.project(_v.set(b.x, p.hop + 0.68 * p.sq * p.scale, b.z));
      put(fx.dizzy, 0, pd.x, pd.y, 0.24 * pd.cells, P.dizzy);
    } else put(fx.dizzy, 0, 0, 0, 0, 0);
    const bu = P.burst;
    if (bu.age >= 0) {
      const pb = w.project(_v.set(bu.x, bu.y, bu.z));
      put(fx.burst, 0, pb.x, pb.y, pb.cells / 75, bu.age);
    } else put(fx.burst, 0, 0, 0, 0, -1);
    const pf = P.puff;
    if (pf.age >= 0) {
      const pp = w.project(_v.set(pf.x, pf.y, pf.z));
      put(fx.puff, 0, pp.x, pp.y, 0.5 * pf.size * pp.cells, pf.age);
    } else put(fx.puff, 0, 0, 0, 0, -1);
    if (!b.egg && this.care.stinky()) {
      const ps = w.project(local(0.02, 0.74, 0));
      put(fx.stink, 0, ps.x, ps.y, ps.cells / 75, this.time * 1.0);
    } else put(fx.stink, 0, 0, 0, 0, -1);
    P.sparks.forEach((k, i) => {
      if (!k.on) { fx.sparks.fill(0, i * 4, i * 4 + 4); return; }
      const pr = w.project(_v.set(k.x, k.y, k.z));
      const life = Math.sin((Math.PI * Math.min(k.age + 0.5, k.life)) / (k.life + 1));
      fx.sparks.set([pr.x, pr.y, k.size * pr.cells * life, 1], i * 4);
    });
    P.drops.forEach((d, i) => {
      if (!d.on) { fx.drops.fill(0, i * 4, i * 4 + 4); return; }
      const pr = w.project(_v.set(d.x, d.y, d.z));
      fx.drops.set([pr.x, pr.y, Math.max(1.2, 0.022 * pr.cells), 1], i * 4);
    });
    P.pops.forEach((q, i) => {
      if (q.age < 0) { fx.pops.set([0, 0, 0, -1], i * 4); return; }
      const pr = w.project(_v.set(q.x, q.y, q.z));
      fx.pops.set([pr.x, pr.y, q.r * pr.cells, q.age], i * 4);
    });
    let n = 0;
    const camPos = w.cam.pos;
    for (const cf of P.confetti) {
      if (!cf.on || n >= fx.confetti.length / 4) continue;
      const pr = w.project(_v.set(cf.x, cf.y, cf.z));
      const landed = cf.landed >= 0;
      const turn = landed ? 1 : 0.25 + 0.75 * Math.abs(Math.cos(cf.flip));
      const hw = Math.max(0.5, 0.5 * cf.w * pr.cells * turn);
      const hh = Math.max(0.5, 0.5 * cf.h * pr.cells * (landed ? 0.45 : 1));
      fx.confetti.set([pr.x, pr.y, hw, hh], n * 4);
      const d = Math.hypot(cf.x - camPos.x, cf.y - camPos.y, cf.z - camPos.z) / 32;
      fx.confetti2.set([landed ? 0 : cf.rot, cf.colour, d, 0], n * 4);
      n++;
    }
    fx.confettiN = n;
  }

  private takePhoto() {
    const wait = this.photoWait;
    if (!wait) return;
    this.photoWait = null;
    try {
      this.draw();
      const px = this.view.drawCapture(this.renderer);
      this.flash = 2;
      this.emit('photo');
      toPng(px, 3).then(wait.resolve, wait.reject);
    } catch (e) {
      wait.reject(e);
    }
  }

  photo(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      if (this.photoWait) { reject(new Error('photo busy')); return; }
      if (!this.brain) { reject(new Error('screen not ready')); return; }
      this.photoWait = { resolve, reject, t: this.time };
      if (!this.brain.posePhoto()) this.takePhoto();
      else this.kick = true;
    });
  }

  setLook(next: Look) {
    const l = cleanLook(next);
    const prev = this.look;
    this.look = l;
    const b = this.brain;
    if (!b || b.egg) { this.shown = { ...l }; if (b) b.species = l.species; return; }
    if (l.species !== b.species || b.nextSpecies) {
      b.changeSpecies(l.species);
      if (!b.nextSpecies && b.species === l.species) this.shown = { ...l };
    } else {
      this.shown = { ...l };
      if (lookKey(prev) !== lookKey(l)) b.bounce();
    }
    this.kick = true;
  }

  setProgress(p: Progress) {
    const level = clamp(Math.round(fin(p.level, 1)), 1, MAX_LEVEL);
    const fraction = clamp(fin(p.fraction), 0, 1);
    if (level > this.level && this.cur) { this.shownLevel = this.level; this.levelTick = 0; }
    else if (this.levelTick < 0) this.shownLevel = level;
    this.level = level;
    this.fraction = fraction;
    this.stripDirty = true;
  }

  key(id: ActionKey, down: boolean) {
    const b = this.brain;
    if (!down || !b) return;
    if (id === 'sleep') {
      const egg = !!b.egg;
      b.lights();
      this.stripDirty = true;
      if (!egg) this.emit(this.care.lights ? 'wake' : 'sleep');
    } else b.press(id);
    this.kick = true;
  }

  touch(phase: TouchPhase, u: number, v: number) {
    if (!Number.isFinite(u) || !Number.isFinite(v) || !this.brain) return;
    this.brain.touch(phase, clamp(u, 0, 1), clamp(1 - v, 0, 1));
    if (phase !== 'move') this.kick = true;
  }

  motion(roll: number, pitch: number, sp: number) {
    const b = this.brain;
    this.spin = clamp(fin(sp), -100, 100);
    if (!b) return;
    b.tiltRoll = clamp(-fin(roll) * 0.45, -0.3, 0.3);
    b.tiltPitch = clamp(fin(pitch) * 0.25, -0.18, 0.18);
  }

  celebrate() {
    if (this.brain) { this.brain.celebrate(); this.kick = true; }
  }

  dispose() {
    this.save();
    removeEventListener('pagehide', this.save);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored);
    this.photoWait?.reject(new Error('disposed'));
    this.photoWait = null;
    this.thumbs.dispose();
    this.view.dispose();
    for (const p of this.loadedPics.values()) { p.day.dispose(); p.night.dispose(); }
  }

  private makeApi(): PetScreen {
    const self = this;
    return {
      texture: this.view.target.texture,
      cells: { x: W, y: H },
      get backlight() { return self.backlight; },
      get needs() { return self.needs(); },
      firstFrame: this.firstFrame,
      get onEvent() { return self.onEvent; },
      set onEvent(f) { self.onEvent = f; },
      update: (dt) => this.update(dt),
      key: (id, down) => this.key(id, down),
      touch: (phase, u, v) => this.touch(phase, u, v),
      motion: (r, p, s) => this.motion(r, p, s),
      setLook: (l) => this.setLook(l),
      setScene: (s) => this.requestScene(s),
      setProgress: (p) => this.setProgress(p),
      celebrate: () => this.celebrate(),
      photo: () => this.photo(),
      thumb: (l, px) => this.thumbs.get(cleanLook(l), px),
      dispose: () => this.dispose(),
    };
  }
}

export function toPng(px: Uint8Array, scale: number, w = W, h = H): Promise<Blob> {
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  const img = new ImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  src.getContext('2d')!.putImageData(img, 0, 0);
  const out = document.createElement('canvas');
  out.width = w * scale; out.height = h * scale;
  const g = out.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, w * scale, h * scale);
  return new Promise((res, rej) => out.toBlob((bl) => (bl ? res(bl) : rej(new Error('photo failed'))), 'image/png'));
}

export type { RGB };
