import {
  Box3, Color, Group, Matrix4, Mesh, NeutralToneMapping, PerspectiveCamera, Scene,
  SRGBColorSpace, Vector3, Vector4, WebGLRenderer, Euler, Material, Vector2, type Texture,
} from 'three';
import {
  ACTION_KEYS, MENU_KEYS, KEYS,
  type ActionKey, type CharmId, type CharmSet, type Insets, type KeyId, type MenuKey, type PetScreen, type Rect,
  type Toy, type ToyFocus, type TouchPhase,
} from '../contract';
import { loadModel } from './assets';
import { makeProxy, pushOutOf, type Dims, type Field, type KeyDims } from './shape';
import { buildStudio, KEY } from './studio';
import { Backdrop } from './backdrop';
import { Lcd } from './lcd';
import { Post } from './post';
import { makeMaterials, shared } from './materials';
import { Chain, CHAIN, GRAVITY } from './chain';
import { Rig } from './rig';
import { Sound } from './sound';
import { KeyPrint } from './print';
import { Charms, type CharmHost, type CharmSetOptions, type CharmShapes } from './charms';

const DIST = 70;
const EASE = 6;
const DOF_K = 0.0075;
const RING_SPACE = 0.75;
const FOCUS_PUSH = 1.12;
const CHARM_PAD = 0.08;

interface Key {
  id: KeyId;
  dims: KeyDims;
  mesh: Mesh;
  depth: number;
  vel: number;
  down: boolean;
  holders: Set<string>;
}

interface PointerState {
  mode: 'key' | 'screen' | 'drag';
  key?: KeyId;
  x: number; y: number; t: number;
  vx: number; vy: number;
}

interface Box { x0: number; y0: number; x1: number; y1: number; z: number }

const KEYBOARD: Record<string, KeyId> = {
  KeyQ: 'feed', KeyW: 'treat', KeyE: 'play', KeyR: 'bubbles', KeyT: 'monster', KeyY: 'scene',
  KeyA: 'wash', KeyS: 'sleep', KeyD: 'dance', KeyF: 'trick', KeyG: 'charms', KeyH: 'photo',
};

const isAction = (id: KeyId): id is ActionKey => (ACTION_KEYS as readonly string[]).includes(id);
const isMenu = (id: KeyId): id is MenuKey => (MENU_KEYS as readonly string[]).includes(id);

export class Device implements Toy {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(10, 1, 30, 220);
  readonly rig = new Rig();
  readonly pivot = new Group();
  onMenuKey: ((id: MenuKey) => void) | null = null;
  onPress: ((id: KeyId) => void) | null = null;
  onHover: ((id: KeyId | null) => void) | null = null;
  readonly charmHost: CharmHost;
  inspect: { zoom: number; at: [number, number] | null } = { zoom: 1, at: null };
  private charms: Charms | null = null;
  private charmsReady: Promise<boolean> | null = null;
  private shapesReady: Promise<void> | null = null;
  private charmUrls = { glb: '', shapes: '' };
  private charmSet: CharmSet = [];
  private placed = false;
  private hovered: KeyId | null = null;
  private charmBox: Box | null = null;
  private charmKey: string | null = null;
  private charmWait = 0;
  private post: Post | null = null;
  private backdrop!: Backdrop;
  private lcd!: Lcd;
  private chain!: Chain;
  private dims!: Dims;
  private proxy!: Field;
  private print!: KeyPrint;
  private readonly sound = new Sound();
  private keys: Key[] = [];
  private pet: PetScreen | null = null;
  private readonly pointers = new Map<number, PointerState>();
  private readonly canvas: HTMLCanvasElement;
  private readonly probe: HTMLDivElement;
  private pageInsets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private focus: ToyFocus = 'toy';

