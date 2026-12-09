import {
  BufferAttribute, BufferGeometry, Curve, Group, Matrix4, Mesh, Quaternion, TorusGeometry, TubeGeometry, Vector3, Vector4,
  type Material, type MeshPhysicalMaterial,
} from 'three';
import { FILTER_KINDS, GLASS_KINDS, type CharmMaterials } from './materials';
import type { Refractor } from './refract';
import type { CharmKind, CharmModel } from './model';

export const JUMP = { R: 0.25, wire: 0.04 };
export const SPLIT = { R: 0.5, wire: 0.035 };
export const LINK = 2 * JUMP.R - 2 * JUMP.wire - SPLIT.wire;
export const DROP = { half: 0.165, width: 0.075, wire: 0.03 };
export const DROP_PITCH = 2 * DROP.half - 2 * DROP.wire;
export const SLOT_LINKS = [4, 8, 0];

export function dropLength(slot: number) {
  return (SLOT_LINKS[slot] ?? 0) * DROP_PITCH;
}

export interface HangFrame {
  toHang: Matrix4;
  hangLen: number;
  colliders: Vector4[];
  boundCentre: Vector3;
  bound: number;
  shadowCentre: Vector3;
  shadowRadius: number;
}

export function hangFrame(model: CharmModel): HangFrame {
  const m = model.meta;
  const com = new Vector3(...m.com), hang = new Vector3(...m.hang);
  const axis = hang.clone().sub(com);
  const hangLen = axis.length();
  const q = new Quaternion().setFromUnitVectors(axis.normalize(), new Vector3(0, 1, 0));
  const toHang = new Matrix4().makeRotationFromQuaternion(q).multiply(new Matrix4().makeTranslation(-com.x, -com.y, -com.z));
  const colliders = m.colliders.map(([x, y, z, r]) => {
    const v = new Vector3(x, y, z).applyMatrix4(toHang);
    return new Vector4(v.x, v.y, v.z, r);
  });
  let bound = 0;
  const boundCentre = new Vector3();
  for (const c of colliders) bound = Math.max(bound, Math.hypot(c.x, c.y, c.z) + c.w);
  bound = Math.max(bound, hangLen + 0.15, m.bound);
  const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const c of colliders) {
    lo.min(new Vector3(c.x - c.w, c.y - c.w, c.z - c.w));
    hi.max(new Vector3(c.x + c.w, c.y + c.w, c.z + c.w));
  }
  const shadowCentre = lo.clone().add(hi).multiplyScalar(0.5);
  let shadowRadius = 0;
  for (const c of colliders) shadowRadius = Math.max(shadowRadius, shadowCentre.distanceTo(new Vector3(c.x, c.y, c.z)) + c.w);
  return { toHang, hangLen, colliders, boundCentre, bound, shadowCentre, shadowRadius };
}

class Stadium extends Curve<Vector3> {
  constructor() { super(); }

  getPoint(t: number, out = new Vector3()) {
    const a = DROP.half - DROP.width, b = DROP.width;
    const straight = 2 * a, arc = Math.PI * b, total = 2 * straight + 2 * arc;
    let d = t * total;
    if (d < straight) return out.set(b, -a + d, 0);
    d -= straight;
    if (d < arc) { const q = d / b; return out.set(b * Math.cos(q), a + b * Math.sin(q), 0); }
    d -= arc;
    if (d < straight) return out.set(-b, a - d, 0);
    d -= straight;
    const q = Math.PI + d / b;
    return out.set(b * Math.cos(q), -a + b * Math.sin(q), 0);
  }
}

function steelAttributes(g: BufferGeometry) {
  const n = g.getAttribute('position').count;
  const bake = new Uint8Array(n * 4), paint = new Uint8Array(n * 4);
  const N = g.getAttribute('normal');
  for (let i = 0; i < n; i++) {
    const inward = Math.max(0, -(N.getY(i)));
    bake[i * 4] = 235; bake[i * 4 + 1] = 150; bake[i * 4 + 2] = Math.round(255 - 50 * inward); bake[i * 4 + 3] = 20;
    paint[i * 4] = 212; paint[i * 4 + 1] = 214; paint[i * 4 + 2] = 217; paint[i * 4 + 3] = 90;
  }
  g.setAttribute('bake', new BufferAttribute(bake, 4, true));
  g.setAttribute('paint', new BufferAttribute(paint, 4, true));
  return g;
}

