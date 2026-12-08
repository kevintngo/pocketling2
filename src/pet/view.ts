import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, GLSL3, Matrix3, Matrix4, Mesh,
  NearestFilter, NoColorSpace, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, SRGBColorSpace, Texture,
  UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import type { IUniform, WebGLRenderer } from 'three';
import { LCD_CELLS, SPECIES } from '../contract';
import type { SpeciesId } from '../contract';
import { COMPOSITE_FRAG, MARCH_FRAG, THUMB_FRAG, VERT } from './shaders';
import type { Cam } from './scenes';
import { project } from './scenes';
import type { Pose, Props } from './pose';
import { CONFETTI_MAX, DROP_MAX, FOAM_MAX, POP_MAX, SOAP_MAX, SPARK_MAX } from './pose';
import { creatureMatrix } from './skeleton';
import { PAL_SIZE } from './look';
import { TUNE } from './tune';

export const W = LCD_CELLS.x, H = LCD_CELLS.y;
export const STRIP_H = TUNE.stripCells;

export const BOUND: Record<SpeciesId, [number, number]> = {
  tumblenub: [0.38, 0.5], puddlop: [0.4, 0.5], sprig: [0.44, 0.56], fuzzle: [0.46, 0.6],
  cragling: [0.42, 0.54], shroomp: [0.38, 0.56], unibean: [0.44, 0.56], nimbo: [0.38, 0.5],
};

export function allFinite(o: unknown): boolean {
  if (typeof o === 'number') return Number.isFinite(o);
  if (Array.isArray(o)) return o.every(allFinite);
  if (o && typeof o === 'object') return Object.values(o).every(allFinite);
  return true;
}

function marchUniforms(): Record<string, IUniform> {
  const v4 = () => ({ value: new Vector4() });
  const v3 = () => ({ value: new Vector3() });
  return {
    uPal: { value: new Float32Array(PAL_SIZE * 3) },
    uCamPos: v3(), uCamR: v3(), uCamU: v3(), uCamF: v3(),
    uView: v4(), uPix: { value: 0 }, uLine: v4(), uLineT: { value: new Vector2() }, uKey: v4(), uSun: v3(),
    uShadowBox: v4(), uCreInv: { value: new Matrix4() }, uCreBound: v4(), uBody: v4(), uLook: v4(),
    uHornL: v3(), uHornR: v3(), uArmL: v3(), uArmR: v3(), uTailDir: v3(), uGear: v4(),
    uFootL: v4(), uFootR: v4(), uEye: v4(), uEye2: v4(), uMouth: v4(), uFace: v4(), uEgg: v4(),
    uBerry: v4(), uBerryB: v4(), uBall: v4(), uBallRot: { value: new Matrix3() },
    uCapInv: { value: new Matrix4() }, uCupInv: { value: new Matrix4() }, uShell: v4(), uShellBound: v4(),
    uArmS: v4(), uLolliInv: { value: new Matrix4() }, uBrushInv: { value: new Matrix4() },
    uLolli: v4(), uLolliB: v4(), uBrush: v4(), uBrushB: v4(), uFoamB: v4(),
    uFoam: { value: Array.from({ length: FOAM_MAX }, () => new Vector4()) },
    uSoap: { value: Array.from({ length: SOAP_MAX }, () => new Vector4()) },
    uNear: { value: Array.from({ length: 7 }, () => new Vector4()) },
  };
}

const _m4 = new Matrix4(), _m4b = new Matrix4(), _m4c = new Matrix4(), _v = new Vector3(), _v2 = new Vector3(), _v3 = new Vector3();

export interface Bounds { cx: number; cy: number; cz: number; r: number }

