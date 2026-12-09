// Meshes the twelve charms offline into public/assets/charms.glb.
// Usage: node tools/device/charms/build.mjs [charm ids to rebuild; the rest come from the cache]
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { CHARM_DEFS } from './shapes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'public/assets/charms.glb');
const SHAPES = path.join(ROOT, 'public/assets/charms.json');
const CACHE = path.join(ROOT, 'node_modules/.cache/charms');
const ERROR = 0.0015;
const KIND_ORDER = ['gloss', 'rubber', 'dough', 'enamel', 'gold', 'brass', 'steel', 'pearl', 'acrylic', 'gem'];
const POSITION_BITS = Number(process.env.POSITION_BITS ?? 14);
const NORMAL_BITS = Number(process.env.NORMAL_BITS ?? 12);
const HULL_DIRS = 128;
const MESHOPT = 'KHR_meshopt_compression';

const t0 = performance.now();
await MeshoptEncoder.ready;
fs.mkdirSync(CACHE, { recursive: true });

const only = process.argv.slice(2);
const wanted = only.length ? CHARM_DEFS.filter((d) => only.includes(d.id)) : CHARM_DEFS;
const cached = new Map();
for (const d of CHARM_DEFS) {
  if (wanted.includes(d)) continue;
  const file = path.join(CACHE, d.id + '.bin');
  if (!fs.existsSync(file)) { wanted.push(d); continue; }
  cached.set(d.id, v8.deserialize(fs.readFileSync(file)));
}

const jobs = [];
for (const d of wanted) {
  jobs.push({ type: 'props', charm: d.id });
  for (const p of d.parts) jobs.push({ type: 'part', charm: d.id, part: p.name, error: ERROR, cost: (p.bbox[3] - p.bbox[0]) * (p.bbox[4] - p.bbox[1]) / (p.h * p.h) });
}
jobs.sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0));
const results = [];
const limit = Math.max(2, Math.min(jobs.length, os.availableParallelism() - 2));
let next = 0;
await Promise.all(Array.from({ length: limit }, async () => {
  while (next < jobs.length) {
    const job = jobs[next++];
    const r = await new Promise((resolve, reject) => {
      const w = new Worker(path.join(HERE, 'worker.mjs'), { workerData: job });
      w.once('message', resolve);
      w.once('error', reject);
    });
    const s = r.stats;
    if (r.type === 'part') console.log(`${(r.charm + '/' + r.part).padEnd(22)} ${String(s.tris).padStart(6)} tris ${String(s.verts).padStart(6)} verts (raw ${s.rawTris}, hidden ${s.culled}, locked ${s.locked}) ${s.ms} ms`);
    else console.log(`${(r.charm + '/props').padEnd(22)} mass ${r.props.mass.toFixed(2)} g, ${r.props.colliders.length} spheres cover ${(r.props.coverage * 100).toFixed(1)}% ${s.ms} ms`);
    results.push(r);
  }
}));

for (const d of wanted) {
  const entry = { props: results.find((r) => r.type === 'props' && r.charm === d.id).props, parts: results.filter((r) => r.type === 'part' && r.charm === d.id) };
  cached.set(d.id, entry);
  fs.writeFileSync(path.join(CACHE, d.id + '.bin'), v8.serialize(entry));
}

function merge(parts) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.positions.length / 3; ni += p.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), B = new Uint8Array(nv * 4), C = new Uint8Array(nv * 4), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const p of parts) {
    const n = p.positions.length / 3;
    P.set(p.positions, ov * 3); N.set(p.normals, ov * 3); B.set(p.bake, ov * 4); C.set(p.paint, ov * 4);
    for (let i = 0; i < p.indices.length; i++) I[oi + i] = p.indices[i] + ov;
    ov += n; oi += p.indices.length;
  }
  const [remap, unique] = MeshoptEncoder.reorderMesh(I, true, true);
  const P2 = new Float32Array(unique * 3), N2 = new Float32Array(unique * 3), B2 = new Uint8Array(unique * 4), C2 = new Uint8Array(unique * 4);
  for (let v = 0; v < remap.length; v++) {
    const r = remap[v];
    if (r === 0xffffffff) continue;
    for (let c = 0; c < 3; c++) { P2[r * 3 + c] = P[v * 3 + c]; N2[r * 3 + c] = N[v * 3 + c]; }
    for (let c = 0; c < 4; c++) { B2[r * 4 + c] = B[v * 4 + c]; C2[r * 4 + c] = C[v * 4 + c]; }
  }
  return { positions: P2, normals: N2, bake: B2, paint: C2, indices: I };
}