  private cssW = 1; private cssH = 1; private dpr = 1;
  private frame = { s: 1, ox: 0, oy: 0, z: 0 };
  private frameTarget = { s: 1, ox: 0, oy: 0, z: 0 };
  private framed = false;
  private dirty = true;
  private shadowDirty = true;
  private last = 0;
  private running = false;
  private quality = { level: 0, slow: 0, ema: 1 / 60, since: 0 };
  private drawn = 0;
  private resizePending = true;
  private readonly inv = new Matrix4();
  private readonly tmp = new Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.setClearColor(new Color('#f3cdb8'));
    const rm = matchMedia('(prefers-reduced-motion: reduce)');
    this.rig.sway = !rm.matches;
    rm.addEventListener('change', () => { this.rig.sway = !rm.matches; });
    if (Post.supported(this.renderer)) {
      try { this.post = new Post(this.renderer, 4); } catch { this.post = null; }
    }
    this.camera.position.set(0, 0, DIST);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(this.pivot);
    this.probe = document.createElement('div');
    this.probe.setAttribute('aria-hidden', 'true');
    this.probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(this.probe);
    const self = this;
    this.charmHost = {
      ringPosition: new Vector3(),
      ringVelocity: new Vector3(),
      gravity: new Vector3(0, GRAVITY, 0),
      facing: this.pivot.quaternion,
      pushOut(p: Vector3, radius: number) { self.pushOut(p, radius); },
    };
  }

  async load(url: string) {
    const env = (this.scene.environment = buildStudio(this.renderer, 512));
    const charms = (this.charms = new Charms(this.renderer, env));
    charms.object.renderOrder = 1;
    this.scene.add(charms.object);
    this.charmUrls = { glb: new URL('charms.glb', url).href, shapes: new URL('charms.json', url).href };
    const wear = this.charmSet.some(Boolean);
    const shapes = wear ? this.loadShapes() : null;
    const model = await loadModel(url);
    const dims = (this.dims = model.dims);
    this.proxy = makeProxy(dims);
    this.print = new KeyPrint(this.renderer);
    const mats = makeMaterials(dims, this.print);
    {
      const L = shared.uLensRect.value as Vector4, B = shared.uLensBox.value as Vector4;
      L.set(dims.WX, dims.WY, dims.WW / 2 - 0.004, dims.WH / 2 - 0.004);
      shared.uLensR.value = dims.WN;
      const P = new Vector3(dims.WX, dims.WY, dims.LENS_E), cam = new Vector3(0, 0, DIST);
      const R = P.clone().sub(cam).normalize().reflect(new Vector3(0, 0, 1));
      const planeZ = DIST + 12;
      const H = P.clone().addScaledVector(R, (planeZ - P.z) / R.z);
      B.set(H.x, H.y, planeZ, B.w);
      const W = shared.uLensWin.value as Vector4;
      const P0 = new Vector3(dims.WX - dims.WW / 2 + 0.05, dims.WY + dims.WH / 2 - 0.05, dims.LENS_E);
      const R0 = P0.clone().sub(cam).normalize().reflect(new Vector3(0, 0, 1));
      W.set(P0.x + (R0.x * W.z) / R0.z, P0.y + (R0.y * W.z) / R0.z, W.z, W.w);
      const K = shared.uKeyPos.value as Vector4;
      K.set(KEY.dir.x * 46, KEY.dir.y * 46, KEY.dir.z * 46, K.w);
    }
    this.lcd = new Lcd(dims, this.renderer);
    const matFor = (name: string): Material => {
      if (name.startsWith('key_')) return mats.keyMats[name.slice(4) as KeyId];
      const m: Record<string, Material> = {
        shell_front: mats.shellFront, shell_back: mats.shellBack, battery_door: mats.shellBack, faceplate: mats.faceplate,
        trim: mats.trim, mask: mats.mask, lcd: this.lcd.material, lens: mats.lens,
      };
      return m[name] ?? mats.zinc;
    };
    for (const [name, geo] of model.parts) {
      const mesh = new Mesh(geo, matFor(name));
      mesh.name = name;
      if (name === 'lens') mesh.renderOrder = 10;
      this.pivot.add(mesh);
      const k = dims.KEYS.find((x) => 'key_' + x.id === name);
      if (k) this.keys.push({ id: k.id, dims: k, mesh, depth: 0, vel: 0, down: false, holders: new Set() });
    }
    this.keys.sort((a, b) => KEYS.indexOf(a.id) - KEYS.indexOf(b.id));
    this.backdrop = new Backdrop();
    this.scene.add(this.backdrop.mesh);
    this.chain = new Chain(mats.chain, dims.HOLE, dims.HOLE_R, this.proxy, CHAIN.count);
    this.chain.gravity.set(0, GRAVITY * Math.cos(CHAIN.lean), GRAVITY * Math.sin(CHAIN.lean));
    this.scene.add(this.chain.group);
    this.rig.update(0);
    this.applyPose();
    this.chain.reset(this.pivot.matrixWorld, 4);
    this.chain.sync();
    if (shapes) await shapes;
    this.placeCharms();
    this.bindInput();
    this.resize();
    this.renderer.compile(this.scene, this.camera);
    if (this.charmSet.some(Boolean)) void this.loadCharms();
  }

  loadCharms(): Promise<boolean> {
    const charms = this.charms;
    if (!charms) return Promise.resolve(false);
    this.charmsReady ??= (async () => {
      void this.loadShapes();
      try {
        await charms.load(this.charmUrls.glb);
        this.dirty = true;
        return true;
      } catch {
        this.charmsReady = null;
        return false;
      }
    })();
    return this.charmsReady;
  }

  private loadShapes(): Promise<void> {
    this.shapesReady ??= fetch(this.charmUrls.shapes)
      .then((r) => (r.ok ? (r.json() as Promise<CharmShapes>) : null))
      .then((s) => { if (s) this.charms?.prepare(s); }, () => { this.shapesReady = null; });
    return this.shapesReady;
  }

  private placeCharms() {
    const charms = this.charms!;
    charms.set(this.charmSet, { instant: true });
    this.charmHost.ringPosition.copy(this.chain.ringPosition);
    this.charmHost.ringVelocity.set(0, 0, 0);
    charms.step(0, this.charmHost);
    this.measureCharms();
    this.charmKey = charms.settled ? this.wornKey() : null;
    this.placed = true;
    this.dirty = true;
  }

  private wornKey() {
    return this.charmSet.map((c) => c ?? '').join(',');
  }

  get environment(): Texture | null { return this.scene.environment; }

  setPet(pet: PetScreen) {
    this.pet = pet;
    this.lcd.setSource(pet.texture, pet.cells);
    this.dirty = true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.renderer.setAnimationLoop((t) => this.tick(t));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.renderer.setAnimationLoop(null);
        this.sound.suspend();
      } else {
        this.last = performance.now();
        this.dirty = true;
        this.renderer.setAnimationLoop((t) => this.tick(t));
        this.sound.resume();
      }
    });
  }

  press(id: KeyId) {
    if (!this.keys.length) return;
    this.sound.start();
    this.setKey(id, 'code', true);
    window.setTimeout(() => this.setKey(id, 'code', false), 120);
  }

  setCharms(charms: CharmSet, options?: CharmSetOptions) {
    this.charmSet = [...charms];
    if (this.placed && this.charms) {
      if (this.charmSet.some(Boolean)) void this.loadCharms();
      this.charms.set(this.charmSet, options);
    }
    this.dirty = true;
  }

  setInsets(px: Insets) {
    const f = (v: number) => (Number.isFinite(v) ? Math.max(0, v) : 0);
    this.pageInsets = { top: f(px.top), right: f(px.right), bottom: f(px.bottom), left: f(px.left) };
    this.resizePending = true;
  }

  setFocus(focus: ToyFocus) {
    if (focus === this.focus) return;
    this.focus = focus;
    this.resizePending = true;
  }

  bounds(): Rect {
    if (!this.dims) return { left: 0, top: 0, right: 0, bottom: 0 };
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const f = this.target(w, h);
    const { body } = this.boxes();
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.left + w / 2 + f.ox, cy = rect.top + h / 2 + f.oy;
    return { left: cx + body.x0 * f.s, top: cy - body.y1 * f.s, right: cx + body.x1 * f.s, bottom: cy - body.y0 * f.s };
  }

  async charmThumb(id: CharmId, px: number): Promise<Blob> {
    if (await this.loadCharms()) return this.charms!.thumb(id, px);
    const n = Math.max(1, Math.round(px));
    const c = document.createElement('canvas');
    c.width = n; c.height = n;
    return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('thumb'))), 'image/png'));
  }

  metrics() {
    const s = this.frame.s;
    const keyCss = this.dims.KEY * s;
    return {
      pxPerCm: s,
      keyCss,
      keys: this.dims.KEYS.map((k) => {
        const r = this.canvas.getBoundingClientRect();
        const z = k.zs + this.dims.KEY_PROUD, f = (s * DIST) / (DIST - z);
        const cx = r.left + this.canvas.clientWidth / 2 + this.frame.ox, cy = r.top + this.canvas.clientHeight / 2 + this.frame.oy;
        return { id: k.id, x: +(cx + k.x * f).toFixed(2), y: +(cy - k.y * f).toFixed(2), size: +(2 * k.hw * f).toFixed(2) };
      }),
      bounds: this.bounds(),
      quality: this.quality.level,
      ring: this.chain.ringRest.toArray().map((v) => +v.toFixed(3)),
      ringNow: this.chain.ringPosition.toArray().map((v) => +v.toFixed(3)),
      frame: { ...this.frame },
      charms: (this.charms?.object.children ?? []).filter((g) => g.visible).map((g) => this.screenRect(new Box3().setFromObject(g, true))),
      lens: this.screenRect(new Box3(
        new Vector3(this.dims.WX - this.dims.WW / 2, this.dims.WY - this.dims.WH / 2, this.dims.LENS_E),
        new Vector3(this.dims.WX + this.dims.WW / 2, this.dims.WY + this.dims.WH / 2, this.dims.LENS_E)).applyMatrix4(this.pivot.matrixWorld)),
      keyTop: this.screenRect(new Box3(
        new Vector3(-6, this.dims.DECK_TOP, 1), new Vector3(6, this.dims.DECK_TOP, 1)).applyMatrix4(this.pivot.matrixWorld)).top,
      viewport: [this.cssW, this.cssH],
    };
  }

  private screenRect(b: Box3): Rect {
    const r = this.canvas.getBoundingClientRect();
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0; i < 8; i++) {
      const v = this.tmp.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(this.camera);
      const x = r.left + ((v.x + 1) / 2) * this.cssW, y = r.top + ((1 - v.y) / 2) * this.cssH;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const f = (n: number) => +n.toFixed(1);
    return { left: f(left), top: f(top), right: f(right), bottom: f(bottom) };
  }

  pushOut(p: Vector3, radius: number) {
    this.inv.copy(this.pivot.matrixWorld).invert();
    const l = this.tmp.copy(p).applyMatrix4(this.inv);
    if (pushOutOf(this.proxy, l, radius)) p.copy(l.applyMatrix4(this.pivot.matrixWorld));
  }

  private tick(now: number) {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.resizePending) this.resize();

    let moving = this.rig.update(dt);
    this.applyPose();
    const pet = this.pet;
    if (pet) {
      pet.motion(this.rig.out.roll, this.rig.out.pitch, this.rig.spin);
      if (pet.update(dt)) this.lcd.changed();
      this.lcd.setBacklight(pet.backlight);
    }
    if (this.lcd.step(dt)) this.dirty = true;
    if (this.stepKeys(dt)) moving = true;
    this.chain.step(this.pivot.matrixWorld, dt);
    const chainMoving = this.chain.motion > 0.0005;
    if (chainMoving || moving) this.chain.sync();
    const host = this.charmHost;
    host.ringPosition.copy(this.chain.ringPosition);
    host.ringVelocity.copy(this.chain.ringVelocity);
    let charmsMoving = false;
    const charms = this.charms;
    if (charms && this.placed) {
      charmsMoving = charms.step(dt, host);
      this.backdrop.setCasters(charms.casters());
      const key = this.wornKey();
      if (key !== this.charmKey) {
        if (!this.charmWait || charms.waiting) this.charmWait = now;
        if ((charms.settled || now - this.charmWait > 4000) && !charms.waiting && this.chain.asleep && this.atHome()) {
          this.measureCharms();
          this.charmKey = key;
          this.charmWait = 0;
        }
      }
    }
    if (this.stepFrame(dt)) this.dirty = true;
    if (moving || chainMoving) this.shadowDirty = true;
    if (moving || chainMoving || charmsMoving) this.dirty = true;

    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
    this.watchQuality(dt);
  }

  private draw() {
    if (this.shadowDirty) {
      const c = this.charms?.object;
      if (c) c.visible = false;
      this.backdrop.updateShadow(this.renderer, this.scene);
      if (c) c.visible = true;
      this.shadowDirty = false;
    }
    if (this.post) this.post.render(this.scene, this.camera, this.drawn);
    else this.renderer.render(this.scene, this.camera);
    this.drawn++;
    if (this.drawn === 2) this.canvas.classList.add('ready');
  }

  private applyPose() {
    const o = this.rig.out;
    this.pivot.rotation.copy(new Euler(o.pitch, o.yaw, o.roll, 'XYZ'));
    this.pivot.updateMatrixWorld(true);
  }

  private stepKeys(dt: number) {
    let moving = false;
    const travel = this.dims.TRAVEL;
    const steps = Math.max(1, Math.ceil(dt / (1 / 480)));
    const h = dt / steps;
    for (const k of this.keys) {
      const target = k.down ? travel : 0;
      const w = k.down ? 70 : 52, z = k.down ? 1.0 : 0.42;
      for (let i = 0; i < steps; i++) {
        k.vel += (w * w * (target - k.depth) - 2 * z * w * k.vel) * h;
        k.depth += k.vel * h;
      }
      k.mesh.position.z = -k.depth;
      const sink = (k.mesh.material as Material).userData.sink;
      if (sink) sink.value.set(k.depth, k.dims.zs);
      if (Math.abs(k.vel) > 1e-4 || Math.abs(target - k.depth) > 1e-5) moving = true;
    }
    return moving;
  }

  private atHome() {
    const o = this.rig.out;
    return Math.abs(o.yaw % (2 * Math.PI)) < 0.06 && Math.abs(o.pitch) < 0.06 && !this.rig.dragging;
  }

  private measureCharms() {
    const all = this.charms?.bounds(new Matrix4().copy(this.pivot.matrixWorld).invert()) ?? null;
    let cur: Box | null = null;
    if (all) {
      cur = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z: 0 };
      for (let i = 0; i < 8; i++) {
        const z = i & 4 ? all.max.z : all.min.z, f = DIST / (DIST - z);
        const x = (i & 1 ? all.max.x : all.min.x) * f, y = (i & 2 ? all.max.y : all.min.y) * f;
        cur.x0 = Math.min(cur.x0, x); cur.x1 = Math.max(cur.x1, x);
        cur.y0 = Math.min(cur.y0, y); cur.y1 = Math.max(cur.y1, y);
      }
    }
    const next = cur && { x0: cur.x0 - CHARM_PAD, x1: cur.x1 + CHARM_PAD, y0: cur.y0 - CHARM_PAD, y1: cur.y1 + CHARM_PAD, z: 0 };
    const prev = this.charmBox;
    if (next === prev || (next && prev && next.x0 === prev.x0 && next.x1 === prev.x1 && next.y0 === prev.y0 && next.y1 === prev.y1)) return;
    this.charmBox = next;
    this.resizePending = true;
  }

  private boxes(): { body: Box; hang: Box } {
    const d = this.dims;
    const ring = this.chain.ringRest;
    const body: Box = { x0: d.EAR_BOX.x0, x1: d.EAR_BOX.x1, y0: d.EAR_BOX.y0, y1: d.EAR_BOX.y1, z: 0.6 };
    const hang: Box = { x0: ring.x - RING_SPACE, x1: ring.x + RING_SPACE, y0: ring.y - RING_SPACE, y1: ring.y + RING_SPACE, z: 0 };
    const c = this.charmBox;
    if (c && this.charmSet.some(Boolean)) {
      hang.x0 = Math.min(hang.x0, c.x0); hang.x1 = Math.max(hang.x1, c.x1);
      hang.y0 = Math.min(hang.y0, c.y0); hang.y1 = Math.max(hang.y1, c.y1);
    }
    return { body, hang };
  }

  private safeInsets() {
    const cs = getComputedStyle(this.probe);
    const v = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
    return { t: v('padding-top'), r: v('padding-right'), b: v('padding-bottom'), l: v('padding-left') };
  }

  private target(w: number, h: number) {
    const safe = this.safeInsets(), pg = this.pageInsets;
    const l = Math.max(safe.l, pg.left), r = Math.max(safe.r, pg.right), t = Math.max(safe.t, pg.top), b = Math.max(safe.b, pg.bottom);
    const fw = Math.max(60, w - l - r), fh = Math.max(60, h - t - b);
    const pad = Math.min(28, Math.max(8, Math.min(fw, fh) * 0.03));
    const edge = pg.right > safe.r ? pad : 6;
    const side = fw < 480 ? 8 : pad;
    const { body, hang } = this.boxes();
    const x0 = Math.min(body.x0, hang.x0), x1 = Math.max(body.x1, hang.x1);
    const y0 = Math.min(body.y0, hang.y0), y1 = Math.max(body.y1, hang.y1);
    const padV = pad + Math.max(0, fh - 520) * 0.07;
    const fit = Math.min((fw - 2 * side) / (body.x1 - body.x0), (fw - side - edge) / (x1 - x0), (fh - 2 * padV) / (y1 - y0));
    if (this.inspect.zoom > 1 || this.inspect.at) {
      const k = Math.max(1, this.inspect.zoom);
      const bw = (body.x1 - body.x0) / k, bh = (body.y1 - body.y0) / k;
      const [px, py] = this.inspect.at ?? [(body.x0 + body.x1) / 2, (body.y0 + body.y1) / 2];
      const p = Math.max(10, Math.min(fw, fh) * 0.045);
      const s = Math.min((fw - 2 * p) / bw, (fh - 2 * p) / bh);
      return { s, ox: l + fw / 2 - px * s - w / 2, oy: t + fh / 2 + py * s - h / 2, z: 1 };
    }
    let s = fit;
    if (this.focus === 'charms') {
      const p = Math.max(6, pad * 0.5);
      const room = Math.min((fw - p - edge) / (x1 - body.x0), (fh - 2 * p) / (y1 - y0));
      s = Math.max(fit, Math.min(fit * FOCUS_PUSH, room));
    }
    let cx = l + fw / 2 - ((x0 + x1) / 2) * s;
    cx = Math.min(cx, w - r - edge - x1 * s, w - r - side - body.x1 * s);
    cx = Math.max(cx, l + side - body.x0 * s);
    let cy = t + fh / 2 + ((y0 + y1) / 2) * s;
    cy = Math.max(Math.min(cy, h - b - 4 + body.y0 * s), t + 4 + body.y1 * s);
    return { s, ox: cx - w / 2, oy: cy - h / 2, z: this.focus === 'charms' ? 0.3 : body.z };
  }

  private resize() {
    this.resizePending = false;
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.qualityScale();
    this.cssW = w; this.cssH = h; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
    this.camera.aspect = w / h;
    Object.assign(this.frameTarget, this.target(w, h));
    this.dirty = true;
  }

  private stepFrame(dt: number) {
    const f = this.frame, t = this.frameTarget;
    const k = this.framed ? 1 - Math.exp(-dt * EASE) : 1;
    this.framed = true;
    let changed = false;
    const ls = Math.log(f.s), lt = Math.log(t.s);
    if (Math.abs(lt - ls) > 1e-5) { f.s = Math.exp(ls + (lt - ls) * k); changed = true; } else f.s = t.s;
    for (const key of ['ox', 'oy', 'z'] as const) {
      const d = t[key] - f[key];
      if (Math.abs(d) > 1e-3) { f[key] += d * k; changed = true; } else f[key] = t[key];
    }
    if (changed || this.dirty) {
      const cam = this.camera;
      cam.fov = (2 * Math.atan(this.cssH / f.s / 2 / DIST) * 180) / Math.PI;
      cam.position.set(0, 0, DIST);
      cam.lookAt(0, 0, 0);
      cam.setViewOffset(this.cssW, this.cssH, -f.ox, -f.oy, this.cssW, this.cssH);
      cam.updateProjectionMatrix();
      if (this.post) {
        const { body } = this.boxes();
        const fitToy = Math.min(this.cssW / (body.x1 - body.x0), this.cssH / (body.y1 - body.y0));
        const close = Math.min(1, Math.max(0, (f.s / fitToy - 1.15) / 1.4));
        this.post.dof = this.quality.level <= 1 ? DOF_K * f.s * this.dpr * close : 0;
        this.post.focus = DIST - f.z;
      }
    }
    return changed;
  }

  private qualityScale() { return [1, 0.85, 0.72, 0.6, 0.5][Math.min(this.quality.level, 4)]; }

  private watchQuality(dt: number) {
    const q = this.quality;
    q.since += dt;
    if (dt <= 0 || dt > 0.2 || q.since < 2.5) return;
    q.ema += (dt - q.ema) * 0.05;
    if (q.ema > 1 / 48) q.slow += dt; else q.slow = Math.max(0, q.slow - dt * 0.5);
    if (q.slow > 1.5) {
      q.slow = 0; q.since = 0; q.ema = 1 / 60;
      q.level++;
      if (q.level === 3 && this.post) this.post.bloom = false;
      if (q.level === 5 && this.post) this.post.setSamples(2);
      if (q.level <= 4) this.resizePending = true;
    }
  }

  private bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e, 'up'));
    c.addEventListener('pointercancel', (e) => this.onUp(e, 'cancel'));
    c.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.rig.leanX = 0; this.rig.leanY = 0;
      this.hover(null);
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    const unlock = () => this.sound.start();
    window.addEventListener('touchend', unlock, { passive: true });
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.releaseAll());
    const schedule = () => { this.resizePending = true; this.dirty = true; };
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    new ResizeObserver(schedule).observe(c);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const id = KEYBOARD[e.code];
    if (!id) return;
    if (!down) { this.setKey(id, 'kb', false); return; }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const t = e.target;
    if (t !== document.body && t !== this.canvas && t !== document.documentElement && t !== null && t !== window) return;
    e.preventDefault();
    if (e.repeat) return;
    this.sound.start();
    this.setKey(id, 'kb', true);
  }

  private onDown(e: PointerEvent) {
    e.preventDefault();
    this.sound.start();
    this.canvas.setPointerCapture(e.pointerId);
    const now = performance.now();
    const st: PointerState = { mode: 'drag', x: e.clientX, y: e.clientY, t: now, vx: 0, vy: 0 };
    const key = this.hitKey(e.clientX, e.clientY);
    if (key) {
      st.mode = 'key'; st.key = key;
      this.setKey(key, 'p' + e.pointerId, true);
    } else {
      const uv = this.hitScreen(e.clientX, e.clientY, false);
      if (uv) {
        st.mode = 'screen';
        this.pet?.touch('down', uv.x, uv.y);
        this.rig.idle = 0;
      } else {
        st.mode = 'drag';
        this.rig.grab();
        this.hover(null);
      }
    }
    this.pointers.set(e.pointerId, st);
  }

  private hover(id: KeyId | null) {
    if (id === this.hovered) return;
    this.hovered = id;
    this.onHover?.(id);
  }

  private onMove(e: PointerEvent) {
    const st = this.pointers.get(e.pointerId);
    if (!st) {
      if (e.pointerType === 'mouse') {
        const rect = this.canvas.getBoundingClientRect();
        this.rig.leanX = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / this.cssW - 0.5) * 2));
        this.rig.leanY = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / this.cssH - 0.5) * 2));
        this.hover(this.hitKey(e.clientX, e.clientY, 0));
      }
      return;
    }
    const now = performance.now();
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    const dtm = Math.max(1, now - st.t) / 1000;
    st.x = e.clientX; st.y = e.clientY; st.t = now;
    if (st.mode === 'drag') {
      const k = 2.7 / Math.max(320, Math.min(this.cssW, this.cssH));
      this.rig.drag(dx * k, dy * k);
      const a = Math.min(1, dtm / 0.05);
      st.vx += ((dx * k) / dtm - st.vx) * a;
      st.vy += ((dy * k) / dtm - st.vy) * a;
    } else if (st.mode === 'screen') {
      const uv = this.hitScreen(e.clientX, e.clientY, true);
      if (uv) this.pet?.touch('move', uv.x, uv.y);
    } else if (st.mode === 'key' && st.key) {
      if (this.hitKey(e.clientX, e.clientY, 0.6) !== st.key) {
        this.setKey(st.key, 'p' + e.pointerId, false);
        st.mode = 'drag';
        this.rig.grab();
        if (e.pointerType === 'mouse') this.hover(null);
      }
    }
  }

  private onUp(e: PointerEvent, phase: TouchPhase) {
    const st = this.pointers.get(e.pointerId);
    if (!st) return;
    this.pointers.delete(e.pointerId);
    if (st.mode === 'key' && st.key) this.setKey(st.key, 'p' + e.pointerId, false);
    else if (st.mode === 'screen') {
      const uv = this.hitScreen(e.clientX, e.clientY, true);
      this.pet?.touch(phase, uv?.x ?? 0.5, uv?.y ?? 0.5);
    } else if (st.mode === 'drag') {
      const fresh = performance.now() - st.t < 90;
      this.rig.release(fresh ? st.vx : 0, fresh ? st.vy : 0);
    }
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
  }

  private releaseAll() {
    for (const k of this.keys) { k.holders.clear(); if (k.down) this.setKey(k.id, '', false); }
    this.pointers.clear();
    this.rig.release(0, 0);
  }

  hold(id: KeyId, down: boolean) { this.setKey(id, 'hold', down); }

  private setKey(id: KeyId, holder: string, down: boolean) {
    const k = this.keys.find((x) => x.id === id);
    if (!k) return;
    if (down) k.holders.add(holder); else k.holders.delete(holder);
    const now = k.holders.size > 0;
    if (now === k.down) return;
    k.down = now;
    const pitch = [1.04, 0.95, 1.1][k.dims.c] * (1 + ((KEYS.indexOf(id) % 4) - 1.5) * 0.012);
    this.sound.tick(now, pitch);
    const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (now && ua?.isActive && 'vibrate' in navigator) navigator.vibrate(8);
    if (isAction(id)) this.pet?.key(id, now);
    if (now) {
      this.rig.kick(k.dims.x * 0.008, -0.015);
      this.onPress?.(id);
      if (isMenu(id)) this.onMenuKey?.(id);
    }
    this.dirty = true;
  }

  private ray(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(((x - rect.left) / this.cssW) * 2 - 1, -(((y - rect.top) / this.cssH) * 2 - 1));
    const inv = new Matrix4().copy(this.pivot.matrixWorld).invert();
    const o = this.camera.position.clone().applyMatrix4(inv);
    const p = new Vector3(ndc.x, ndc.y, 0.5).unproject(this.camera).applyMatrix4(inv);
    return { o, d: p.sub(o).normalize() };
  }

  private facing() {
    return new Vector3(0, 0, 1).applyQuaternion(this.pivot.quaternion).z;
  }

  private hitKey(x: number, y: number, slack = 0.09): KeyId | null {
    if (this.facing() < 0.3) return null;
    const { o, d } = this.ray(x, y);
    if (d.z >= -1e-4) return null;
    let best: KeyId | null = null, bestD = Infinity;
    for (const k of this.keys) {
      const b = k.dims;
      const t = (b.zs + this.dims.KEY_PROUD * 0.7 - o.z) / d.z;
      const hx = o.x + d.x * t - b.x, hy = o.y + d.y * t - b.y;
      const reach = b.hw + slack;
      if (Math.abs(hx) > reach || Math.abs(hy) > reach) continue;
      const dd = Math.max(Math.abs(hx), Math.abs(hy));
      if (dd < bestD) { best = k.id; bestD = dd; }
    }
    return best;
  }

  private hitScreen(x: number, y: number, clampAlways: boolean): Vector2 | null {
    if (this.facing() < 0.2) return clampAlways ? new Vector2(0.5, 0.5) : null;
    const { o, d } = this.ray(x, y);
    if (d.z >= -1e-4) return clampAlways ? new Vector2(0.5, 0.5) : null;
    const D = this.dims;
    const t = (D.LCD_Z - o.z) / d.z;
    const hx = o.x + d.x * t, hy = o.y + d.y * t;
    const u = (hx - (D.WX - D.AW / 2)) / D.AW;
    const v = (hy - (D.WY - D.AH / 2)) / D.AH;
    const m = 0.03;
    if (!clampAlways && (u < -m || u > 1 + m || v < -m || v > 1 + m)) return null;
    return new Vector2(Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
  }
}
