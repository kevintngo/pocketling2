import { parentPort, workerData } from 'node:worker_threads';
import { MeshoptSimplifier } from 'meshoptimizer';
import { charmById, unionSDF, hangPoint } from './shapes.mjs';
import { surfaceNets, project, normals } from './mesher.mjs';

await MeshoptSimplifier.ready;
const job = workerData;
const def = charmById(job.charm);
const scene = unionSDF(def);
const t0 = performance.now();


function meshPart() {
  const part = def.parts.find((p) => p.name === job.part);
  const occD = unionSDF({ ...def, parts: def.parts.filter((p) => p === part || p.occlude !== false) });
  const f = part.f;
  const others = def.parts.filter((p) => p !== part);
  const otherD = (x, y, z) => {
    let d = 1e9;
    for (const o of others) {
      const b = o.bbox;
      if (x < b[0] - 0.01 || x > b[3] + 0.01 || y < b[1] - 0.01 || y > b[4] + 0.01 || z < b[2] - 0.01 || z > b[5] + 0.01) continue;
      d = Math.min(d, o.f(x, y, z));
    }
    return d;
  };
  const h = part.h;
  const net = surfaceNets(f, part.bbox, h);
  project(f, net.positions, h, 4);
  let P = net.positions;
  let N = normals(f, P, h);
  let I = net.indices;
  const rawTris = I.length / 3;

  let agree = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    agree += (uy * vz - uz * vy) * N[a] + (uz * vx - ux * vz) * N[a + 1] + (ux * vy - uy * vx) * N[a + 2] > 0 ? 1 : -1;
  }
  if (agree < 0) for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }

  const nv0 = P.length / 3;
  const hidden = new Uint8Array(nv0);
  for (let v = 0; v < nv0; v++) hidden[v] = otherD(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) < -0.004 ? 1 : 0;
  const keep = [];
  for (let t = 0; t < I.length; t += 3) if (!(hidden[I[t]] && hidden[I[t + 1]] && hidden[I[t + 2]])) keep.push(I[t], I[t + 1], I[t + 2]);
  I = new Uint32Array(keep);
  const culled = rawTris - I.length / 3;

  const varying = !!part.paint;
  const stride = varying ? 8 : 5;
  const attrs = new Float32Array(nv0 * stride);
  const e = 0.006;
  for (let v = 0; v < nv0; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    const lap = (f(px + e, py, pz) + f(px - e, py, pz) + f(px, py + e, pz) + f(px, py - e, pz) + f(px, py, pz + e) + f(px, py, pz - e) - 6 * f(px, py, pz)) / (e * e);
    attrs[v * stride] = N[v * 3]; attrs[v * stride + 1] = N[v * 3 + 1]; attrs[v * stride + 2] = N[v * 3 + 2];
    attrs[v * stride + 3] = Math.max(-120, Math.min(120, lap)) / 120;
    let crev = 0;
    for (const t of [0.006, 0.016, 0.04]) crev += Math.max(0, t - scene(px + N[v * 3] * t, py + N[v * 3 + 1] * t, pz + N[v * 3 + 2] * t)) / t / 3;
    attrs[v * stride + 4] = Math.min(1, crev);
    if (varying) {
      const c = part.paint(px, py, pz);
      attrs[v * stride + 5] = c[0]; attrs[v * stride + 6] = c[1]; attrs[v * stride + 7] = c[2];
    }
  }
  const lock = new Uint8Array(nv0);
  let locked = 0;
  const lockCurv = part.sharp ? 160 : 1e9;
  for (let v = 0; v < nv0; v++) if (Math.abs(attrs[v * stride + 3]) * 120 > lockCurv && attrs[v * stride + 4] < 0.5) { lock[v] = 1; locked++; }
  const weights = [0.025, 0.025, 0.025, 0.004, 0.02];
  if (varying) { const cw = 0.25 * (part.colorWeight ?? 1); weights.push(cw, cw, cw); }
  const error = part.error ?? job.error;
  const [simp] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, attrs, stride, weights, lock, 0, error, ['ErrorAbsolute']);
  I = simp;
  const [remap, unique] = MeshoptSimplifier.compactMesh(I);
  const P2 = new Float32Array(unique * 3);
  for (let v = 0; v < remap.length; v++) {
    const r = remap[v];
    if (r === 0xffffffff) continue;
    P2[r * 3] = P[v * 3]; P2[r * 3 + 1] = P[v * 3 + 1]; P2[r * 3 + 2] = P[v * 3 + 2];
  }
  P = P2;
  project(f, P, h, 3);
  N = normals(f, P, h);

  const bake = new Uint8Array(unique * 4);
  const paint = new Uint8Array(unique * 4);
  const DIRS = hemisphere(32);
  const CONE = 0.38;
  let flat = 0;
  for (const d of DIRS) flat += Math.min(1, d[2] / CONE);
  flat /= DIRS.length;
  const tx = [0, 0, 0], ty = [0, 0, 0];
  const base = part.color ?? [1, 1, 1];
  const param = part.param ?? (part.kind === "gloss" ? 0.35 : 0.5);
  for (let v = 0; v < unique; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    frame(nx, ny, nz, tx, ty);
    let vis = 0;
    for (const d of DIRS) {
      const dx = tx[0] * d[0] + ty[0] * d[1] + nx * d[2];
      const dy = tx[1] * d[0] + ty[1] * d[1] + ny * d[2];
      const dz = tx[2] * d[0] + ty[2] * d[1] + nz * d[2];
      let t = 0.006, occ = 1;
      for (let s = 0; s < 22 && t < 1.0; s++) {
        const dd = occD(px + dx * t + nx * 0.0015, py + dy * t + ny * 0.0015, pz + dz * t + nz * 0.0015);
        occ = Math.min(occ, dd / (t * CONE));
        if (occ <= 0) break;
        t += Math.max(dd * 0.85, 0.004);
      }
      vis += Math.max(0, Math.min(1, occ));
    }
    vis = Math.min(1, vis / DIRS.length / flat);
    let cav = 0;
    for (const [t, w] of [[0.004, 0.4], [0.009, 0.3], [0.02, 0.2], [0.04, 0.1]]) {
      const dd = occD(px + nx * t, py + ny * t, pz + nz * t);
      cav += (w * Math.max(0, t - dd)) / t;
    }
    const f0 = f(px, py, pz);
    const lap = (f(px + e, py, pz) + f(px - e, py, pz) + f(px, py + e, pz) + f(px, py - e, pz) + f(px, py, pz + e) + f(px, py, pz - e) - 6 * f0) / (e * e);
    let thick = 0;
    if (part.thick === 'z') {
      for (const sz of [-1, 1]) {
        let t = 0.002;
        for (let s = 0; s < 200 && t < 1.6; s++) {
          const dd = f(px, py, pz + sz * t);
          if (dd > 0 && t > 0.01) break;
          t += Math.max(Math.abs(dd) * 0.8, 0.002);
        }
        thick = Math.max(thick, Math.min(t, 1.6));
      }
    } else for (const d of THICK_DIRS) {
      const dx = -(tx[0] * d[0] + ty[0] * d[1] + nx * d[2]);
      const dy = -(tx[1] * d[0] + ty[1] * d[1] + ny * d[2]);
      const dz = -(tx[2] * d[0] + ty[2] * d[1] + nz * d[2]);
      let t = 0.003;
      for (let s = 0; s < 80 && t < 1.6; s++) {
        const dd = f(px + dx * t, py + dy * t, pz + dz * t);
        if (dd > 0) break;
        t += Math.max(-dd * 0.9, 0.003);
      }
      thick += Math.min(t, 1.6) * d[3];
    }
    bake[v * 4] = Math.round(255 * vis);
    bake[v * 4 + 1] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + lap / 240)));
    bake[v * 4 + 2] = Math.round(255 * Math.max(0, Math.min(1, 1 - cav)));
    bake[v * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, thick / 1.6)));
    const c = part.paint ? part.paint(px, py, pz) : base;
    paint[v * 4] = Math.round(255 * clamp01(c[0]));
    paint[v * 4 + 1] = Math.round(255 * clamp01(c[1]));
    paint[v * 4 + 2] = Math.round(255 * clamp01(c[2]));
    paint[v * 4 + 3] = Math.round(255 * clamp01(param));
  }
  return {
    type: 'part', charm: def.id, part: part.name, kind: part.kind, positions: P, normals: N, bake, paint, indices: I,
    stats: { rawTris, culled, locked, tris: I.length / 3, verts: unique, ms: Math.round(performance.now() - t0) },
  };
}

