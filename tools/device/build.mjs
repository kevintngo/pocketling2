import { Worker } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { PARTS, runtimeDims } from './shape.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OUT = path.join(ROOT, 'public/assets/pocketling.glb');

const ERROR = Number(process.env.ERR ?? 0.0015);
const NORMAL_WEIGHT = Number(process.env.NW ?? 0.04);
const POSITION_BITS = Number(process.env.POSITION_BITS ?? 14);
const NORMAL_BITS = Number(process.env.NORMAL_BITS ?? 12);
const LENS_NORMAL_BITS = Number(process.env.LENS_NORMAL_BITS ?? 16);
const MESHOPT = 'KHR_meshopt_compression';

const t0 = performance.now();
await MeshoptEncoder.ready;

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? process.argv[onlyArg + 1].split(',') : null;
const jobs = PARTS.map((p) => p.name).filter((n) => !only || only.includes(n));
const order = ['faceplate', 'shell_back', 'shell_front', 'trim', 'battery_door'];
jobs.sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)));
const results = new Map();
const limit = Math.max(2, Math.min(jobs.length, os.availableParallelism() - 2));
let next = 0;
await Promise.all(Array.from({ length: limit }, async () => {
  while (next < jobs.length) {
    const name = jobs[next++];
    const r = await new Promise((resolve, reject) => {
      const w = new Worker(path.join(HERE, 'part-worker.mjs'), { workerData: { name, error: ERROR, normalWeight: NORMAL_WEIGHT } });
      w.once('message', resolve);
      w.once('error', reject);
    });
    const s = r.stats;
    console.log(`${name.padEnd(14)} ${String(s.verts).padStart(6)} verts ${String(s.tris).padStart(6)} tris (from ${s.rawTris}) ${(s.samples / 1e6).toFixed(1)}M samples ${s.ms} ms` +
      `  locked ${s.locked}  folds ${s.foldRaw.bad}/${s.foldRaw.flip} -> ${s.foldOut.bad}/${s.foldOut.flip}`);
    results.set(name, r);
  }
}));

function rrPoint(hw, hh, r, th) {
  const c = Math.cos(th), sn = Math.sin(th);
  let lo = 0, hi = Math.hypot(hw, hh) + 1;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2, x = Math.abs(c * m), y = Math.abs(sn * m);
    const qx = x - hw + r, qy = y - hh + r;
    const d = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
    if (d < 0) lo = m; else hi = m;
  }
  return [c * lo, sn * lo];
}
function outline(cx, cy, hw, hh, r, seg) {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const [x, y] = rrPoint(hw, hh, r, (i / seg) * Math.PI * 2);
    pts.push([cx + x, cy + y]);
  }
  return pts;
}
function store(name, P, N, I) {
  const count = P.length / 3;
  results.set(name, { name, positions: new Float32Array(P), normals: new Float32Array(N), bake: new Uint8Array(count * 4).fill(255), indices: new Uint32Array(I) });
}
function pillowOutline(cx, cy, hw, hh, n, seg) {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const th = (i / seg) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    const r = Math.pow(Math.pow(Math.abs(c) / hw, n) + Math.pow(Math.abs(s) / hh, n), -1 / n);
    pts.push([cx + c * r, cy + s * r]);
  }
  return pts;
}
function flatPart(name, outer, inner, z) {
  const P = [], N = [], I = [];
  const n = outer.length;
  if (!inner) {
    let cx = 0, cy = 0;
    for (const [x, y] of outer) { cx += x; cy += y; }
    P.push(cx / n, cy / n, z);
    for (const [x, y] of outer) P.push(x, y, z);
    for (let i = 0; i < n; i++) I.push(0, 1 + i, 1 + ((i + 1) % n));
  } else {
    for (const [x, y] of outer) P.push(x, y, z);
    for (const [x, y] of inner) P.push(x, y, z);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      I.push(i, j, n + j, i, n + j, n + i);
    }
  }
  for (let v = 0; v < P.length / 3; v++) N.push(0, 0, 1);
  store(name, P, N, I);
}
function lensPart(name, cx, cy, hw, hh, n, z0, dome, seg, rings) {
  const P = [], N = [], I = [];
  const rim = pillowOutline(0, 0, hw, hh, n, seg);
  const ax = hw + 0.002, ay = hh + 0.002;
  const vert = (x, y) => {
    const u = x / ax, v = y / ay;
    const a = Math.max(0, 1 - u * u), b = Math.max(0, 1 - v * v);
    P.push(cx + x, cy + y, z0 + dome * a * b);
    const gx = dome * (-2 * u / ax) * b, gy = dome * a * (-2 * v / ay);
    const l = Math.hypot(gx, gy, 1);
    N.push(-gx / l, -gy / l, 1 / l);
  };
  vert(0, 0);
  for (let k = 1; k <= rings; k++) {
    const t = Math.sin((k / rings) * Math.PI / 2);
    for (const [x, y] of rim) vert(x * t, y * t);
  }
  for (let j = 0; j < seg; j++) I.push(0, 1 + j, 1 + ((j + 1) % seg));
  for (let k = 1; k < rings; k++) {
    const a0 = 1 + (k - 1) * seg, b0 = 1 + k * seg;
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      I.push(a0 + j, b0 + j, b0 + j1, a0 + j, b0 + j1, a0 + j1);
    }
  }
  store(name, P, N, I);
}
const D = runtimeDims();
const SEG = 192;
const lensIn = 0.004;
lensPart('lens', D.WX, D.WY, D.WW / 2 - lensIn, D.WH / 2 - lensIn, D.WN, D.LENS_E, D.DOME, SEG, 40);
flatPart('mask', pillowOutline(D.WX, D.WY, D.WW / 2 - 0.002, D.WH / 2 - 0.002, D.WN, SEG), outline(D.WX, D.WY, D.AW / 2, D.AH / 2, D.AR, SEG), D.MASK_Z);
flatPart('lcd', pillowOutline(D.WX, D.WY, D.WW / 2 - 0.002, D.WH / 2 - 0.002, D.WN, SEG), null, D.LCD_Z);

