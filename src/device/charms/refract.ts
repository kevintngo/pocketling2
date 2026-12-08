import {
  HalfFloatType, LinearFilter, PerspectiveCamera, Sphere, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type IUniform, type Matrix4, type Mesh, type Object3D, type Scene, type Texture, type WebGLRenderer,
} from 'three';

const SIZE = 192;
const HAIR = 0.0008;
const SLOW = 0.012;
const REACH = 8;

function moved(m: Matrix4, last: Float64Array, at: number, reach: number) {
  const e = m.elements;
  let r = 0, t = 0;
  for (let i = 0; i < 12; i++) r = Math.max(r, Math.abs(e[i] - last[at + i]));
  for (let i = 12; i < 15; i++) t = Math.max(t, Math.abs(e[i] - last[at + i]));
  return r * reach + t;
}

function keep(m: Matrix4, last: Float64Array, at: number) {
  last.set(m.elements, at);
}

export class Refractor {
  private static busy = false;
  readonly bg: IUniform<Texture>;
  readonly rect: IUniform<Vector4> = { value: new Vector4(0, 0, 1, 1) };
  private readonly rt = new WebGLRenderTarget(SIZE, SIZE, {
    type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: true,
  });
  private readonly cam = new PerspectiveCamera();
  private readonly sphere = new Sphere();
  private readonly v = new Vector3();
  private readonly size = new Vector2();
  private calls = 0;
  private lastCall = -9;
  private fresh = false;
  private readonly last = new Float64Array(48);
  private readonly prev = new Float64Array(48);
  private others = new Float64Array(0);
  private othersPrev = new Float64Array(0);
  private lastW = 0;
  private lastH = 0;

  constructor() {
    this.bg = { value: this.rt.texture };
    this.cam.matrixAutoUpdate = false;
  }

  capture(renderer: WebGLRenderer, scene: Scene, camera: Camera, mesh: Mesh, hide: Object3D) {
    const cam = camera as PerspectiveCamera;
    if (Refractor.busy || scene.overrideMaterial || !cam.isPerspectiveCamera) return;
    const target = renderer.getRenderTarget();
    if (target) this.size.set(target.width, target.height);
    else renderer.getDrawingBufferSize(this.size);
    const W = this.size.x, H = this.size.y;
    this.calls++;
    if (!this.due(scene, cam, mesh, hide, W, H)) return;
    const geo = mesh.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const s = this.sphere.copy(geo.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    const v = this.v.copy(s.center).applyMatrix4(cam.matrixWorldInverse);
    const depth = -v.z;
    if (depth <= cam.near) return;
    const r = Math.max(4, (s.radius * 1.2 * cam.projectionMatrix.elements[5] * 0.5 * H) / depth);
    v.applyMatrix4(cam.projectionMatrix);
    const x0 = (v.x * 0.5 + 0.5) * W - r, y0 = (v.y * 0.5 + 0.5) * H - r, side = 2 * r;
    const c = this.cam;
    c.copy(cam, false);
    c.matrixAutoUpdate = false;
    c.matrix.copy(cam.matrixWorld);
    c.matrixWorld.copy(cam.matrixWorld);
    const o = cam.view?.enabled ? cam.view : null;
    const kx = o ? o.width / W : 1, ky = o ? o.height / H : 1;
    c.setViewOffset(o ? o.fullWidth : W, o ? o.fullHeight : H, (o ? o.offsetX : 0) + x0 * kx, (o ? o.offsetY : 0) + (H - y0 - side) * ky, side * kx, side * ky);
    Refractor.busy = true;
    const shown = hide.visible;
    hide.visible = false;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear(true, true, false);
    renderer.render(scene, c);
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = shadows;
    hide.visible = shown;
    Refractor.busy = false;
    this.rect.value.set(x0, y0, side, side);
    this.lastCall = this.calls;
    this.fresh = true;
  }

  private due(scene: Scene, cam: PerspectiveCamera, mesh: Mesh, hide: Object3D, W: number, H: number) {
    let top: Object3D = hide;
    while (top.parent && top.parent !== scene) top = top.parent;
    const kids = scene.children;
    const n = kids.length * 16;
    if (this.others.length !== n) { this.others = new Float64Array(n); this.othersPrev = new Float64Array(n); this.fresh = false; }
    const last = this.last, prev = this.prev;
    let since = 0, step = 0;
    if (!this.fresh || W !== this.lastW || H !== this.lastH || moved(cam.projectionMatrix, last, 32, 1) > 1e-6) since = step = Infinity;
    else {
      since = Math.max(moved(mesh.matrixWorld, last, 0, 1.5), moved(cam.matrixWorld, last, 16, REACH));
      step = Math.max(moved(mesh.matrixWorld, prev, 0, 1.5), moved(cam.matrixWorld, prev, 16, REACH));
      for (let i = 0; i < kids.length; i++) {
        if (kids[i] === top) continue;
        since = Math.max(since, moved(kids[i].matrixWorld, this.others, i * 16, REACH));
        step = Math.max(step, moved(kids[i].matrixWorld, this.othersPrev, i * 16, REACH));
      }
    }
    keep(mesh.matrixWorld, prev, 0);
    keep(cam.matrixWorld, prev, 16);
    for (let i = 0; i < kids.length; i++) keep(kids[i].matrixWorld, this.othersPrev, i * 16);
    const go = since >= HAIR && (step >= SLOW || this.calls - this.lastCall >= 2);
    if (!go) return false;
    keep(mesh.matrixWorld, last, 0);
    keep(cam.matrixWorld, last, 16);
    keep(cam.projectionMatrix, last, 32);
    for (let i = 0; i < kids.length; i++) keep(kids[i].matrixWorld, this.others, i * 16);
    this.lastW = W; this.lastH = H;
    return true;
  }

  dispose() {
    this.rt.dispose();
  }
}