function hull(parts) {
  const g = Math.PI * (3 - Math.sqrt(5));
  const picked = new Set();
  const all = parts.map((p) => p.positions);
  for (let i = 0; i < HULL_DIRS; i++) {
    const y = 1 - (2 * (i + 0.5)) / HULL_DIRS, r = Math.sqrt(1 - y * y), x = Math.cos(g * i) * r, z = Math.sin(g * i) * r;
    let best = -Infinity, at = '';
    all.forEach((P, k) => {
      for (let v = 0; v < P.length; v += 3) {
        const d = P[v] * x + P[v + 1] * y + P[v + 2] * z;
        if (d > best) { best = d; at = `${k}:${v}`; }
      }
    });
    picked.add(at);
  }
  return [...picked].sort().flatMap((key) => {
    const [k, v] = key.split(':').map(Number);
    return [0, 1, 2].map((c) => +all[k][v + c].toFixed(2));
  });
}

const meshes = [];
const meta = {};
const hulls = {};
for (const d of CHARM_DEFS) {
  const entry = cached.get(d.id);
  const order = (r) => d.parts.findIndex((p) => p.name === r.part);
  entry.parts.sort((a, b) => order(a) - order(b));
  const kinds = [...new Set(entry.parts.map((p) => p.kind))].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
  let tris = 0;
  for (const k of kinds) {
    const m = merge(entry.parts.filter((p) => p.kind === k));
    tris += m.indices.length / 3;
    meshes.push({ name: d.id + '-' + k, ...m });
  }
  hulls[d.id] = hull(entry.parts);
  const pr = entry.props;
  meta[d.id] = {
    mass: +pr.mass.toFixed(4), com: pr.com.map((v) => +v.toFixed(4)), hang: pr.hang.map((v) => +v.toFixed(4)),
    loop: d.loop, gyrTwist: +pr.gyrTwist.toFixed(4), gyrSwing: +pr.gyrSwing.toFixed(4), bound: +pr.bound.toFixed(4),
    colliders: pr.colliders, extent: pr.extent.map((a) => a.map((v) => +v.toFixed(3))), tris, kinds,
    ...(d.planes ? { planes: d.planes } : {}),
  };
}