export function poseCreature(u: Record<string, IUniform>, p: Pose, props: Props, species: SpeciesId): Bounds {
  const sp = SPECIES.indexOf(species);
  creatureMatrix(p, _m4);
  (u.uCreInv.value as Matrix4).copy(_m4).invert();
  const egg = props.egg > 0;
  const [bcy, br] = egg ? [0.27, 0.34] : BOUND[species];
  const stretch = Math.max(p.sq, 1 / Math.sqrt(p.sq));
  const c = _v.set(0, bcy * p.sq, 0).applyMatrix4(_m4);
  const r = br * stretch * p.scale;
  const out = { cx: c.x, cy: c.y, cz: c.z, r };
  (u.uCreBound.value as Vector4).set(c.x, c.y, c.z, r);
  (u.uBody.value as Vector4).set(p.sq, p.scale, sp, 0);
  const horn = (v: Vector3, a: number) => v.set(Math.sin(a), Math.cos(a), 0.1).normalize();
  const arm = (v: Vector3, raise: number, swing: number) => v.set(Math.cos(raise - 0.6), Math.sin(raise - 0.6), 0.08 + swing).normalize();
  horn(u.uHornL.value as Vector3, p.hornL);
  horn(u.uHornR.value as Vector3, p.hornR);
  (u.uGear.value as Vector4).set((p.hornL + p.hornR) / 2 - 0.45, p.hornL, p.hornR, 0);
  arm(u.uArmL.value as Vector3, p.armL, p.swingL);
  arm(u.uArmR.value as Vector3, p.armR, p.swingR);
  (u.uTailDir.value as Vector3).set(Math.sin(p.tail) * 0.9, 0.95 + p.tailLift, -1).normalize();
  (u.uFootL.value as Vector4).set(p.footL[0], p.footL[1], Math.cos(p.footL[2]), Math.sin(p.footL[2]));
  (u.uFootR.value as Vector4).set(p.footR[0], p.footR[1], Math.cos(p.footR[2]), Math.sin(p.footR[2]));
  (u.uEye.value as Vector4).set(p.eyeOpen, p.eyeMode, p.gazeX, p.gazeY);
  (u.uEye2.value as Vector4).set(p.lid, p.eyeSize, p.spin, 0);
  (u.uMouth.value as Vector4).set(p.mouthOpen, p.mouthCurve, p.mouthWide, p.tongue);
  (u.uFace.value as Vector4).set(p.blush, p.wink, p.peek, 0);
  (u.uArmS.value as Vector4).set(p.stretchL, p.stretchR, p.sideL, p.sideR);
  (u.uEgg.value as Vector4).set(egg ? 1 : 0, Math.max(0, props.egg - 1), 0, 0);

  const sh = props.shell;
  (u.uShell.value as Vector4).set(sh.on ? 1 : 0, sh.s, 0, 0);
  const piece = (pc: Props['shell']['cap'], inv: Matrix4, cy: number) => {
    _m4c.makeTranslation(pc.x, pc.y, pc.z)
      .multiply(_m4b.makeRotationZ(pc.rz))
      .multiply(_m4b.makeRotationX(pc.rx))
      .multiply(_m4b.makeScale(sh.s, sh.s, sh.s))
      .multiply(_m4b.makeTranslation(-pc.px, -pc.py, 0));
    inv.copy(_m4c).invert();
    return new Vector3(0, cy, 0).applyMatrix4(_m4c);
  };
  const ca = piece(sh.cap, u.uCapInv.value as Matrix4, 0.42), cu = piece(sh.cup, u.uCupInv.value as Matrix4, 0.18);
  const sc = ca.clone().add(cu).multiplyScalar(0.5);
  (u.uShellBound.value as Vector4).set(sc.x, sc.y, sc.z, sh.on ? ca.distanceTo(cu) * 0.5 + 0.3 * sh.s : 0);
  const b = props.berry;
  (u.uBerry.value as Vector4).set(b.x, b.y, b.z, b.on ? b.scale : 0);
  (u.uBerryB.value as Vector4).set(b.bites, b.sq, b.biteYaw, 0);
  const ba = props.ball;
  (u.uBall.value as Vector4).set(ba.x, ba.y, ba.z, ba.on ? ba.r : 0);
  (u.uBallRot.value as Matrix3).fromArray(ba.rot);

  const L = props.lolli;
  if (L.on) {
    const ay = _v.set(L.ax, L.ay, L.az).normalize();
    const nz = _v2.set(L.nx, L.ny, L.nz);
    nz.addScaledVector(ay, -nz.dot(ay)).normalize();
    const ax = _v3.crossVectors(ay, nz);
    _m4c.makeBasis(ax, ay, nz).setPosition(L.x, L.y, L.z);
    (u.uLolliInv.value as Matrix4).copy(_m4c).invert();
    (u.uLolli.value as Vector4).set(1, L.size, L.spin, L.len);
    (u.uLolliB.value as Vector4).set(L.x - ay.x * 0.17, L.y - ay.y * 0.17, L.z - ay.z * 0.17, 0.28);
  } else (u.uLolli.value as Vector4).set(0, 0, 0, 0);
  const R = props.brush;
  if (R.on) {
    _m4c.makeTranslation(R.x, R.y, R.z)
      .multiply(_m4b.makeRotationY(R.yaw))
      .multiply(_m4b.makeRotationZ(R.roll))
      .multiply(_m4b.makeRotationX(R.pitch));
    (u.uBrushInv.value as Matrix4).copy(_m4c).invert();
    const bc = _v.set(0, 0.075, 0).applyMatrix4(_m4c);
    (u.uBrush.value as Vector4).set(1, 0, 0, 0);
    (u.uBrushB.value as Vector4).set(bc.x, bc.y, bc.z, 0.2);
  } else (u.uBrush.value as Vector4).set(0, 0, 0, 0);
  const fv = u.uFoam.value as Vector4[];
  let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity, fz0 = Infinity, fz1 = -Infinity, nf = 0;
  props.foam.forEach((f, i) => {
    if (f.r <= 0.004) { fv[i].set(0, 0, 0, 0); return; }
    fv[i].set(f.x, f.y, f.z, f.r);
    fx0 = Math.min(fx0, f.x - f.r); fx1 = Math.max(fx1, f.x + f.r);
    fy0 = Math.min(fy0, f.y - f.r); fy1 = Math.max(fy1, f.y + f.r);
    fz0 = Math.min(fz0, f.z - f.r); fz1 = Math.max(fz1, f.z + f.r);
    nf++;
  });
  if (nf) {
    const cx = (fx0 + fx1) / 2, cy = (fy0 + fy1) / 2, cz = (fz0 + fz1) / 2;
    (u.uFoamB.value as Vector4).set(cx, cy, cz, Math.hypot(fx1 - cx, fy1 - cy, fz1 - cz) + 0.02);
  } else (u.uFoamB.value as Vector4).set(0, 0, 0, 0);
  const sv = u.uSoap.value as Vector4[];
  props.soap.forEach((b, i) => sv[i].set(b.x, b.y, b.z, b.on ? b.r : 0));
  return out;
}