function props() {
  const g = 0.02;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of def.parts) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.bbox[c]); hi[c] = Math.max(hi[c], p.bbox[c + 3]); }
  let m = 0, cx = 0, cy = 0, cz = 0;
  const inside = [];
  const surf = [];
  for (let z = lo[2]; z <= hi[2]; z += g)
    for (let y = lo[1]; y <= hi[1]; y += g)
      for (let x = lo[0]; x <= hi[0]; x += g) {
        const d = scene(x, y, z);
        if (Math.abs(d) < g * 0.75) surf.push([x, y, z]);
        if (d >= 0) continue;
        let best = 1e9, rho = 1;
        for (const p of def.parts) { const v = p.f(x, y, z); if (v < best) { best = v; rho = p.density; } }
        const w = rho * g * g * g;
        m += w; cx += x * w; cy += y * w; cz += z * w;
        inside.push([x, y, z, -d, w]);
      }
  cx /= m; cy /= m; cz /= m;
  const H = hangPoint(def);
  const ax = H[0] - cx, ay = H[1] - cy, az = H[2] - cz;
  const al = Math.hypot(ax, ay, az);
  const u = [ax / al, ay / al, az / al];
  let Iu = 0, Ip = 0;
  for (const [x, y, z, , w] of inside) {
    const rx = x - cx, ry = y - cy, rz = z - cz;
    const along = rx * u[0] + ry * u[1] + rz * u[2];
    const r2 = rx * rx + ry * ry + rz * rz;
    Iu += w * (r2 - along * along);
    Ip += w * (r2 - 0.5 * (r2 - along * along));
  }
  const gyrTwist = Math.sqrt(Iu / m), gyrSwing = Math.sqrt(Ip / m);

  const need = surf.filter((s) => s[1] < H[1] - 0.12);
  const sStride = Math.max(1, Math.ceil(need.length / 1800));
  const S = need.filter((_, i) => i % sStride === 0);
  const deep = inside.filter((p) => p[3] > 0.035);
  const cStride = Math.max(1, Math.ceil(deep.length / 1800));
  const cand = deep.filter((_, i) => i % cStride === 0);
  const covered = new Uint8Array(S.length);
  const spheres = [];
  const TOL = 0.035;
  const margins = [0.015, 0.045, 0.085];
  for (let it = 0; it < 22; it++) {
    let best = -1, bestScore = 0, bestR = 0;
    for (let ci = 0; ci < cand.length; ci++) {
      const c = cand[ci];
      for (const mg of margins) {
        const r = c[3] + mg, r2 = (r + TOL) * (r + TOL);
        let n = 0;
        for (let si = 0; si < S.length; si++) {
          if (covered[si]) continue;
          const s = S[si];
          const dx = s[0] - c[0], dy = s[1] - c[1], dz = s[2] - c[2];
          if (dx * dx + dy * dy + dz * dz <= r2) n++;
        }
        const score = n * (1 - mg * 3);
        if (score > bestScore) { bestScore = score; best = ci; bestR = r; }
      }
    }
    if (best < 0 || bestScore < S.length * 0.003) break;
    const c = cand[best];
    spheres.push([c[0], c[1], c[2], bestR]);
    for (let si = 0; si < S.length; si++) {
      const s = S[si];
      const dx = s[0] - c[0], dy = s[1] - c[1], dz = s[2] - c[2];
      if (dx * dx + dy * dy + dz * dz <= (bestR + TOL) * (bestR + TOL)) covered[si] = 1;
    }
  }
  const cov = covered.reduce((a, b) => a + b, 0) / Math.max(1, S.length);
  let bound = 0;
  for (const s of surf) bound = Math.max(bound, Math.hypot(s[0] - cx, s[1] - cy, s[2] - cz));
  for (const s of spheres) bound = Math.max(bound, Math.hypot(s[0] - cx, s[1] - cy, s[2] - cz) + s[3]);
  return {
    type: 'props', charm: def.id,
    props: {
      mass: m, com: [cx, cy, cz], hang: H, gyrTwist, gyrSwing, bound,
      colliders: spheres.map((s) => s.map((v) => Math.round(v * 1e4) / 1e4)),
      coverage: cov, extent: [lo, hi],
    },
    stats: { ms: Math.round(performance.now() - t0) },
  };
}

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

function hemisphere(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const r = Math.sqrt(u), a = i * 2.399963;
    out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]);
  }
  return out;
}
const THICK_DIRS = (() => {
  const out = [[0, 0, 1, 0.4]];
  const s = Math.sin(0.45), c = Math.cos(0.45);
  for (let k = 0; k < 4; k++) out.push([s * Math.cos(k * Math.PI / 2), s * Math.sin(k * Math.PI / 2), c, 0.15]);
  return out;
})();
function frame(nx, ny, nz, t, b) {
  const s = nz >= 0 ? 1 : -1;
  const a = -1 / (s + nz), c = nx * ny * a;
  t[0] = 1 + s * nx * nx * a; t[1] = s * c; t[2] = -s * nx;
  b[0] = c; b[1] = s + ny * ny * a; b[2] = -ny;
}

if (job.type === 'part') parentPort.postMessage(meshPart());
else parentPort.postMessage(props());