let ringGeo: BufferGeometry | null = null;
export function jumpRingGeometry() {
  if (ringGeo) return ringGeo;
  const g = new TorusGeometry(JUMP.R, JUMP.wire, 14, 56);
  g.rotateY(Math.PI / 2);
  ringGeo = steelAttributes(g);
  return ringGeo;
}

let linkGeo: BufferGeometry | null = null;
export function dropLinkGeometry() {
  if (linkGeo) return linkGeo;
  linkGeo = steelAttributes(new TubeGeometry(new Stadium(), 64, DROP.wire, 10, true));
  return linkGeo;
}

export interface CharmPiece {
  geometry: BufferGeometry;
  matrix: Matrix4;
  name: string;
}

export function charmHardware(frame: HangFrame, links: number): CharmPiece[] {
  const out: CharmPiece[] = [{ geometry: jumpRingGeometry(), matrix: new Matrix4().makeTranslation(0, frame.hangLen + JUMP.R - JUMP.wire, 0), name: 'jumpring' }];
  let y = frame.hangLen + 2 * JUMP.R - 2 * JUMP.wire - DROP.wire + DROP.half;
  for (let k = 0; k < links; k++) {
    out.push({ geometry: dropLinkGeometry(), matrix: new Matrix4().makeRotationY(Math.PI / 4 + (k % 2) * (Math.PI / 2)).setPosition(0, y, 0), name: 'link' });
    y += DROP_PITCH;
  }
  return out;
}

export interface CharmView {
  group: Group;
  meshes: Mesh[];
  materials: Material[];
  setFade(f: number): void;
  setOcc(i: number, x: number, y: number, z: number, r: number): void;
  dispose(): void;
}

export function buildCharm(model: CharmModel, mats: CharmMaterials, frame: HangFrame, links = 0, refractor?: () => Refractor): CharmView {
  const group = new Group();
  group.matrixAutoUpdate = false;
  const inner = new Group();
  inner.matrixAutoUpdate = false;
  inner.matrix.copy(frame.toHang);
  group.add(inner);
  const meshes: Mesh[] = [];
  const byKind = new Map<string, MeshPhysicalMaterial>();
  const mat = (kind: CharmKind) => {
    let m = byKind.get(kind);
    if (!m) { m = mats.create(kind); byKind.set(kind, m); }
    return m;
  };
  const extra: Material[] = [];
  const refractors: Refractor[] = [];
  for (const p of model.parts) {
    if (GLASS_KINDS.includes(p.kind) && refractor) {
      const rf = refractor();
      refractors.push(rf);
      const rm = mats.refract(p.kind, rf.bg, rf.rect);
      extra.push(rm);
      const mesh = new Mesh(p.geometry, rm);
      mesh.name = model.id + ':' + p.kind + ':refract';
      mesh.frustumCulled = false;
      mesh.onBeforeRender = (renderer, scene, camera) => rf.capture(renderer, scene, camera, mesh, group);
      inner.add(mesh);
      meshes.push(mesh);
      continue;
    }
    if (FILTER_KINDS.includes(p.kind)) {
      const fm = mats.filter(p.kind);
      extra.push(fm);
      const filter = new Mesh(p.geometry, fm);
      filter.name = model.id + ':' + p.kind + ':filter';
      filter.frustumCulled = false;
      inner.add(filter);
      meshes.push(filter);
    }
    const mesh = new Mesh(p.geometry, mat(p.kind));
    mesh.name = model.id + ':' + p.kind;
    mesh.frustumCulled = false;
    inner.add(mesh);
    meshes.push(mesh);
  }
  for (const piece of charmHardware(frame, links)) {
    const mesh = new Mesh(piece.geometry, mat('steel'));
    mesh.name = model.id + ':' + piece.name;
    mesh.frustumCulled = false;
    piece.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.updateMatrix();
    group.add(mesh);
    meshes.push(mesh);
  }
  const materials: Material[] = [...byKind.values(), ...extra];
  return {
    group, meshes, materials,
    setFade(f) { for (const m of materials) m.userData.fade.value = f; },
    setOcc(i, x, y, z, r) { for (const m of materials) (m.userData.occ.value as Vector4[])[i].set(x, y, z, r); },
    dispose() { for (const m of materials) m.dispose(); for (const r of refractors) r.dispose(); },
  };
}
