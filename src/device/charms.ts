import {
  Group, HalfFloatType, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderTarget,
  type Material, type Object3D, type Quaternion, type Texture, type WebGLRenderer,
} from 'three';
import { CHARM_SLOTS, type CharmId, type CharmSet } from '../contract';
import { FILTER_KINDS, GLASS_KINDS, makeCharmMaterials, type CharmMaterials } from './charms/materials';
import { loadCharmModels, type CharmModel } from './charms/model';
import { Body, CharmSim } from './charms/physics';
import { Refractor } from './charms/refract';
import { CharmThumbs } from './charms/thumb';
import { buildCharm, hangFrame, jumpRingGeometry, SLOT_LINKS, SPLIT, type CharmView, type HangFrame } from './charms/view';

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

export const CHARM_RING = { radius: SPLIT.R, wire: SPLIT.wire };

export interface CharmCaster {
  readonly center: Vector3;
  readonly radius: number;
}

interface View {
  body: Body;
  view: CharmView;
  occR: number;
}

const STAGGER = 0.09;

export class Charms {
  readonly object: Object3D = new Group();
  private readonly mats: CharmMaterials;
  private models = new Map<CharmId, CharmModel>();
  private frames = new Map<CharmId, HangFrame>();
  private readonly sim = new CharmSim(CHARM_SLOTS);
  private readonly views = new Map<Body, View>();
  private ids: (CharmId | null)[] = Array.from({ length: CHARM_SLOTS }, () => null);
  private pending: CharmSet | null = null;
  private pendingInstant = false;
  private changed = false;
  private thumbs: CharmThumbs | null = null;
  private loaded = false;
  private readonly keep: Material[] = [];
  private readonly casterPool = Array.from({ length: CHARM_SLOTS }, () => ({ center: new Vector3(), radius: 0 }));
  private readonly casterList: { center: Vector3; radius: number }[] = [];
  private readonly live: View[] = [];

  constructor(private readonly renderer: WebGLRenderer, environment: Texture) {
    this.object.name = 'charms';
    this.mats = makeCharmMaterials(environment);
    this.sim.onGone = (b) => this.drop(b);
  }

  async load(url: string): Promise<void> {
    this.models = await loadCharmModels(url);
    for (const [id, m] of this.models) {
      this.frames.set(id, hangFrame(m));
      if (m.meta.planes) this.mats.setPlanes(m.meta.planes);
    }
    this.loaded = true;
    await this.precompile();
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      this.set(p, { instant: this.pendingInstant });
    }
  }

  set(charms: CharmSet, options: CharmSetOptions = {}): void {
    const instant = !!options.instant;
    if (!this.loaded) { this.pending = charms.slice(); this.pendingInstant = instant; return; }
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
      const view = buildCharm(model, this.mats, frame, SLOT_LINKS[i] ?? 0, () => new Refractor());
      view.group.visible = false;
      this.object.add(view.group);
      let r3 = 0;
      for (const c of frame.colliders) r3 += c.w * c.w * c.w;
      this.views.set(body, { body, view, occR: Math.cbrt(r3) * 0.85 });
      this.sim.add(body, this.sim.started && !instant ? added * STAGGER : 0, instant);
      added++;
    }
    if (instant && this.sim.settleNow()) this.changed = true;
  }

  step(dt: number, host: CharmHost): boolean {
    if (!this.loaded || this.views.size === 0) {
      this.casterList.length = 0;
      const changed = this.changed;
      this.changed = false;
      return changed;
    }
    const moving = this.sim.step(dt, host) || this.changed;
    this.changed = false;
    const live = this.live;
    live.length = 0;
    for (const v of this.views.values()) {
      const b = v.body;
      const g = v.view.group;
      g.visible = this.sim.started && (b.state === 'drop' || b.delay <= 0);
      if (!g.visible) continue;
      this.sim.renderFrame(b);
      g.matrix.makeBasis(b.rX, b.ru, b.rF).setPosition(b.rC);
      g.matrixWorldNeedsUpdate = true;
      live.push(v);
    }
    for (const v of live) {
      let k = 0;
      v.view.setFade(Math.max(0, Math.min(1, v.body.fade)));
      for (const o of live) {
        if (o === v || k >= 3) continue;
        const c = o.body.rC;
        v.view.setOcc(k++, c.x, c.y, c.z, o.occR * Math.max(0, Math.min(1, o.body.fade)));
      }
      for (; k < 3; k++) v.view.setOcc(k, 0, 0, 0, 0);
    }
    this.casterList.length = 0;
    for (const v of live) {
      const b = v.body;
      if (b.state !== 'hang' || this.casterList.length >= this.casterPool.length) continue;
      const c = this.casterPool[this.casterList.length];
      const s = b.frame.shadowCentre;
      c.center.copy(b.rC).addScaledVector(b.rX, s.x).addScaledVector(b.ru, s.y).addScaledVector(b.rF, s.z);
      c.radius = b.frame.shadowRadius;
      this.casterList.push(c);
    }
    return moving;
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

  private drop(b: Body) {
    const v = this.views.get(b);
    if (!v) return;
    this.object.remove(v.view.group);
    v.view.dispose();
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
