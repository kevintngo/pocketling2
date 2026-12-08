import { LinearFilter, SRGBColorSpace, Texture, Vector3 } from 'three';
import { LCD_CELLS } from '../contract';
import type { SceneId } from '../contract';
import { TUNE } from './tune';

type Pair<T> = { day: T; night: T };
type V2 = [number, number];

export interface SceneLight { dir: V2; elevationDeg: number; shadowLength: number }
export interface SceneShadow { multiply: string; strength: number; colour: string }

export interface SceneData {
  id: SceneId;
  files: { day: string; night: string; thumb: string };
  horizon: number;
  eyeLevel: number;
  ground: V2[];
  scale: number;
  creatureHeight: { near: number; far: number };
  light: Pair<SceneLight>;
  shadow: Pair<SceneShadow>;
  key: Pair<string>;
  ambient: Pair<string>;
  ambientTint: Pair<string>;
  groundColour: Pair<string>;
}

interface SceneDoc { scenes: SceneData[] }

export const ASPECT = LCD_CELLS.x / LCD_CELLS.y;
export const CELL = 1 / LCD_CELLS.y;

export interface Cam {
  pos: Vector3;
  right: Vector3;
  up: Vector3;
  fwd: Vector3;
  focal: number;
  pix: number;
  height: number;
  patch: { x0: number; x1: number; z0: number; z1: number };
  depthNear: number;
  depthFar: number;
  sun: Pair<Vector3>;
}

export function fitCamera(s: SceneData, nearHeight = TUNE.creatureNear): Cam {
  const f = TUNE.focal;
  const theta = Math.atan((0.5 - s.eyeLevel) / f);
  const st = Math.sin(theta), ct = Math.cos(theta);
  const fwd = new Vector3(0, -st, -ct);
  const up = new Vector3(0, ct, -st);
  const right = new Vector3(1, 0, 0);
  const groundDepth = (Y: number, H: number) => {
    const a = (Y - 0.5) / f;
    return (H * (ct - a * st)) / (a * ct + st);
  };
  const projY = (y: number, D: number, H: number) => {
    const yc = (y - H) * ct + D * st;
    const zc = -(y - H) * st + D * ct;
    return 0.5 - (f * yc) / zc;
  };
  const nearY = (s.ground[0][1] + s.ground[1][1]) / 2;
  const farY = (s.ground[2][1] + s.ground[3][1]) / 2;
  let H = 1;
  for (let i = 0; i < 8; i++) {
    const D = groundDepth(nearY, H);
    const h = projY(0, D, H) - projY(TUNE.refHeight, D, H);
    H *= h / nearHeight;
  }
  const toGround = (X: number, Y: number) => {
    const d = fwd.clone().multiplyScalar(f).addScaledVector(right, X - ASPECT / 2).addScaledVector(up, 0.5 - Y);
    const t = H / -d.y;
    return new Vector3(d.x * t, 0, d.z * t);
  };
  const pts = s.ground.map(([x, y]) => toGround(x * ASPECT, y));
  const zNear = (pts[0].z + pts[1].z) / 2, zFar = (pts[2].z + pts[3].z) / 2;
  const zc = (zNear + zFar) / 2;
  const x0 = (pts[0].x + pts[3].x) / 2, x1 = (pts[1].x + pts[2].x) / 2;
  const pos = new Vector3(0, H, -zc);
  const Dn = groundDepth(nearY, H), Df = groundDepth(farY, H);

  const cam: Cam = {
    pos, right, up, fwd, focal: f, pix: CELL / f, height: H,
    patch: { x0, x1, z0: zFar - zc, z1: zNear - zc },
    depthNear: Math.hypot(Dn, H), depthFar: Math.hypot(Df, H),
    sun: { day: new Vector3(), night: new Vector3() },
  };
  const c = new Vector3(0, 0, 0);
  const pc = project(cam, c), px = project(cam, new Vector3(0.01, 0, 0)), pz = project(cam, new Vector3(0, 0, 0.01));
  const j = [px.x - pc.x, pz.x - pc.x, px.y - pc.y, pz.y - pc.y];
  const det = j[0] * j[3] - j[1] * j[2];
  for (const k of ['day', 'night'] as const) {
    const L = s.light[k];
    const gx = (j[3] * L.dir[0] - j[1] * L.dir[1]) / det;
    const gz = (-j[2] * L.dir[0] + j[0] * L.dir[1]) / det;
    const gl = Math.hypot(gx, gz) || 1;
    const el = (L.elevationDeg * Math.PI) / 180;
    cam.sun[k].set((-gx / gl) * Math.cos(el), Math.sin(el), (-gz / gl) * Math.cos(el)).normalize();
  }
  return cam;
}

export interface Projected { x: number; y: number; depth: number; cells: number }

export function project(cam: Cam, p: Vector3, out: Projected = { x: 0, y: 0, depth: 0, cells: 0 }): Projected {
  const rx = p.x - cam.pos.x, ry = p.y - cam.pos.y, rz = p.z - cam.pos.z;
  const xc = rx * cam.right.x + ry * cam.right.y + rz * cam.right.z;
  const yc = rx * cam.up.x + ry * cam.up.y + rz * cam.up.z;
  const zc = Math.max(1e-4, rx * cam.fwd.x + ry * cam.fwd.y + rz * cam.fwd.z);
  out.x = (ASPECT / 2 + (cam.focal * xc) / zc) * LCD_CELLS.y;
  out.y = (0.5 - (cam.focal * yc) / zc) * LCD_CELLS.y;
  out.depth = zc;
  out.cells = (cam.focal * LCD_CELLS.y) / zc;
  return out;
}

export function rayAt(cam: Cam, u: number, v: number, out = new Vector3()): Vector3 {
  return out.copy(cam.fwd).multiplyScalar(cam.focal)
    .addScaledVector(cam.right, (u - 0.5) * ASPECT)
    .addScaledVector(cam.up, 0.5 - v)
    .normalize();
}

export function groundAt(cam: Cam, u: number, v: number): Vector3 | null {
  const d = rayAt(cam, u, v);
  if (d.y > -1e-3) return null;
  const t = -cam.pos.y / d.y;
  return new Vector3(cam.pos.x + d.x * t, 0, cam.pos.z + d.z * t);
}

const sceneUrl = (file: string) => new URL(`${import.meta.env.BASE_URL}assets/scenes/${file}`, document.baseURI).href;

let docP: Promise<SceneDoc> | null = null;
export function loadScenes(): Promise<SceneDoc> {
  if (!docP) {
    docP = fetch(sceneUrl('scenes.json')).then((r) => {
      if (!r.ok) throw new Error(`scenes.json ${r.status}`);
      return r.json() as Promise<SceneDoc>;
    });
    docP.catch(() => { docP = null; });
  }
  return docP;
}

export interface Pictures { day: Texture; night: Texture }

async function picture(file: string): Promise<Texture> {
  const img = new Image();
  img.decoding = 'async';
  img.src = sceneUrl(file);
  await img.decode();
  const t = new Texture(img);
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function loadPictures(s: SceneData): Promise<Pictures> {
  const [day, night] = await Promise.all([picture(s.files.day), picture(s.files.night)]);
  return { day, night };
}