export interface FxState {
  nightA: number;
  nightB: number;
  wipe: number;
  power: number;
  flash: boolean;
  strip: boolean;
  shadowMul: [number, number, number];
  hearts: number[];
  bubble: number[];
  dizzy: number[];
  burst: number[];
  puff: number[];
  stink: number[];
  sparks: Float32Array;
  drops: Float32Array;
  pops: Float32Array;
  confetti: Float32Array;
  confetti2: Float32Array;
  confettiN: number;
}

export function emptyFx(): FxState {
  return {
    nightA: 0, nightB: 0, wipe: -1, power: 0, flash: false, strip: true, shadowMul: [1, 1, 1],
    hearts: new Array(12).fill(0), bubble: [0, 0, 0, 0], dizzy: [0, 0, 0, 0], burst: [0, 0, 0, -1], puff: [0, 0, 0, -1],
    stink: [0, 0, 0, -1], sparks: new Float32Array(SPARK_MAX * 4), drops: new Float32Array(DROP_MAX * 4),
    pops: new Float32Array(POP_MAX * 4).fill(-1), confetti: new Float32Array(CONFETTI_MAX * 4), confetti2: new Float32Array(CONFETTI_MAX * 4), confettiN: 0,
  };
}

interface Rect { x0: number; y0: number; x1: number; y1: number }

export class PetView {
  readonly target: WebGLRenderTarget;
  private readonly capture: WebGLRenderTarget;
  private readonly gbuf: WebGLRenderTarget;
  private readonly march: ShaderMaterial;
  private readonly thumbMarch: ShaderMaterial;
  private readonly comp: ShaderMaterial;
  private readonly down: ShaderMaterial;
  private readonly sMarch = new Scene();
  private readonly sThumb = new Scene();
  private readonly sComp = new Scene();
  private readonly sDown = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly geo: BufferGeometry;
  readonly u1: Record<string, IUniform>;
  readonly u2: Record<string, IUniform>;
  readonly ut: Record<string, IUniform>;
  readonly strip: DataTexture;
  private readonly blank: Texture;
  private rect: Rect | null = null;
  private marchKey = '';
  private compKey = '';
  drawn = false;

  private readonly sv = new Vector4();
  private readonly ss = new Vector4();
  private readonly sc = new Color();