function writeGlb(file) {
  const json = {
    asset: { version: '2.0', generator: 'pocketling tools/device/charms/build.mjs' },
    extensionsUsed: ['KHR_mesh_quantization', MESHOPT],
    extensionsRequired: ['KHR_mesh_quantization', MESHOPT],
    scene: 0,
    scenes: [{ name: 'charms', nodes: [], extras: { charms: meta } }],
    nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
  };
  const bin = [];
  let binLen = 0, fallbackLen = 0;
  const pushBin = (u8) => {
    const off = binLen;
    bin.push(u8);
    binLen += u8.byteLength;
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { bin.push(new Uint8Array(pad)); binLen += pad; }
    return off;
  };
  const view = (u8, count, stride, mode, target, filter) => {
    const bv = { buffer: 1, byteOffset: fallbackLen, byteLength: u8.byteLength };
    if (target) bv.target = target;
    if (mode === 'ATTRIBUTES') bv.byteStride = stride;
    const enc = MeshoptEncoder.encodeGltfBuffer(u8, count, stride, mode, 1);
    fallbackLen += u8.byteLength + ((4 - (u8.byteLength % 4)) % 4);
    const off = pushBin(enc);
    bv.extensions = { [MESHOPT]: { buffer: 0, byteOffset: off, byteLength: enc.byteLength, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } };
    json.bufferViews.push(bv);
    return json.bufferViews.length - 1;
  };
  const accessor = (a) => { json.accessors.push(a); return json.accessors.length - 1; };
  for (const p of meshes) {
    const n = p.positions.length / 3;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.positions[v * 3 + c]); hi[c] = Math.max(hi[c], p.positions[v * 3 + c]); }
    const centre = lo.map((l, c) => (l + hi[c]) / 2);
    const ext = Math.max(...hi.map((h, c) => (h - lo[c]) / 2), 1e-4);
    const top = (1 << (POSITION_BITS - 1)) - 1;
    const q = top / ext;
    const pos = new Int16Array(n * 4), unit = new Float32Array(n * 4);
    const qmin = [top, top, top], qmax = [-top, -top, -top];
    for (let v = 0; v < n; v++) {
      for (let c = 0; c < 3; c++) {
        const iv = Math.max(-top, Math.min(top, Math.round((p.positions[v * 3 + c] - centre[c]) * q)));
        pos[v * 4 + c] = iv;
        qmin[c] = Math.min(qmin[c], iv); qmax[c] = Math.max(qmax[c], iv);
      }
      const nx = p.normals[v * 3], ny = p.normals[v * 3 + 1], nz = p.normals[v * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
      unit[v * 4] = nx / l; unit[v * 4 + 1] = ny / l; unit[v * 4 + 2] = nz / l;
    }
    const nor = MeshoptEncoder.encodeFilterOct(unit, n, 8, NORMAL_BITS);
    const big = n > 65535;
    const idx = big ? new Uint32Array(p.indices) : new Uint16Array(p.indices);
    const prim = {
      attributes: {
        POSITION: accessor({ bufferView: view(new Uint8Array(pos.buffer), n, 8, 'ATTRIBUTES', 34962), componentType: 5122, count: n, type: 'VEC3', min: qmin, max: qmax }),
        NORMAL: accessor({ bufferView: view(nor, n, 8, 'ATTRIBUTES', 34962, 'OCTAHEDRAL'), componentType: 5122, normalized: true, count: n, type: 'VEC3' }),
        _BAKE: accessor({ bufferView: view(p.bake, n, 4, 'ATTRIBUTES', 34962), componentType: 5121, normalized: true, count: n, type: 'VEC4' }),
        _PAINT: accessor({ bufferView: view(p.paint, n, 4, 'ATTRIBUTES', 34962), componentType: 5121, normalized: true, count: n, type: 'VEC4' }),
      },
      indices: accessor({ bufferView: view(new Uint8Array(idx.buffer), idx.length, big ? 4 : 2, 'TRIANGLES', 34963), componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }),
      mode: 4,
    };
    json.meshes.push({ name: p.name, primitives: [prim] });
    json.nodes.push({ name: p.name, mesh: json.meshes.length - 1, translation: centre, scale: [1 / q, 1 / q, 1 / q] });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  json.buffers.push({ byteLength: binLen });
  json.buffers.push({ byteLength: fallbackLen, extensions: { [MESHOPT]: { fallback: true } } });
  let jsonBytes = Buffer.from(JSON.stringify(json));
  const jpad = (4 - (jsonBytes.length % 4)) % 4;
  jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jpad, 0x20)]);
  const total = 12 + 8 + jsonBytes.length + 8 + binLen;
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  head.writeUInt32LE(jsonBytes.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binLen, 0); binHead.writeUInt32LE(0x004e4942, 4);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([head, jsonBytes, binHead, ...bin.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))]));
  return total;
}

const size = writeGlb(OUT);
fs.writeFileSync(SHAPES, JSON.stringify({ charms: meta, hulls }));
console.log('');
for (const d of CHARM_DEFS) {
  const m = meta[d.id];
  console.log(`${d.id.padEnd(11)} ${String(m.tris).padStart(6)} tris  ${m.mass.toFixed(2)} g  com ${m.com.map((v) => v.toFixed(2)).join(',')}  hang ${m.hang.map((v) => v.toFixed(2)).join(',')}  ${m.colliders.length} spheres`);
}
const tris = meshes.reduce((a, p) => a + p.indices.length / 3, 0);
const verts = meshes.reduce((a, p) => a + p.positions.length / 3, 0);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${(size / 1024).toFixed(0)} KB, ${verts} verts, ${tris} tris, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log(`wrote ${path.relative(ROOT, SHAPES)}: ${(fs.statSync(SHAPES).size / 1024).toFixed(1)} KB, ${Object.values(hulls).reduce((a, h) => a + h.length / 3, 0)} hull points`);
