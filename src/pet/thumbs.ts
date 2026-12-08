import { Vector3, Vector4 } from 'three';
import type { Vector2, WebGLRenderer } from 'three';
import { EYES, PATTERNS } from '../contract';
import type { Look } from '../contract';
import { buildPalette, lookKey, THUMB_LIGHT } from './look';
import { EYE, neutralPose, neutralProps } from './pose';
import { TUNE } from './tune';
import { poseCreature } from './view';
import type { PetView } from './view';

const FRAME = { height: 1.16, centre: 0.43, dist: 9, pitch: 0.1 };

const pause = () => new Promise<void>((r) => {
  if (document.hidden) setTimeout(r, 0);
  else requestAnimationFrame(() => r());
});

export class Thumbs {
  private cache = new Map<string, Promise<Blob>>();
  private chain: Promise<unknown> = Promise.resolve();
  private gone = false;

  constructor(private readonly view: PetView, private readonly renderer: WebGLRenderer) {}

  get(look: Look, px: number): Promise<Blob> {
    const size = Math.max(16, Math.min(1024, Math.round(Number.isFinite(px) ? px : 128)));
    const key = `${lookKey(look)}@${size}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const job = this.chain.then(() => this.render(look, size));
    this.chain = job.catch(() => undefined);
    this.cache.set(key, job);
    job.catch(() => this.cache.delete(key));
    while (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value as string);
    return job;
  }

  private async render(look: Look, px: number): Promise<Blob> {
    if (this.gone) throw new Error('disposed');
    const k = px <= 160 ? 4 : px <= 320 ? 3 : 2;
    const n = px * k;
    const u = this.view.ut;
    const f = FRAME.dist / FRAME.height;
    const target = new Vector3(0, FRAME.centre, 0);
    const pos = new Vector3(0, FRAME.centre + Math.tan(FRAME.pitch) * FRAME.dist, FRAME.dist);
    const fwd = target.clone().sub(pos).normalize();
    const right = new Vector3(1, 0, 0);
    const up = new Vector3().crossVectors(right, fwd).normalize();
    (u.uCamPos.value as Vector3).copy(pos);
    (u.uCamR.value as Vector3).copy(right);
    (u.uCamU.value as Vector3).copy(up);
    (u.uCamF.value as Vector3).copy(fwd);
    (u.uView.value as Vector4).set(f, n, n, 1);
    u.uPix.value = 1 / (f * n);
    const lw = Math.max(1.6, TUNE.thumbLine * n);
    (u.uLine.value as Vector4).set(lw, lw, Math.max(1, lw * 0.55), TUNE.penMin * 1.2);
    (u.uLineT.value as Vector2).set(0, 1e3);
    (u.uKey.value as Vector4).set(-0.45, 0.75, 0.6, 0).normalize().setW(0);
    (u.uSun.value as Vector3).set(0, 1, 0);
    (u.uShadowBox.value as Vector4).set(0, 0, 0, 0);
    (u.uLook.value as Vector4).set(PATTERNS.indexOf(look.pattern), EYES.indexOf(look.eyes), 0, 0);
    buildPalette(look, THUMB_LIGHT, false, u.uPal.value as Float32Array<ArrayBuffer>);
    const pose = neutralPose();
    pose.yaw = 0.28;
    pose.mouthCurve = 0.75;
    pose.mouthWide = 1.1;
    pose.blush = 0.25;
    pose.armL = pose.armR = 0.15;
    pose.eyeMode = EYE.open;
    poseCreature(u, pose, neutralProps(), look.species);
    const near = u.uNear.value as Vector4[];
    near[0].set(n / 2, n / 2, n, 0);
    for (let i = 1; i < near.length; i++) near[i].set(-1e4, -1e4, 0, 0);
    const px4 = await this.view.renderThumb(this.renderer, px, k, pause);
    return encode(px4, px);
  }

  dispose() {
    this.gone = true;
    this.cache.clear();
  }
}

function encode(px: Uint8Array, n: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const img = new ImageData(n, n);
  for (let y = 0; y < n; y++) img.data.set(px.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), y * n * 4);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('thumb failed'))), 'image/png'));
}