  constructor() {
    const rt = (w: number, h: number, srgb: boolean) => new WebGLRenderTarget(w, h, {
      type: UnsignedByteType, format: RGBAFormat, colorSpace: srgb ? SRGBColorSpace : NoColorSpace,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
      wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false, stencilBuffer: false,
    });
    this.target = rt(W, H, true);
    this.target.texture.name = 'pocketling2-lcd';
    this.capture = rt(W, H, true);
    this.gbuf = new WebGLRenderTarget(W, H, {
      count: 2, type: UnsignedByteType, format: RGBAFormat, colorSpace: NoColorSpace,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
    });
    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

    const stripData = new Uint8Array(W * STRIP_H * 4);
    this.strip = new DataTexture(stripData, W, STRIP_H, RGBAFormat, UnsignedByteType);
    this.strip.minFilter = this.strip.magFilter = NearestFilter;
    this.strip.colorSpace = NoColorSpace;
    this.strip.needsUpdate = true;
    this.blank = new DataTexture(new Uint8Array([16, 18, 22, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    this.blank.colorSpace = SRGBColorSpace;
    this.blank.needsUpdate = true;

    this.u1 = marchUniforms();
    this.ut = marchUniforms();
    this.u2 = {
      uPal: { value: this.u1.uPal.value },
      tM0: { value: this.gbuf.textures[0] }, tM1: { value: this.gbuf.textures[1] },
      tA0: { value: this.blank }, tA1: { value: this.blank }, tB0: { value: this.blank }, tB1: { value: this.blank },
      tStrip: { value: this.strip },
      uScene: { value: new Vector4(0, -1, 0, 0) }, uNightB: { value: 0 }, uShMul: { value: new Vector3(1, 1, 1) },
      uDig: { value: new Vector4(TUNE.steps, TUNE.dither, 1, TUNE.wipeBlock) },
      uHearts: { value: [new Vector4(), new Vector4(), new Vector4()] },
      uBubble: { value: new Vector4() }, uDizzy: { value: new Vector4() }, uBurst: { value: new Vector4(0, 0, 0, -1) },
      uPuff: { value: new Vector4(0, 0, 0, -1) }, uStink: { value: new Vector4(0, 0, 0, -1) },
      uConf: { value: new Float32Array(CONFETTI_MAX * 4) }, uConf2: { value: new Float32Array(CONFETTI_MAX * 4) },
      uConfN: { value: 0 },
      uSpark: { value: new Float32Array(SPARK_MAX * 4) }, uDrop: { value: new Float32Array(DROP_MAX * 4) },
      uPop: { value: new Float32Array(POP_MAX * 4).fill(-1) },
    };
    const common = { vertexShader: VERT, glslVersion: GLSL3, depthTest: false, depthWrite: false, toneMapped: false };
    this.march = new ShaderMaterial({ ...common, fragmentShader: MARCH_FRAG, uniforms: this.u1 });
    this.thumbMarch = new ShaderMaterial({ ...common, fragmentShader: MARCH_FRAG, uniforms: this.ut });
    this.comp = new ShaderMaterial({ ...common, fragmentShader: COMPOSITE_FRAG, uniforms: this.u2 });
    this.down = new ShaderMaterial({ ...common, fragmentShader: THUMB_FRAG, uniforms: { tSrc: { value: null }, uK: { value: 4 } } });
    for (const [scene, mat] of [[this.sMarch, this.march], [this.sComp, this.comp], [this.sThumb, this.thumbMarch], [this.sDown, this.down]] as const) {
      const m = new Mesh(this.geo, mat);
      m.frustumCulled = false;
      scene.add(m);
    }
  }

  compile(renderer: WebGLRenderer): Promise<unknown> {
    return Promise.all([this.sMarch, this.sComp, this.sThumb, this.sDown].map((s) => renderer.compileAsync(s, this.cam)));
  }

  setCamera(u: Record<string, IUniform>, cam: Cam) {
    (u.uCamPos.value as Vector3).copy(cam.pos);
    (u.uCamR.value as Vector3).copy(cam.right);
    (u.uCamU.value as Vector3).copy(cam.up);
    (u.uCamF.value as Vector3).copy(cam.fwd);
    (u.uView.value as Vector4).set(cam.focal, H, W, 0);
    u.uPix.value = cam.pix;
    (u.uLine.value as Vector4).set(TUNE.lineNear, TUNE.lineFar, TUNE.lineInner, TUNE.penMin);
    (u.uLineT.value as Vector2).set(cam.depthNear, cam.depthFar);
  }

  setLive(cam: Cam, pose: Pose, props: Props, species: SpeciesId, look: [number, number, number], key: Vector3, sun: Vector3, pal: Float32Array): boolean {
    if (!allFinite(pose) || !allFinite(props)) return false;
    const u = this.u1;
    this.setCamera(u, cam);
    (u.uKey.value as Vector4).set(key.x, key.y, key.z, 0);
    (u.uSun.value as Vector3).copy(sun);
    (u.uLook.value as Vector4).set(look[0], look[1], look[2], 0);
    (u.uPal.value as Float32Array).set(pal);
    const b = poseCreature(u, pose, props, species);
    const near = u.uNear.value as Vector4[];
    const rect: Rect = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    const grow = (x0: number, y0: number, x1: number, y1: number) => {
      rect.x0 = Math.min(rect.x0, x0); rect.y0 = Math.min(rect.y0, y0);
      rect.x1 = Math.max(rect.x1, x1); rect.y1 = Math.max(rect.y1, y1);
    };
    const circle = (i: number, x: number, y: number, z: number, r: number, on: boolean) => {
      if (!on || r <= 0) { near[i].set(-1e4, -1e4, 0, 0); return; }
      const pr = project(cam, _v2.set(x, y, z));
      const rp = (r + 0.03) * pr.cells * 1.08 + 4;
      const gy = H - pr.y;
      near[i].set(pr.x, gy, rp, 0);
      grow(pr.x - rp, gy - rp, pr.x + rp, gy + rp);
    };
    circle(0, b.cx, b.cy, b.cz, b.r, true);
    const bv = u.uBerry.value as Vector4, bl = u.uBall.value as Vector4, shb = u.uShellBound.value as Vector4;
    circle(1, bv.x, bv.y + 0.08 * bv.w, bv.z, 0.17 * bv.w, bv.w > 0);
    circle(2, bl.x, bl.y, bl.z, bl.w + 0.04, bl.w > 0);
    circle(3, shb.x, shb.y, shb.z, shb.w, shb.w > 0);
    const lb = u.uLolliB.value as Vector4, rb = u.uBrushB.value as Vector4, fb = u.uFoamB.value as Vector4;
    const lOn = (u.uLolli.value as Vector4).x > 0.5, rOn = (u.uBrush.value as Vector4).x > 0.5;
    circle(4, lb.x, lb.y, lb.z, lb.w, lOn);
    circle(5, rb.x, rb.y, rb.z, rb.w, rOn);
    circle(6, fb.x, fb.y, fb.z, fb.w, fb.w > 0);
    for (const sp of u.uSoap.value as Vector4[]) {
      if (sp.w <= 0) continue;
      const pr = project(cam, _v2.set(sp.x, sp.y, sp.z));
      const rp = sp.w * pr.cells * 1.08 + 4, gy = H - pr.y;
      grow(pr.x - rp, gy - rp, pr.x + rp, gy + rp);
    }

    const sbox: Rect = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    const shadowOf = (x: number, y: number, z: number, r: number) => {
      for (const dx of [-r, r]) for (const dy of [-r, r]) for (const dz of [-r, r]) {
        const py = Math.max(0, y + dy);
        const t = py / Math.max(sun.y, 0.05);
        const pr = project(cam, _v2.set(x + dx - sun.x * t, 0, z + dz - sun.z * t));
        const gx = pr.x, gy = H - pr.y;
        sbox.x0 = Math.min(sbox.x0, gx); sbox.x1 = Math.max(sbox.x1, gx);
        sbox.y0 = Math.min(sbox.y0, gy); sbox.y1 = Math.max(sbox.y1, gy);
      }
    };
    shadowOf(b.cx, b.cy, b.cz, b.r);
    if (bv.w > 0) shadowOf(bv.x, bv.y + 0.07 * bv.w, bv.z, 0.09 * bv.w);
    if (bl.w > 0) shadowOf(bl.x, bl.y, bl.z, bl.w);
    if (shb.w > 0) shadowOf(shb.x, shb.y, shb.z, shb.w);
    if (lOn) shadowOf(lb.x, lb.y, lb.z, lb.w);
    if (rOn) shadowOf(rb.x, rb.y, rb.z, rb.w);
    if (fb.w > 0) shadowOf(fb.x, fb.y, fb.z, fb.w);
    for (const sp of u.uSoap.value as Vector4[]) if (sp.w > 0) shadowOf(sp.x, sp.y, sp.z, sp.w);
    (u.uShadowBox.value as Vector4).set(sbox.x0 - 2, sbox.y0 - 2, sbox.x1 + 2, sbox.y1 + 2);
    grow(sbox.x0 - 2, sbox.y0 - 2, sbox.x1 + 2, sbox.y1 + 2);
    const x0 = Math.max(0, Math.floor(rect.x0)), y0 = Math.max(0, Math.floor(rect.y0));
    const x1 = Math.min(W, Math.ceil(rect.x1)), y1 = Math.min(H, Math.ceil(rect.y1));
    this.rect = x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
    return true;
  }

  setFx(fx: FxState, a: [Texture, Texture], b: [Texture, Texture] | null) {
    const u = this.u2;
    u.tA0.value = a[0]; u.tA1.value = a[1];
    u.tB0.value = b ? b[0] : a[0]; u.tB1.value = b ? b[1] : a[1];
    (u.uScene.value as Vector4).set(fx.nightA, b ? fx.wipe : -1, fx.power, fx.flash ? 1 : 0);
    u.uNightB.value = fx.nightB;
    (u.uShMul.value as Vector3).set(fx.shadowMul[0], fx.shadowMul[1], fx.shadowMul[2]);
    (u.uDig.value as Vector4).set(TUNE.steps, TUNE.dither, fx.strip ? 1 : 0, TUNE.wipeBlock);
    const hv = u.uHearts.value as Vector4[];
    for (let i = 0; i < 3; i++) hv[i].fromArray(fx.hearts, i * 4);
    (u.uBubble.value as Vector4).fromArray(fx.bubble);
    (u.uDizzy.value as Vector4).fromArray(fx.dizzy);
    (u.uBurst.value as Vector4).fromArray(fx.burst);
    (u.uPuff.value as Vector4).fromArray(fx.puff);
    (u.uStink.value as Vector4).fromArray(fx.stink);
    (u.uConf.value as Float32Array).set(fx.confetti);
    (u.uConf2.value as Float32Array).set(fx.confetti2);
    u.uConfN.value = fx.confettiN;
    (u.uSpark.value as Float32Array).set(fx.sparks);
    (u.uDrop.value as Float32Array).set(fx.drops);
    (u.uPop.value as Float32Array).set(fx.pops);
  }

  private keyOf(u: Record<string, IUniform>, skip: Set<string>): string {
    let s = '';
    for (const k in u) {
      if (skip.has(k)) continue;
      const v = u[k].value;
      if (typeof v === 'number') s += v.toFixed(4) + ',';
      else if (v instanceof Float32Array) { for (let i = 0; i < v.length; i++) s += v[i].toFixed(3) + ','; }
      else if (v && 'elements' in v) s += (v.elements as number[]).map((e) => e.toFixed(4)).join(',') + ';';
      else if (v && 'w' in v) s += `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)},${v.w.toFixed(4)};`;
      else if (v && 'z' in v) s += `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)};`;
      else if (v && 'y' in v) s += `${v.x.toFixed(4)},${v.y.toFixed(4)};`;
      else if (Array.isArray(v)) s += v.map((e: Vector4) => `${e.x.toFixed(3)},${e.y.toFixed(3)},${e.z.toFixed(3)},${e.w.toFixed(3)}`).join(';');
      else if (v && typeof v === 'object' && 'uuid' in v) s += (v as { uuid: string }).uuid + ';';
    }
    return s;
  }

  private static readonly SKIP_COMP = new Set(['tM0', 'tM1', 'uPal']);
  private static readonly NONE = new Set<string>();

  invalidate() { this.marchKey = ''; this.compKey = ''; this.drawn = false; }
  touchStrip() { this.compKey = ''; }

  draw(renderer: WebGLRenderer): boolean {
    const mk = this.keyOf(this.u1, PetView.NONE) + (this.rect ? `${this.rect.x0},${this.rect.y0},${this.rect.x1},${this.rect.y1}` : 'none');
    const ck = this.keyOf(this.u2, PetView.SKIP_COMP);
    const doMarch = mk !== this.marchKey || !this.drawn;
    const doComp = doMarch || ck !== this.compKey;
    if (!doComp) return false;
    this.pass(renderer, () => {
      if (doMarch) {
        this.gbuf.scissorTest = false;
        renderer.setRenderTarget(this.gbuf);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
        if (this.rect) {
          const r = this.rect;
          this.gbuf.scissor.set(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
          this.gbuf.scissorTest = true;
          renderer.setRenderTarget(this.gbuf);
          renderer.render(this.sMarch, this.cam);
          this.gbuf.scissorTest = false;
        }
      }
      renderer.setRenderTarget(this.target);
      renderer.render(this.sComp, this.cam);
    });
    this.marchKey = mk;
    this.compKey = ck;
    this.drawn = true;
    return true;
  }

  drawCapture(renderer: WebGLRenderer): Uint8Array {
    const px = new Uint8Array(W * H * 4);
    const dig = this.u2.uDig.value as Vector4;
    const strip = dig.z;
    dig.z = 0;
    this.pass(renderer, () => {
      renderer.setRenderTarget(this.capture);
      renderer.render(this.sComp, this.cam);
      renderer.readRenderTargetPixels(this.capture, 0, 0, W, H, px);
    });
    dig.z = strip;
    return px;
  }

  readTarget(renderer: WebGLRenderer): Uint8Array {
    const px = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(this.target, 0, 0, W, H, px);
    return px;
  }

  readGbuf(renderer: WebGLRenderer, which: 0 | 1): Uint8Array {
    const px = new Uint8Array(W * H * 4);
    const r = renderer as unknown as { readRenderTargetPixels: (t: WebGLRenderTarget, x: number, y: number, w: number, h: number, b: Uint8Array, i?: number, tex?: number) => void };
    r.readRenderTargetPixels(this.gbuf, 0, 0, W, H, px, undefined, which);
    return px;
  }

  async renderThumb(renderer: WebGLRenderer, px: number, k: number, pause: () => Promise<void>): Promise<Uint8Array> {
    const n = px * k;
    const big = new WebGLRenderTarget(n, n, {
      type: UnsignedByteType, format: RGBAFormat, colorSpace: NoColorSpace, count: 2,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
    });
    const small = new WebGLRenderTarget(px, px, {
      type: UnsignedByteType, format: RGBAFormat, colorSpace: NoColorSpace,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
    });
    const out = new Uint8Array(px * px * 4);
    const tile = 256;
    try {
      this.pass(renderer, () => {
        renderer.setRenderTarget(big);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
      });
      for (let y = 0; y < n; y += tile) {
        for (let x = 0; x < n; x += tile) {
          this.pass(renderer, () => {
            big.scissor.set(x, y, Math.min(tile, n - x), Math.min(tile, n - y));
            big.scissorTest = true;
            renderer.setRenderTarget(big);
            renderer.render(this.sThumb, this.cam);
            big.scissorTest = false;
          });
          await pause();
        }
      }
      this.down.uniforms.tSrc.value = big.textures[0];
      this.down.uniforms.uK.value = k;
      this.pass(renderer, () => {
        renderer.setRenderTarget(small);
        renderer.render(this.sDown, this.cam);
      });
      await renderer.readRenderTargetPixelsAsync(small, 0, 0, px, px, out);
    } finally {
      this.down.uniforms.tSrc.value = null;
      big.dispose();
      small.dispose();
    }
    return out;
  }

  private pass(renderer: WebGLRenderer, body: () => void) {
    const prevTarget = renderer.getRenderTarget();
    const prevFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    const prevAuto = renderer.autoClear;
    const prevScissorTest = renderer.getScissorTest();
    const prevAlpha = renderer.getClearAlpha();
    renderer.getViewport(this.sv);
    renderer.getScissor(this.ss);
    renderer.getClearColor(this.sc);
    renderer.autoClear = false;
    try {
      body();
    } finally {
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
      renderer.setViewport(this.sv);
      renderer.setScissor(this.ss);
      renderer.setScissorTest(prevScissorTest);
      renderer.setClearColor(this.sc, prevAlpha);
      renderer.autoClear = prevAuto;
    }
  }

  dispose() {
    this.target.dispose();
    this.capture.dispose();
    this.gbuf.dispose();
    this.march.dispose();
    this.thumbMarch.dispose();
    this.comp.dispose();
    this.down.dispose();
    this.geo.dispose();
    this.strip.dispose();
    this.blank.dispose();
  }
}
