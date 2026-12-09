import {
  Box3, Group, HalfFloatType, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderTarget,
  type Material, type Object3D, type Quaternion, type Texture, type WebGLRenderer,
} from 'three';
import { CHARM_SLOTS, type CharmId, type CharmSet } from '../contract';
import { FILTER_KINDS, GLASS_KINDS, makeCharmMaterials, type CharmMaterials } from './charms/materials';
import { loadCharmModels, type CharmMeta, type CharmModel } from './charms/model';
import { Body, CharmSim } from './charms/physics';
import { Refractor } from './charms/refract';
import { CharmThumbs } from './charms/thumb';
import { buildCharm, charmHardware, hangFrame, jumpRingGeometry, SLOT_LINKS, SPLIT, type CharmView, type HangFrame } from './charms/view';

export interface CharmHost {
  ringPosition: Vector3;
  ringVelocity: Vector3;
  gravity: Vector3;
  facing?: Quaternion;
  pushOut(p: Vector3, radius: number): void;
}

export interface CharmSetOptions {
  instant?: boolean;
}

export interface CharmShapes {
  charms: Record<string, CharmMeta>;
  hulls: Record<string, number[]>;
}

export const CHARM_RING = { radius: SPLIT.R, wire: SPLIT.wire };

export interface CharmCaster {
  readonly center: Vector3;
  readonly radius: number;
}

interface View {
  body: Body;
  view: CharmView | null;
  occR: number;
  appear: number;
  points: Float32Array;
}

const STAGGER = 0.09;
const APPEAR = 0.35;
const HULL_DIRS = 128;

function hullOf(parts: CharmModel['parts']): number[] {
  const g = Math.PI * (3 - Math.sqrt(5));
  const out: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < HULL_DIRS; i++) {
    const y = 1 - (2 * (i + 0.5)) / HULL_DIRS, r = Math.sqrt(1 - y * y), x = Math.cos(g * i) * r, z = Math.sin(g * i) * r;
    let best = -Infinity, bp = -1, bv = -1;
    parts.forEach((p, k) => {
      const a = p.geometry.getAttribute('position');
      for (let v = 0; v < a.count; v++) {
        const d = a.getX(v) * x + a.getY(v) * y + a.getZ(v) * z;
        if (d > best) { best = d; bp = k; bv = v; }
      }
    });
    const key = bp + ':' + bv;
    if (bp < 0 || seen.has(key)) continue;
    seen.add(key);
    const a = parts[bp].geometry.getAttribute('position');
    out.push(a.getX(bv), a.getY(bv), a.getZ(bv));
  }
  return out;
}

export class Charms {
  readonly object: Object3D = new Group();
  private readonly mats: CharmMaterials;
  private models = new Map<CharmId, CharmModel>();
  private frames = new Map<CharmId, HangFrame>();
  private hulls = new Map<CharmId, number[]>();
  private readonly shapes = new Map<string, Float32Array>();
  private readonly sim = new CharmSim(CHARM_SLOTS);
  private readonly views = new Map<Body, View>();
  private ids: (CharmId | null)[] = Array.from({ length: CHARM_SLOTS }, () => null);
  private pending: CharmSet | null = null;
  private pendingInstant = false;
  private changed = false;
  private thumbs: CharmThumbs | null = null;
  private shaped = false;
  private loaded = false;
  private meshes: Promise<void> | null = null;
  private readonly keep: Material[] = [];
  private readonly casterPool = Array.from({ length: CHARM_SLOTS }, () => ({ center: new Vector3(), radius: 0 }));
  private readonly casterList: { center: Vector3; radius: number }[] = [];
  private readonly live: View[] = [];
  private readonly m = new Matrix4();
  private readonly p = new Vector3();

  constructor(private readonly renderer: WebGLRenderer, environment: Texture) {
    this.object.name = 'charms';
    this.mats = makeCharmMaterials(environment);
    this.sim.onGone = (b) => this.drop(b);
  }

  get ready() { return this.loaded; }

  get waiting() { return this.pending !== null; }

  get settled() {
    return !this.pending && !this.sim.pending && this.sim.drops.length === 0 && (this.views.size === 0 || (this.sim.started && this.sim.asleep));
  }