const NAMES = [...PARTS.map((p) => p.name), 'mask', 'lcd', 'lens'];
const parts = NAMES.filter((n) => results.has(n)).map((n) => results.get(n));

function optimise(p) {
  const I = new Uint32Array(p.indices);
  const [remap, unique] = MeshoptEncoder.reorderMesh(I, true, true);
  const P = new Float32Array(unique * 3), N = new Float32Array(unique * 3), B = new Uint8Array(unique * 4);
  for (let v = 0; v < remap.length; v++) {
    const r = remap[v];
    if (r === 0xffffffff) continue;
    for (let c = 0; c < 3; c++) { P[r * 3 + c] = p.positions[v * 3 + c]; N[r * 3 + c] = p.normals[v * 3 + c]; }
    for (let c = 0; c < 4; c++) B[r * 4 + c] = p.bake[v * 4 + c];
  }
  return { ...p, positions: P, normals: N, bake: B, indices: I };
}

function writeGlb(file) {
  const json = {
    asset: { version: '2.0', generator: 'pocketling tools/device/build.mjs' },
    extensionsUsed: ['KHR_mesh_quantization', MESHOPT],
    extensionsRequired: ['KHR_mesh_quantization', MESHOPT],
    scene: 0,
    scenes: [{ name: 'pocketling', nodes: [], extras: { dims: runtimeDims() } }],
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
    const bv = { buffer: 0, byteLength: u8.byteLength };
    if (target) bv.target = target;
    if (mode === 'ATTRIBUTES') bv.byteStride = stride;
    const enc = MeshoptEncoder.encodeGltfBuffer(u8, count, stride, mode, 1);
    bv.buffer = 1;
    bv.byteOffset = fallbackLen;
    fallbackLen += u8.byteLength + ((4 - (u8.byteLength % 4)) % 4);
    const off = pushBin(enc);
    bv.extensions = { [MESHOPT]: { buffer: 0, byteOffset: off, byteLength: enc.byteLength, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } };
    json.bufferViews.push(bv);
    return json.bufferViews.length - 1;
  };
  const accessor = (a) => { json.accessors.push(a); return json.accessors.length - 1; };

  for (const p of parts) {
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
    const bits = p.name === 'lens' ? LENS_NORMAL_BITS : NORMAL_BITS;
    const nStride = bits > 8 ? 8 : 4;
    const nor = MeshoptEncoder.encodeFilterOct(unit, n, nStride, bits);
    const big = n > 65535;
    const idx = big ? new Uint32Array(p.indices) : new Uint16Array(p.indices);
    const prim = {
      attributes: {
        POSITION: accessor({ bufferView: view(new Uint8Array(pos.buffer), n, 8, 'ATTRIBUTES', 34962), componentType: 5122, count: n, type: 'VEC3', min: qmin, max: qmax }),
        NORMAL: accessor({ bufferView: view(nor, n, nStride, 'ATTRIBUTES', 34962, 'OCTAHEDRAL'), componentType: nStride === 8 ? 5122 : 5120, normalized: true, count: n, type: 'VEC3' }),
        _BAKE: accessor({ bufferView: view(p.bake, n, 4, 'ATTRIBUTES', 34962), componentType: 5121, normalized: true, count: n, type: 'VEC4' }),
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

if (only) {
  const tris = [...results.values()].reduce((a, p) => a + p.indices.length / 3, 0);
  console.log(`dry run: ${tris} tris, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}
const optimised = parts.map(optimise);
parts.length = 0;
parts.push(...optimised);
const size = writeGlb(OUT);
const verts = parts.reduce((a, p) => a + p.positions.length / 3, 0);
const tris = parts.reduce((a, p) => a + p.indices.length / 3, 0);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${(size / 1024).toFixed(0)} KB, ${verts} verts, ${tris} tris, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
