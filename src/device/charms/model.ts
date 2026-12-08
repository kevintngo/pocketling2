import { Box3, BufferAttribute, BufferGeometry, Mesh, Sphere } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CharmId } from '../../contract';

export type CharmKind = 'gloss' | 'rubber' | 'dough' | 'enamel' | 'gold' | 'brass' | 'steel' | 'pearl' | 'acrylic' | 'gem';

export interface CharmMeta {
  mass: number;
  com: [number, number, number];
  hang: [number, number, number];
  loop: { x: number; y: number; R: number; r: number };
  gyrTwist: number;
  gyrSwing: number;
  bound: number;
  colliders: [number, number, number, number][];
  extent: [[number, number, number], [number, number, number]];
  tris: number;
  kinds: CharmKind[];
  planes?: number[][];
}

export interface CharmModel {
  id: CharmId;
  meta: CharmMeta;
  parts: { kind: CharmKind; geometry: BufferGeometry }[];
}

export async function loadCharmModels(url: string): Promise<Map<CharmId, CharmModel>> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const extras = (gltf.scene.userData.charms ?? (gltf.scenes[0]?.userData as { charms?: Record<string, CharmMeta> }).charms) as Record<string, CharmMeta>;
  const out = new Map<CharmId, CharmModel>();
  for (const [id, meta] of Object.entries(extras)) out.set(id as CharmId, { id: id as CharmId, meta, parts: [] });
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const [id, kind] = ((mesh.userData.name as string | undefined) ?? mesh.name).split(/[-:]/) as [CharmId, CharmKind];
    const model = out.get(id);
    if (!model) return;
    const src = mesh.geometry;
    const pos = src.getAttribute('position');
    const P = new Float32Array(pos.count * 3);
    const e = mesh.matrixWorld.elements;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      P[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      P[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      P[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P, 3));
    g.setAttribute('normal', src.getAttribute('normal'));
    g.setAttribute('bake', src.getAttribute('_bake'));
    g.setAttribute('paint', src.getAttribute('_paint'));
    g.setIndex(src.getIndex());
    g.boundingBox = new Box3().setFromBufferAttribute(g.getAttribute('position') as BufferAttribute);
    g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere());
    model.parts.push({ kind, geometry: g });
    src.dispose();
  });
  return out;
}