  prepare(shapes: CharmShapes): void {
    if (this.shaped) return;
    for (const [id, meta] of Object.entries(shapes.charms)) {
      const model: CharmModel = { id: id as CharmId, meta, parts: [] };
      const frame = hangFrame(model);
      this.models.set(model.id, model);
      this.frames.set(model.id, frame);
      this.hulls.set(model.id, shapes.hulls[id] ?? []);
    }
    this.shaped = true;
    this.flush();
  }

  load(url: string): Promise<void> {
    this.meshes ??= this.fetch(url).catch((e: unknown) => {
      this.meshes = null;
      throw e;
    });
    return this.meshes;
  }

  set(charms: CharmSet, options: CharmSetOptions = {}): void {
    const instant = !!options.instant;
    if (!this.shaped || (!instant && !this.loaded)) { this.pending = charms.slice(); this.pendingInstant = instant; return; }
    this.pending = null;
    let added = 0;
    for (let i = 0; i < CHARM_SLOTS; i++) {
      const want = (charms[i] ?? null) as CharmId | null;
      const model = want ? this.models.get(want) : undefined;
      const next = model ? want : null;
      if (next === this.ids[i]) continue;
      if (this.ids[i]) {
        if (instant) this.sim.remove(i);
        else this.sim.release(i);
      }
      this.ids[i] = next;
      if (!model || !next) continue;
      const frame = this.frames.get(next)!;
      const body = new Body(model, frame, i);
      let r3 = 0;
      for (const c of frame.colliders) r3 += c.w * c.w * c.w;
      const v: View = { body, view: null, occR: Math.cbrt(r3) * 0.85, appear: 1, points: this.shapeOf(next, i) };
      if (this.loaded) this.attach(v, this.sim.started ? 1 : 0);
      this.views.set(body, v);
      this.sim.add(body, this.sim.started && !instant ? added * STAGGER : 0, instant);
      added++;
    }
    if (instant && this.sim.settleNow()) this.changed = true;
  }

  step(dt: number, host: CharmHost): boolean {
    if (this.views.size === 0) {
      this.casterList.length = 0;
      const changed = this.changed;
      this.changed = false;
      return changed;
    }
    let moving = this.sim.step(dt, host) || this.changed;
    this.changed = false;
    const live = this.live;
    live.length = 0;
    for (const v of this.views.values()) {
      if (!v.view) continue;
      const b = v.body;
      const g = v.view.group;
      g.visible = this.sim.started && (b.state === 'drop' || b.delay <= 0);
      if (!g.visible) continue;
      if (v.appear < 1) { v.appear = Math.min(1, v.appear + dt / APPEAR); moving = true; }
      this.sim.renderFrame(b);
      g.matrix.makeBasis(b.rX, b.ru, b.rF).setPosition(b.rC);
      g.matrixWorldNeedsUpdate = true;
      live.push(v);
    }
    const shown = (v: View) => Math.max(0, Math.min(1, v.body.fade)) * v.appear * v.appear * (3 - 2 * v.appear);
    for (const v of live) {
      let k = 0;
      v.view!.setFade(shown(v));
      for (const o of live) {
        if (o === v || k >= 3) continue;
        const c = o.body.rC;
        v.view!.setOcc(k++, c.x, c.y, c.z, o.occR * shown(o));
      }
      for (; k < 3; k++) v.view!.setOcc(k, 0, 0, 0, 0);
    }
    this.casterList.length = 0;
    for (const v of live) {
      const b = v.body;
      if (b.state !== 'hang' || this.casterList.length >= this.casterPool.length) continue;
      const c = this.casterPool[this.casterList.length];
      const s = b.frame.shadowCentre;
      c.center.copy(b.rC).addScaledVector(b.rX, s.x).addScaledVector(b.ru, s.y).addScaledVector(b.rF, s.z);
      c.radius = b.frame.shadowRadius * v.appear;
      this.casterList.push(c);
    }
    return moving;
  }

  bounds(inverse: Matrix4): Box3 | null {
    const box = new Box3();
    if (!this.sim.started) return null;
    for (const v of this.views.values()) {
      const b = v.body;
      if (b.state !== 'hang' || b.delay > 0) continue;
      this.sim.renderFrame(b);
      const m = this.m.makeBasis(b.rX, b.ru, b.rF).setPosition(b.rC).premultiply(inverse);
      const P = v.points;
      for (let i = 0; i < P.length; i += 3) box.expandByPoint(this.p.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m));
    }
    return box.isEmpty() ? null : box;
  }

  casters(): readonly CharmCaster[] {
    return this.casterList;
  }

  async thumb(id: CharmId, px: number): Promise<Blob> {
    if (!this.loaded) throw new Error('charms not loaded');
    const model = this.models.get(id);
    if (!model) throw new Error('unknown charm ' + id);
    this.thumbs ??= new CharmThumbs(this.renderer, this.mats);
    return this.thumbs.render(model, this.frames.get(id)!, px);
  }

  private async fetch(url: string) {
    const models = await loadCharmModels(url);
    if (!this.shaped) {
      const charms: Record<string, CharmMeta> = {}, hulls: Record<string, number[]> = {};
      for (const [id, m] of models) { charms[id] = m.meta; hulls[id] = hullOf(m.parts); }
      this.prepare({ charms, hulls });
    }
    for (const [id, m] of models) {
      const own = this.models.get(id);
      if (own) own.parts = m.parts;
    }
    for (const m of this.models.values()) if (m.meta.planes) this.mats.setPlanes(m.meta.planes);
    await this.precompile();
    this.loaded = true;
    for (const v of this.views.values()) if (!v.view && v.body.state === 'hang') this.attach(v, 0);
    this.changed = true;
    this.flush();
  }

  private flush() {
    if (!this.pending || !this.shaped || (!this.pendingInstant && !this.loaded)) return;
    const p = this.pending;
    this.pending = null;
    this.set(p, { instant: this.pendingInstant });
  }

  private attach(v: View, appear: number) {
    const b = v.body;
    const view = buildCharm(b.model, this.mats, b.frame, SLOT_LINKS[b.slot] ?? 0, () => new Refractor());
    view.group.visible = false;
    this.object.add(view.group);
    v.view = view;
    v.appear = appear;
  }

  private shapeOf(id: CharmId, slot: number): Float32Array {
    const key = id + ':' + slot;
    let out = this.shapes.get(key);
    if (out) return out;
    const frame = this.frames.get(id)!;
    const hull = this.hulls.get(id) ?? [];
    const pieces = charmHardware(frame, SLOT_LINKS[slot] ?? 0);
    let n = hull.length / 3;
    for (const piece of pieces) n += piece.geometry.getAttribute('position').count;
    out = new Float32Array(n * 3);
    let o = 0;
    const p = this.p;
    for (let i = 0; i < hull.length; i += 3) {
      p.set(hull[i], hull[i + 1], hull[i + 2]).applyMatrix4(frame.toHang);
      out[o++] = p.x; out[o++] = p.y; out[o++] = p.z;
    }
    for (const piece of pieces) {
      const a = piece.geometry.getAttribute('position');
      for (let i = 0; i < a.count; i++) {
        p.fromBufferAttribute(a, i).applyMatrix4(piece.matrix);
        out[o++] = p.x; out[o++] = p.y; out[o++] = p.z;
      }
    }
    this.shapes.set(key, out);
    return out;
  }

  private drop(b: Body) {
    const v = this.views.get(b);
    if (!v) return;
    if (v.view) {
      this.object.remove(v.view.group);
      v.view.dispose();
    }
    this.views.delete(b);
  }

  private async precompile() {
    const scene = new Scene();
    const cam = new PerspectiveCamera(20, 1, 1, 100);
    cam.position.set(0, 0, 20);
    for (const m of this.models.values()) {
      for (const p of m.parts) {
        const mesh = new Mesh(p.geometry, this.mats.get(p.kind));
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
    }
    const ring = new Mesh(jumpRingGeometry(), this.mats.get('steel'));
    ring.frustumCulled = false;
    scene.add(ring);
    const probe = new Refractor();
    for (const kind of GLASS_KINDS) {
      const rm = this.mats.refract(kind, probe.bg, probe.rect);
      this.keep.push(rm);
      const rmesh = new Mesh(ring.geometry, rm);
      rmesh.frustumCulled = false;
      scene.add(rmesh);
    }
    for (const kind of FILTER_KINDS) {
      const fm = this.mats.filter(kind);
      this.keep.push(fm);
      const mesh = new Mesh(ring.geometry, fm);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
    let job: Promise<unknown> = Promise.resolve();
    try {
      r.setRenderTarget(rt);
      job = r.compileAsync(scene, cam);
    } finally {
      r.setRenderTarget(prev);
    }
    try { await job; } finally { rt.dispose(); probe.dispose(); }
  }
}
