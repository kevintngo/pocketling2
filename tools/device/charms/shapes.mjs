// The twelve charms as signed-distance parts, in centimetres. Front faces +Z, up is +Y,
// and every charm has a loop in the XY plane at its top for the jump ring.
import {
  abs, sqrt, min, max, pow, cos, sin, atan2, acos, PI, exp, TAU, clamp, mix, smoothstep, deg,
  smin, smax, interRound, subRound, len2, len3, sphere, ellipsoid, capsule, torusZ, slab, roundBox,
  roundCone, circle2, roundRect2, vesica2, heart2, rng, gradient, surfaceAlong, tangentFrame, layer,
  srgb, mixc, vnoise, unionRound,
} from './sdf.mjs';

const RESIN = 1.18, ACRYLIC = 1.19, VINYL = 1.25, ALLOY = 6.6, ENAMEL = 2.4, BRASS = 8.5, STEEL = 7.9;

const loopD = (L, x, y, z) => torusZ(x - L.x, y - L.y, z, L.R, L.r);

function strawberry() {
  const L = { x: 0, y: 1.05, R: 0.115, r: 0.048 };
  const tipY = -0.8;
  const core = (x, y, z) => {
    const a = roundCone(x, y - tipY, z * 1.04, 0.21, 0.75, 0.86);
    const b = ellipsoid(x, y + 0.02, z, 0.77, 0.86, 0.74);
    let d = mix(a, b, 0.42);
    d = smax(d, y - 0.72, 0.3);
    d += 0.045 * exp(-(x * x + z * z) / 0.05) * smoothstep(0.35, 0.72, y);
    return d;
  };
  const R = rng(7);
  const seeds = [];
  for (let i = 0; i < 4000 && seeds.length < 80; i++) {
    const u = R() * 2 - 1, a = R() * TAU, s = sqrt(1 - u * u);
    const hit = surfaceAlong(core, 0, -0.08, 0, s * cos(a), u, s * sin(a));
    if (!hit) continue;
    const [px, py, pz] = hit.p;
    if (py > 0.42 - 0.12 * smoothstep(0.3, 0.7, len2(px, pz))) continue;
    if (py < -0.93) continue;
    let ok = true;
    for (const q of seeds) if (len3(q.c[0] - px, q.c[1] - py, q.c[2] - pz) < 0.255) { ok = false; break; }
    if (!ok) continue;
    const fr = tangentFrame(hit.n, [0, -1, 0]);
    seeds.push({ c: hit.p, ...fr });
  }
  const local = (s, x, y, z) => {
    const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
    return [dx * s.t[0] + dy * s.t[1] + dz * s.t[2], dx * s.b[0] + dy * s.b[1] + dz * s.b[2], dx * s.n[0] + dy * s.n[1] + dz * s.n[2]];
  };
  const dimples = (x, y, z) => {
    let d = 1e9;
    for (const s of seeds) {
      const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
      const r2 = dx * dx + dy * dy + dz * dz;
      if (r2 > 0.012) { d = min(d, sqrt(r2) - 0.07); continue; }
      const [u, v, w] = local(s, x, y, z);
      const taper = 1 + 0.22 * clamp(-u / 0.06, -1, 1);
      d = min(d, ellipsoid(u, v / taper, w + 0.011, 0.062, 0.038, 0.033));
    }
    return d;
  };
  const body = (x, y, z) => subRound(core(x, y, z), dimples(x, y, z), 0.01);
  const seedD = (x, y, z) => {
    let d = 1e9;
    for (const s of seeds) {
      const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
      const r2 = dx * dx + dy * dy + dz * dz;
      if (r2 > 0.008) { d = min(d, sqrt(r2) - 0.05); continue; }
      const [u, v, w] = local(s, x, y, z);
      const taper = 1 + 0.25 * clamp(-u / 0.05, -1, 1);
      d = min(d, ellipsoid(u + 0.004, v / taper, w + 0.019, 0.043, 0.026, 0.022));
    }
    return d;
  };
  const sepals = [];
  const RS = rng(11);
  for (let k = 0; k < 6; k++) sepals.push({ a: deg(k * 60 + 18) + (RS() - 0.5) * 0.22, len: 0.6 + RS() * 0.1, w: 0.17 + RS() * 0.03 });
  const cap = (x, y, z) => {
    if (y < 0.15) return 0.15 - y + 0.05;
    let reg = circle2(x, z, 0.2), lat = 1;
    for (const s of sepals) {
      const ca = cos(s.a), sa = sin(s.a);
      const a = x * ca + z * sa, b = -x * sa + z * ca;
      const half = s.len / 2, rr = (half * half + s.w * s.w) / (2 * s.w), dd = rr - s.w;
      const v = vesica2(b, a - half - 0.06, rr, dd);
      if (v < reg + 0.05 && abs(b) < abs(lat)) lat = b * (a > 0.12 ? 1 : 3);
      reg = smin(reg, v, 0.07);
    }
    const rho = len2(x, z);
    const lift = 0.05 * smoothstep(0.3, 0.7, rho);
    const t = mix(0.085, 0.034, smoothstep(0.1, 0.62, rho)) - 0.014 * exp(-(lat * lat) / 0.0012) * smoothstep(0.12, 0.3, rho);
    const sh = layer(core(x, y, z), lift - 0.035, lift + t);
    let d = interRound(sh, reg, 0.016);
    d = max(d, 0.2 - y);
    const stem = capsule(x, y, z, 0, 0.66, 0, 0.01, 0.93, 0, 0.068);
    d = smin(d, stem, 0.06);
    d = smin(d, loopD(L, x, y, z), 0.035);
    return d;
  };
  const red0 = srgb('#E2302B'), red1 = srgb('#B9141D'), red2 = srgb('#E8462E');
  const g0 = srgb('#2F7D2C'), g1 = srgb('#5BAE45');
  return {
    id: 'strawberry', loop: L,
    parts: [
      { name: 'body', kind: 'gloss', f: body, bbox: [-0.82, -1.04, -0.8, 0.82, 0.8, 0.8], h: 0.0075, error: 0.002, density: RESIN,
        paint: (x, y, z) => mixc(mixc(red1, red0, smoothstep(-0.95, 0.1, y)), red2, smoothstep(0.35, 0.75, y) * 0.5) },
      { name: 'seeds', kind: 'gloss', f: seedD, bbox: [-0.82, -1.04, -0.8, 0.82, 0.6, 0.8], h: 0.0042, error: 0.0035, density: RESIN, color: srgb('#F4DC8E'), param: 0.35, occlude: false },
      { name: 'cap', kind: 'gloss', f: cap, bbox: [-0.8, 0.15, -0.8, 0.8, 1.22, 0.8], h: 0.006, error: 0.0035, density: RESIN,
        paint: (x, y, z) => mixc(g0, g1, smoothstep(0.12, 0.62, len2(x, z)) * smoothstep(1.0, 0.85, y)) },
    ],
  };
}

function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let sv;
    for (;;) {
      const r = v[k];
      sv = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r);
      if (sv <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
    }
    if (k === 0 && sv <= z[0]) { v[0] = q; z[0] = -1e20; z[1] = 1e20; continue; }
    k++; v[k] = q; z[k] = sv; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    d[q] = (q - r) * (q - r) + f[r];
  }
}

function edt2(mask, nx, ny) {
  const INF = 1e20, out = new Float64Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) out[i] = mask[i] ? 0 : INF;
  const n = Math.max(nx, ny), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < ny; y++) f[y] = out[y * nx + x];
    edt1(f, ny, d, v, z);
    for (let y = 0; y < ny; y++) out[y * nx + x] = d[y];
  }
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) f[x] = out[y * nx + x];
    edt1(f, nx, d, v, z);
    for (let x = 0; x < nx; x++) out[y * nx + x] = sqrt(d[x]);
  }
  return out;
}

function grid2(x0, y0, cell, nx, ny, data) {
  const at = (i, j) => data[clamp(j, 0, ny - 1) * nx + clamp(i, 0, nx - 1)];
  return {
    linear(x, y) {
      const fx = (x - x0) / cell, fy = (y - y0) / cell;
      const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
      return mix(mix(at(i, j), at(i + 1, j), tx), mix(at(i, j + 1), at(i + 1, j + 1), tx), ty);
    },
    cubic(x, y) {
      const fx = (x - x0) / cell, fy = (y - y0) / cell;
      const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
      const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
      const row = (jj) => cr(at(i - 1, jj), at(i, jj), at(i + 1, jj), at(i + 2, jj), tx);
      return cr(row(j - 1), row(j), row(j + 1), row(j + 2), ty);
    },
  };
}

function heart() {
  const L = { x: 0, y: 0.6, R: 0.125, r: 0.052 };
  const B = { x: 0.42, y: 0.22, r: 0.48 }, A = { x: 0, y: -0.78, r: 0.12 };
  const lobe = (sx, x, y) => {
    const bx = B.x * sx - A.x, by = B.y - A.y, h = len2(bx, by);
    const ux = bx / h, uy = by / h;
    const px = x - A.x, py = y - A.y;
    const qy = px * ux + py * uy, qx = abs(-px * uy + py * ux);
    const b = (A.r - B.r) / h, a = sqrt(1 - b * b);
    const k = -b * qx + a * qy;
    if (k < 0) return len2(qx, qy) - A.r;
    if (k > a * h) return len2(qx, qy - h) - B.r;
    return qx * a + qy * b - A.r;
  };
  const outline = (x, y) => smin(lobe(-1, x, y), lobe(1, x, y), 0.07);
  const RIM = 0.15, PUFF = 1.27;
  let sdf = null, dome = null, domeMax = 1;
  const init = () => {
    const X0 = -1.1, Y0 = -1.06, C = 0.004, NX = Math.ceil(2.2 / C) + 1, NY = Math.ceil(1.92 / C) + 1;
    const inMask = new Uint8Array(NX * NY), outMask = new Uint8Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const o = outline(X0 + i * C, Y0 + j * C) < 0;
      inMask[j * NX + i] = o ? 1 : 0;
      outMask[j * NX + i] = o ? 0 : 1;
    }
    const din = edt2(outMask, NX, NY), dout = edt2(inMask, NX, NY);
    let sd = new Float64Array(NX * NY);
    for (let k = 0; k < sd.length; k++) sd[k] = (max(0, dout[k] - 0.5) - max(0, din[k] - 0.5)) * C;
    const SIG = 4, KR = 12, ker = [];
    let ks = 0;
    for (let t = -KR; t <= KR; t++) { const w = exp(-(t * t) / (2 * SIG * SIG)); ker.push(w); ks += w; }
    for (let t = 0; t < ker.length; t++) ker[t] /= ks;
    const tmp = new Float64Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      let acc = 0;
      for (let t = -KR; t <= KR; t++) acc += ker[t + KR] * sd[j * NX + clamp(i + t, 0, NX - 1)];
      tmp[j * NX + i] = acc;
    }
    const blur = new Float64Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      let acc = 0;
      for (let t = -KR; t <= KR; t++) acc += ker[t + KR] * tmp[clamp(j + t, 0, NY - 1) * NX + i];
      blur[j * NX + i] = acc;
    }
    sdf = grid2(X0, Y0, C, NX, NY, blur);
    const G = 0.01, MX = Math.ceil(2.2 / G) + 1, MY = Math.ceil(1.92 / G) + 1;
    const core = new Uint8Array(MX * MY), u = new Float64Array(MX * MY);
    for (let j = 0; j < MY; j++) for (let i = 0; i < MX; i++) core[j * MX + i] = sdf.linear(X0 + i * G, Y0 + j * G) < 0 ? 1 : 0;
    const w = 2 / (1 + sin(PI / max(MX, MY))), h2 = G * G;
    for (let it = 0; it < 1200; it++) {
      for (let j = 1; j < MY - 1; j++) for (let i = 1; i < MX - 1; i++) {
        const k = j * MX + i;
        if (!core[k]) continue;
        const g = (u[k - 1] + u[k + 1] + u[k - MX] + u[k + MX] + h2) * 0.25;
        u[k] += w * (g - u[k]);
      }
    }
    domeMax = 0;
    for (let k = 0; k < u.length; k++) domeMax = max(domeMax, u[k]);
    dome = grid2(X0, Y0, G, MX, MY, u);
  };
  const f = (x, y, z) => {
    if (!sdf) init();
    const d2 = sdf.cubic(x, y);
    const zs = 1 + PUFF * pow(clamp(dome.cubic(x, y) / domeMax, 0, 1), 0.85);
    let d = (len2(max(d2 + RIM, 0), z / zs) + min(d2 + RIM, 0) - RIM);
    if (d2 + RIM < 0) d = abs(z) / zs - RIM;
    d = smin(d, torusZ(x - L.x, y - L.y, z / 1.15, L.R, L.r), 0.06);
    return d;
  };
  return {
    id: 'heart', loop: L,
    parts: [{ name: 'heart', kind: 'acrylic', f, bbox: [-1.0, -0.95, -0.4, 1.0, 0.84, 0.4], h: 0.006, error: 0.0012, density: ACRYLIC, color: srgb('#FF7FB0'), thick: 'z' }],
  };
}

function mushroom() {
  const L = { x: 0, y: 0.93, R: 0.11, r: 0.048 };
  const capC = (x, y, z) => {
    let d = ellipsoid(x, y - 0.08, z, 0.97, 0.74, 0.97);
    d = smax(d, -0.04 - y, 0.17);
    return d;
  };
  const hollow = (x, y, z) => ellipsoid(x, y + 0.08, z, 0.7, 0.2, 0.7);
  const capBody = (x, y, z) => {
    let d = subRound(capC(x, y, z), hollow(x, y, z), 0.05);
    d = smin(d, loopD(L, x, y, z), 0.05);
    return d;
  };
  const spots = [
    [58, 4, 0.2], [30, -48, 0.14], [27, 52, 0.155], [10, -96, 0.1], [13, 100, 0.115], [74, 150, 0.12],
    [34, 172, 0.15], [40, -138, 0.13], [7, 16, 0.075], [52, -78, 0.1], [50, 88, 0.09], [8, -28, 0.06], [16, -160, 0.09],
  ].map(([el, az, r]) => ({ d: [cos(deg(el)) * sin(deg(az)), sin(deg(el)), cos(deg(el)) * cos(deg(az))], r }));
  const spotD = (x, y, z) => {
    const px = x, py = y - 0.05, pz = z;
    const pl = len3(px, py, pz) || 1;
    let reg = 1e9;
    for (const s of spots) {
      const c = clamp((px * s.d[0] + py * s.d[1] + pz * s.d[2]) / pl, -1, 1);
      reg = min(reg, (acos(c) - s.r) * 0.85);
    }
    const sh = layer(capC(x, y, z), -0.02, 0.02);
    return max(interRound(sh, reg, 0.016), -0.01 - y);
  };
  const gills = (x, y, z) => {
    const hv = hollow(x, y, z);
    const a = atan2(z, x);
    const rib = 0.5 + 0.5 * cos(a * 44);
    const rho = len2(x, z);
    const t = 0.026 + 0.018 * rib * smoothstep(0.3, 0.45, rho);
    let d = max(hv - 0.025, -hv - t);
    d = max(d, -0.035 - y);
    return d;
  };
  const stalk = (x, y, z) => {
    let d = roundCone(x, y + 0.72, z, 0.39, 0.31, 0.72);
    d = smin(d, ellipsoid(x, y + 0.72, z, 0.43, 0.33, 0.43), 0.12);
    d = smax(d, -(y + 1.02), 0.1);
    d = smax(d, y - 0.1, 0.02);
    return d;
  };
  const coral = srgb('#F2654E'), coral2 = srgb('#E25442');
  return {
    id: 'mushroom', loop: L,
    parts: [
      { name: 'cap', kind: 'gloss', f: capBody, bbox: [-1.0, -0.26, -1.0, 1.0, 1.1, 1.0], h: 0.0075, error: 0.0035, density: RESIN,
        paint: (x, y) => mixc(coral2, coral, smoothstep(-0.05, 0.6, y)) },
      { name: 'spots', kind: 'gloss', f: spotD, bbox: [-1.02, -0.06, -1.02, 1.02, 0.86, 1.02], h: 0.0045, error: 0.0035, density: RESIN, color: srgb('#F7EAD2'), occlude: false },
      { name: 'gills', kind: 'gloss', f: gills, bbox: [-0.75, -0.06, -0.75, 0.75, 0.16, 0.75], h: 0.006, error: 0.0035, density: RESIN, color: srgb('#EED9B6'), param: 0.6 },
      { name: 'stalk', kind: 'gloss', f: stalk, bbox: [-0.48, -1.06, -0.48, 0.48, 0.14, 0.48], h: 0.0075, error: 0.0035, density: RESIN,
        paint: (x, y) => mixc(srgb('#F0D7A8'), srgb('#F6E8CC'), smoothstep(-1.0, -0.35, y)) },
    ],
  };
}

function clover() {
  const S = 0.72, W = 0.017, OFF = 0.05;
  const leaves = [45, 135, 225, 315].map((a) => ({ c: cos(deg(a - 90)), s: sin(deg(a - 90)) }));
  const leaf = (k, x, y) => {
    const l = leaves[k];
    const u = x * l.c + y * l.s, v = -x * l.s + y * l.c;
    let d = heart2(u / S, (v - OFF) / S) * S;
    const wedge = max((u - v) * Math.SQRT1_2, (-u - v) * Math.SQRT1_2);
    return { d, wedge };
  };
  const cells = (x, y) => {
    let best = 1e9;
    for (let k = 0; k < 4; k++) {
      const { d, wedge } = leaf(k, x, y);
      best = min(best, max(d + W, wedge + W));
    }
    return best;
  };
  const stemD2 = (x, y) => {
    let d = 1e9;
    const P = [[0, -0.15], [0.03, -0.55], [0.16, -0.86], [0.34, -1.05]];
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, ay] = P[i], [bx, by] = P[i + 1];
      const dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
      const r = mix(0.088, 0.058, (i + t) / (P.length - 1));
      d = min(d, len2(x - ax - dx * t, y - ay - dy * t) - r);
    }
    return d;
  };
  const outline = (x, y) => {
    let d = 1e9;
    for (let k = 0; k < 4; k++) d = smin(d, leaf(k, x, y).d, 0.09);
    d = smin(d, circle2(x, y, 0.16), 0.05);
    return d - 0.058;
  };
  let crotch = 0.2;
  for (let y = 1.2; y > 0; y -= 0.002) if (outline(0, y) < 0) { crotch = y; break; }
  const L = { x: 0, y: crotch + 0.27, R: 0.105, r: 0.042 };
  const ZT = 0.105, ZF = -0.01;
  const gold = (x, y, z) => {
    let o = smin(outline(x, y), stemD2(x, y), 0.06);
    o = smin(o, roundRect2(x, y - (crotch + 0.06), 0.07, 0.12, 0.06), 0.05);
    let d = slab(o, z, ZT, 0.045);
    d = subRound(d, max(cells(x, y), ZF - z), 0.014);
    return smin(d, loopD(L, x, y, z), 0.03);
  };
  const enamel = (x, y, z) => {
    const c = cells(x, y);
    const inset = -c;
    const ze = ZT - 0.008 + 0.062 * pow(smoothstep(0.0, 0.22, inset), 0.7);
    let d = max(c - 0.012, z - ze);
    d = max(d, ZF - 0.012 - z);
    return d;
  };
  return {
    id: 'clover', loop: L,
    parts: [
      { name: 'rim', kind: 'gold', f: gold, bbox: [-1.0, -1.15, -0.13, 1.0, L.y + 0.18, 0.13], h: 0.0055, density: ALLOY, color: srgb('#F2C46A') },
      { name: 'enamel', kind: 'enamel', f: enamel, bbox: [-1.0, -1.0, -0.04, 1.0, 1.0, 0.16], h: 0.0055, density: ENAMEL,
        paint: (x, y) => mixc(srgb('#146A2C'), srgb('#1F8238'), 0.5 + 0.5 * Math.tanh((x + y) * 0.6)) },
    ],
  };
}

function gem() {
  const SX = 0.74, SY = 0.88, g = 0.028;
  const planes = [];
  const push = (nx, ny, nz, px, py, pz) => { const l = len3(nx, ny, nz); nx /= l; ny /= l; nz /= l; planes.push([nx, ny, nz, nx * px + ny * py + nz * pz]); };
  const ell = (a, k) => [SX * k * cos(a), SY * k * sin(a)];
  const en = (a) => { const x = cos(a) / SX, y = sin(a) / SY, l = len2(x, y); return [x / l, y / l]; };
  const facet = (a, theta, up, k, z) => {
    const [mx, my] = en(a), [px, py] = ell(a, k);
    push(sin(theta) * mx, sin(theta) * my, up ? cos(theta) : -cos(theta), px, py, z);
  };
  const crown = deg(36), table = 0.5;
  const tz = g + (1 - table) * 0.8 * Math.tan(crown);
  push(0, 0, 1, 0, 0, tz);
  for (let k = 0; k < 8; k++) {
    const a = deg(k * 45 + 22.5);
    facet(a, crown, true, 1, g);
    facet(a + deg(22.5), deg(21), true, table + 0.08, tz - 0.012);
    facet(a, deg(41), false, 1, -g);
    for (const s of [-1, 1]) facet(a + s * deg(13), deg(44), false, 1, -g);
  }
  for (let k = 0; k < 16; k++) { const a = deg(k * 22.5 + 11.25); const [mx, my] = en(a), [px, py] = ell(a, 1); push(mx, my, 0, px, py, 0); }
  const P = planes;
  const stone = (x, y, z) => {
    let d = -1e9;
    for (const p of P) d = smax(d, p[0] * x + p[1] * y + p[2] * z - p[3], 0.009);
    return d;
  };
  let top = 0;
  for (let y = 1.2; y > 0; y -= 0.001) if (stone(0, y, 0) < 0) { top = y; break; }
  const L = { x: 0, y: top + 0.2, R: 0.1, r: 0.036 };
  const cap = (x, y, z) => {
    let d = capsule(x, y, z, 0, top - 0.09, 0, 0, top + 0.07, 0, 0.038);
    d = smin(d, max(len2(x, z) - 0.075, abs(y - top + 0.005) - 0.032) - 0.012, 0.02);
    d = smin(d, loopD(L, x, y, z), 0.025);
    return d;
  };
  return {
    id: 'gem', loop: L, planes: P.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)),
    parts: [
      { name: 'stone', kind: 'gem', f: stone, bbox: [-0.78, -0.92, -0.95, 0.78, 0.92, 0.5], h: 0.0055, density: RESIN, color: srgb('#C9F2DF'), sharp: true },
      { name: 'bail', kind: 'steel', f: cap, bbox: [-0.2, top - 0.15, -0.2, 0.2, L.y + 0.16, 0.2], h: 0.0035, density: STEEL, color: srgb('#D4D6D9') },
    ],
  };
}

function dice() {
  const HB = 0.78, RB = 0.21, O = 0.4;
  const faces = [
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], k: 5 },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], k: 2 },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], k: 4 },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], k: 3 },
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], k: 6 },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], k: 1 },
  ];
  const lay = { 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    5: [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
  const pips = [];
  for (const f of faces) for (const [a, b] of lay[f.k]) {
    const rho = f.k === 1 ? 0.19 : 0.118, dep = f.k === 1 ? 0.06 : 0.048;
    const Rs = (rho * rho + dep * dep) / (2 * dep);
    const c = [0, 1, 2].map((i) => f.n[i] * (HB + Rs - dep) + (f.u[i] * a + f.v[i] * b) * O);
    pips.push({ c, Rs, n: f.n });
  }
  const L = { x: 0, y: HB + 0.135, R: 0.11, r: 0.05 };
  const cube = (x, y, z) => roundBox(x, y, z, HB, HB, HB, RB);
  const holes = (x, y, z) => {
    let d = 1e9;
    for (const p of pips) d = min(d, len3(x - p.c[0], y - p.c[1], z - p.c[2]) - p.Rs);
    return d;
  };
  const body = (x, y, z) => smin(subRound(cube(x, y, z), holes(x, y, z), 0.014), loopD(L, x, y, z), 0.05);
  const paint = (x, y, z) => {
    let d = 1e9;
    for (const p of pips) {
      const s = len3(x - p.c[0], y - p.c[1], z - p.c[2]) - p.Rs - 0.005;
      const pl = x * p.n[0] + y * p.n[1] + z * p.n[2] - (HB - 0.011);
      d = min(d, smax(s, pl, 0.006));
    }
    return d;
  };
  return {
    id: 'dice', loop: L,
    parts: [
      { name: 'cube', kind: 'gloss', f: body, bbox: [-0.82, -0.82, -0.82, 0.82, L.y + 0.18, 0.82], h: 0.0075, density: RESIN, color: srgb('#F6F2EA'), param: 0.15 },
      { name: 'pips', kind: 'gloss', f: paint, bbox: [-0.82, -0.82, -0.82, 0.82, 0.82, 0.82], h: 0.0045, density: RESIN, color: srgb('#F25A45'), occlude: false },
    ],
  };
}

function key() {
  const SC = 0.92;
  const BC = [0, 0.56];
  const lobes = [90, 210, 330].map((a) => [BC[0] + cos(deg(a)) * 0.25, BC[1] + sin(deg(a)) * 0.25]);
  const bow2 = (x, y) => {
    let d = circle2(x - BC[0], y - BC[1], 0.24);
    for (const [cx, cy] of lobes) d = smin(d, circle2(x - cx, y - cy, 0.26), 0.1);
    return d;
  };
  const holes2 = (x, y) => {
    let d = 1e9;
    for (const [cx, cy] of lobes) d = min(d, circle2(x - (cx - BC[0]) * 1.08 - BC[0], y - (cy - BC[1]) * 1.08 - BC[1], 0.105));
    return d;
  };
  const bit2 = (x, y) => {
    let d = roundRect2(x - 0.24, y + 0.8, 0.2, 0.22, 0.025);
    d = max(d, -roundRect2(x - 0.4, y + 0.8, 0.1, 0.045, 0.02));
    d = max(d, -roundRect2(x - 0.43, y + 0.66, 0.08, 0.03, 0.015));
    d = max(d, -roundRect2(x - 0.38, y + 0.96, 0.05, 0.05, 0.015));
    return d;
  };
  const Ly = 1.1 + 0.03;
  const L0 = { x: 0, y: Ly, R: 0.1, r: 0.04 };
  const f0 = (x, y, z) => {
    let bow = slab(bow2(x, y), z, 0.1, 0.05);
    bow = subRound(bow, max(holes2(x, y), abs(z) - 0.3), 0.035);
    const rimBead = slab(abs(bow2(x, y) + 0.05) - 0.022, z, 0.118, 0.02);
    bow = smin(bow, max(rimBead, bow2(x, y)), 0.01);
    const neck = capsule(x, y, z, 0, 0.34, 0, 0, 0.12, 0, 0.1);
    const collar1 = len2(len2(x, z) - 0.11, y - 0.2) - 0.05;
    const collar2 = len2(len2(x, z) - 0.1, y - 0.06) - 0.036;
    const shaft = capsule(x, y, z, 0, 0.2, 0, 0, -1.02, 0, 0.088);
    const tip = len2(len2(x, z) - 0.075, y + 1.0) - 0.035;
    const bit = slab(bit2(x, y), z, 0.072, 0.028);
    let d = smin(bow, neck, 0.05);
    d = smin(d, collar1, 0.025);
    d = smin(d, collar2, 0.02);
    d = smin(d, shaft, 0.03);
    d = smin(d, tip, 0.015);
    d = smin(d, bit, 0.035);
    d = smin(d, loopD(L0, x, y, z), 0.03);
    return d;
  };
  const f = (x, y, z) => f0(x / SC, y / SC, z / SC) * SC;
  const L = { x: 0, y: Ly * SC, R: 0.1 * SC, r: 0.04 * SC };
  return {
    id: 'key', loop: L,
    parts: [{ name: 'key', kind: 'brass', f, bbox: [-0.55 * SC, -1.1 * SC, -0.16, 0.55 * SC, (Ly + 0.17) * SC, 0.16], h: 0.005, density: BRASS, color: srgb('#A8823A') }],
  };
}

function donut() {
  const R0 = 0.57, RA = 0.37, RZ = 0.31;
  const L = { x: 0, y: R0 + RA + 0.1, R: 0.11, r: 0.05 };
  const tube = (x, y, z) => {
    const q = len2(x, y) - R0;
    return ellipsoid(q, z, 0, RA, RZ, 1);
  };
  const dough = (x, y, z) => {
    let d = tube(x, y, z);
    d += 0.007 * vnoise(x * 9, y * 9, z * 9) + 0.003 * vnoise(x * 23 + 4, y * 23, z * 23);
    d = smin(d, loopD(L, x, y, z), 0.04);
    return d;
  };
  const RD = rng(23);
  const drips = [];
  for (let i = 0; i < 7; i++) {
    const a = deg(-90 + (i + 0.5) * (360 / 7) + (RD() - 0.5) * 22);
    if (abs(a - deg(90)) < deg(26)) continue;
    drips.push({ a, w: deg(13 + RD() * 9), l: deg(12 + RD() * 20) });
  }
  const innerDrips = [];
  for (let i = 0; i < 5; i++) innerDrips.push({ a: deg(i * 72 + 20 + RD() * 30), w: deg(14 + RD() * 8), l: deg(6 + RD() * 10) });
  const edgeLo = (phi) => {
    let e = deg(46) + deg(5) * sin(3 * phi + 1.3) + deg(3) * sin(5 * phi + 0.4);
    for (const d of drips) {
      let da = abs(phi - d.a); if (da > PI) da = TAU - da;
      const s = clamp(1 - (da / d.w) ** 2, 0, 1);
      e -= d.l * pow(s, 0.6);
    }
    return e;
  };
  const edgeHi = (phi) => {
    let e = deg(132);
    for (const d of innerDrips) {
      let da = abs(phi - d.a); if (da > PI) da = TAU - da;
      const s = clamp(1 - (da / d.w) ** 2, 0, 1);
      e += d.l * pow(s, 0.5);
    }
    return e;
  };
  const icing = (x, y, z) => {
    const rho = len2(x, y);
    const q = rho - R0;
    const th = atan2(z, q);
    const phi = atan2(y, x);
    const reg = max(edgeLo(phi) - th, th - edgeHi(phi)) * 0.34;
    const t = 0.05 + 0.018 * smoothstep(deg(40), deg(90), th) * smoothstep(deg(140), deg(90), th);
    const sh = layer(tube(x, y, z), -0.03, t);
    return interRound(sh, reg, 0.024);
  };
  const cols = ['#FFF6EA', '#FFD24A', '#5BA8F2', '#B48CF0', '#69D3AE', '#FF9852', '#FFF6EA', '#5BA8F2'].map(srgb);
  const sprinkles = [];
  const RR = rng(41);
  for (let i = 0; i < 3000 && sprinkles.length < 24; i++) {
    const phi = RR() * TAU;
    const th = deg(52 + RR() * 82);
    if (abs(phi - deg(90)) < deg(16) && th < deg(80)) continue;
    const tt = 0.05 + 0.018 * smoothstep(deg(40), deg(90), th) * smoothstep(deg(140), deg(90), th);
    const rr = R0 + (0 + (RA + tt - 0.006)) * cos(th) * 1.0;
    const cx = cos(phi) * (R0 + (RA + tt - 0.006) * cos(th)), cy = sin(phi) * (R0 + (RA + tt - 0.006) * cos(th));
    const cz = (RZ + tt - 0.006) * sin(th) * 1.0;
    void rr;
    let ok = true;
    for (const s of sprinkles) if (len3(s.c[0] - cx, s.c[1] - cy, s.c[2] - cz) < 0.24) { ok = false; break; }
    if (!ok) continue;
    const n = gradient(tube, cx, cy, cz);
    const fr = tangentFrame(n, [cos(RR() * TAU), sin(RR() * TAU), RR() - 0.5]);
    const hl = 0.075 + RR() * 0.03;
    sprinkles.push({ c: [cx, cy, cz], a: fr.t, hl, col: cols[sprinkles.length % cols.length] });
  }
  const spr = (x, y, z) => {
    let d = 1e9;
    for (const s of sprinkles) {
      const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
      if (dx * dx + dy * dy + dz * dz > 0.03) { d = min(d, len3(dx, dy, dz) - 0.14); continue; }
      d = min(d, capsule(x, y, z, s.c[0] - s.a[0] * s.hl, s.c[1] - s.a[1] * s.hl, s.c[2] - s.a[2] * s.hl, s.c[0] + s.a[0] * s.hl, s.c[1] + s.a[1] * s.hl, s.c[2] + s.a[2] * s.hl, 0.031));
    }
    return d;
  };
  const sprCol = (x, y, z) => {
    let best = 1e9, col = cols[0];
    for (const s of sprinkles) { const dd = len3(x - s.c[0], y - s.c[1], z - s.c[2]); if (dd < best) { best = dd; col = s.col; } }
    return col;
  };
  const crust = srgb('#C98A45'), pale = srgb('#F0CF92'), deep = srgb('#B5762F');
  return {
    id: 'donut', loop: L,
    parts: [
      { name: 'dough', kind: 'dough', f: dough, bbox: [-0.97, -0.97, -0.34, 0.97, L.y + 0.18, 0.34], h: 0.0075, error: 0.0035, density: RESIN,
        paint: (x, y, z) => {
          const q = len2(x, y) - R0;
          const th = atan2(z, q);
          const band = exp(-((th / deg(34)) ** 2)) * 0.9 + 0.35 * exp(-(((abs(th) - PI) / deg(30)) ** 2));
          let c = mixc(crust, pale, clamp(band, 0, 1));
          c = mixc(c, deep, smoothstep(deg(-30), deg(-110), th) * 0.6);
          return c;
        } },
      { name: 'icing', kind: 'gloss', f: icing, bbox: [-1.0, -1.0, -0.2, 1.0, 1.0, 0.42], h: 0.0062, error: 0.0035, density: RESIN, color: srgb('#F38AA2') },
      { name: 'sprinkles', kind: 'gloss', f: spr, bbox: [-1.0, -1.0, -0.15, 1.0, 1.0, 0.5], h: 0.0042, error: 0.0035, density: RESIN, paint: sprCol, occlude: false },
    ],
  };
}

function rainbow() {
  const CY = -0.5, RI = 0.36, RO = 1.08, W = 0.026;
  const bandsC = ['#E8493D', '#F6C744', '#4CB56C', '#9A8CE6'].map(srgb);
  const inner = 0.41, outer = 1.03;
  const bw = (outer - inner - (bandsC.length - 1) * W) / bandsC.length;
  const bands = bandsC.map((c, i) => ({ c, r: outer - bw / 2 - i * (bw + W), col: c }));
  const L = { x: 0, y: CY + RO + 0.105, R: 0.105, r: 0.042 };
  const arch2 = (x, y) => {
    const rho = len2(x, y - CY);
    return interRound(abs(rho - (RI + RO) / 2) - (RO - RI) / 2, CY - y, 0.07);
  };
  const cell = (x, y) => {
    const rho = len2(x, y - CY);
    let d = 1e9;
    for (const b of bands) d = min(d, abs(rho - b.r) - bw / 2);
    return interRound(d, CY + 0.065 - y, 0.035);
  };
  const ZT = 0.1, ZF = -0.01;
  const gold = (x, y, z) => {
    let d = slab(arch2(x, y), z, ZT, 0.042);
    d = subRound(d, max(cell(x, y), ZF - z), 0.013);
    return smin(d, loopD(L, x, y, z), 0.03);
  };
  const enamel = (x, y, z) => {
    const c = cell(x, y);
    const ze = ZT - 0.006 + 0.026 * smoothstep(0.0, 0.055, -c);
    return max(max(c - 0.011, z - ze), ZF - 0.012 - z);
  };
  return {
    id: 'rainbow', loop: L,
    parts: [
      { name: 'rim', kind: 'gold', f: gold, bbox: [-1.12, CY - 0.05, -0.13, 1.12, L.y + 0.17, 0.13], h: 0.0055, density: ALLOY, color: srgb('#F2C46A') },
      { name: 'enamel', kind: 'enamel', f: enamel, bbox: [-1.05, CY - 0.02, -0.04, 1.05, CY + 1.05, 0.15], h: 0.0055, density: ENAMEL,
        paint: (x, y) => { const rho = len2(x, y - CY); let best = 1e9, c = bands[0].col; for (const b of bands) { const d = abs(rho - b.r); if (d < best) { best = d; c = b.col; } } return c; } },
    ],
  };
}

function duck() {
  const L = { x: -0.12, y: 1.03, R: 0.11, r: 0.048 };
  const tail = (x, y, z) => {
    const a = deg(38), c = cos(a), s = sin(a);
    const u = (x - 0.78) * c + (y - 0.02) * s, v = -(x - 0.78) * s + (y - 0.02) * c;
    return ellipsoid(u, v, z, 0.36, 0.2, 0.3);
  };
  const headD = (x, y, z) => sphere(x + 0.3, y - 0.47, z, 0.54);
  const base = (x, y, z) => {
    let d = ellipsoid(x - 0.06, y + 0.3, z, 0.93, 0.6, 0.68);
    d = smin(d, tail(x, y, z), 0.24);
    d = smax(d, -0.84 - y, 0.18);
    d = smin(d, headD(x, y, z), 0.26);
    return d;
  };
  const wing = (x, y, z) => {
    const az = abs(z);
    const u = x - 0.2, v = y + 0.22;
    const a = deg(28), c = cos(a), s = sin(a);
    const wu = u * c + v * s, wv = -u * s + v * c;
    const reg = ellipsoid(wu, wv * (1 + 0.6 * smoothstep(-0.1, 0.4, wu)), 0, 0.44, 0.22, 1);
    const sh = layer(base(x, y, z), -0.03, 0.038 * smoothstep(0.5, -0.2, wu) + 0.01);
    return max(interRound(sh, reg, 0.02), 0.25 - az);
  };
  const body = (x, y, z) => smin(smin(base(x, y, z), wing(x, y, z), 0.025), loopD(L, x, y, z), 0.05);
  const bill = (x, y, z) => {
    const u = x + 0.88, v = y - 0.36;
    let d = ellipsoid(u, v - 0.08 * (u + 0.1) * (u + 0.1), z, 0.35, 0.145, 0.28);
    d = subRound(d, max(abs(v + 0.012 + 0.04 * u) - 0.008, u + 0.04), 0.007);
    return d;
  };
  const eyeC = { x: -0.52, y: 0.66 };
  const eye = (x, y, z) => {
    const reg = ellipsoid(x - eyeC.x, y - eyeC.y, 0, 0.082, 0.108, 1);
    const sh = layer(headD(x, y, z), -0.02, 0.011);
    return max(interRound(sh, reg, 0.005), 0.15 - abs(z));
  };
  const glint = (x, y, z) => {
    const reg = len2(x - eyeC.x + 0.022, y - eyeC.y - 0.038) - 0.026;
    const sh = layer(headD(x, y, z), -0.01, 0.017);
    return max(interRound(sh, reg, 0.004), 0.15 - abs(z));
  };
  return {
    id: 'duck', loop: L,
    parts: [
      { name: 'body', kind: 'rubber', f: body, bbox: [-0.9, -0.88, -0.74, 1.08, 1.2, 0.74], h: 0.0075, density: VINYL,
        paint: (x, y) => mixc(srgb('#F9BA12'), srgb('#FFD02E'), smoothstep(-0.8, 0.3, y)) },
      { name: 'bill', kind: 'rubber', f: bill, bbox: [-1.27, 0.15, -0.31, -0.5, 0.62, 0.31], h: 0.005, density: VINYL, color: srgb('#FF8217') },
      { name: 'eyes', kind: 'gloss', f: eye, bbox: [-0.66, 0.5, -0.55, -0.38, 0.82, 0.55], h: 0.0035, density: VINYL, color: srgb('#141214'), param: 0, occlude: false },
      { name: 'glints', kind: 'gloss', f: glint, bbox: [-0.6, 0.6, -0.55, -0.45, 0.76, 0.55], h: 0.0028, density: VINYL, color: srgb('#FFFFFF'), occlude: false },
    ],
  };
}

function shell() {
  const OY = 0.86, NR = 13, SPAN = deg(70), PER = (2 * SPAN) / NR;
  const CY = OY - 0.93, RC = 1.0;
  const L = { x: 0, y: OY + 0.13, R: 0.1, r: 0.046 };
  const ribW = (phi) => {
    const f = (phi + SPAN) / PER;
    const w = ((f % 1) + 1) % 1 - 0.5;
    return cos(PI * w);
  };
  const EY = OY - 0.17, EW = 0.4, EH = 0.15;
  const earD = (x, y) => {
    const t = clamp((OY - y) / (2 * EH), 0, 1);
    return roundRect2(x, y - EY, EW - 0.1 * (1 - t), EH, 0.07);
  };
  const outline = (x, y) => {
    const dy = OY - y, rho = len2(x, dy), phi = atan2(x, dy);
    const lobe = pow(max(ribW(phi), 0), 0.6);
    let d = len2(x, y - CY) - (RC - 0.02 + 0.05 * lobe);
    d = max(d, (abs(phi) - SPAN) * max(rho, 0.15));
    d = smin(d, earD(x, y), 0.08);
    return d;
  };
  const surf = (x, y) => {
    const dy = OY - y, rho = len2(x, dy), phi = atan2(x, dy);
    const q = clamp(len2(x, y - CY) / RC, 0, 1.05);
    const dome = sqrt(max(0, 1 - q * q * 0.9));
    const rw = clamp(ribW(phi), 0, 1);
    const rib = rw * rw * (3 - 2 * rw) - 0.5;
    const amp = 0.064 * smoothstep(0.12, 0.7, rho);
    const fan = smoothstep(EW * 0.55, EW * 0.2, abs(x)) * smoothstep(OY - 0.02, OY - 0.3, y);
    const earW = smoothstep(OY - 0.36, OY - 0.12, y) * (1 - fan);
    const grow = 0.006 * sin((OY - y) * 70) * smoothstep(0.08, 0.2, abs(x));
    const earF = 0.085 + 0.03 * smoothstep(EW, 0.1, abs(x)) + grow;
    const zf = mix(0.07 + 0.3 * dome + amp * rib, earF, earW);
    const zb = -mix(0.05 + 0.09 * dome + 0.25 * amp * rib, 0.05, earW);
    return [zf, zb];
  };
  const f = (x, y, z) => {
    const loop = smin(loopD(L, x, y, z), capsule(x, y, z, 0, OY - 0.1, 0, 0, L.y - L.R - 0.02, 0, 0.06), 0.03);
    const o = outline(x, y);
    if (o > 0.12) return min(max(o, abs(z) - 0.45), loop);
    const [zf, zb] = surf(x, y);
    let d = interRound(max(z - zf, zb - z) / 1.45, o, 0.045);
    d = smin(d, loop, 0.05);
    return d;
  };
  return {
    id: 'shell', loop: L,
    parts: [{ name: 'shell', kind: 'pearl', f, bbox: [-1.12, CY - RC - 0.1, -0.24, 1.12, L.y + 0.17, 0.48], h: 0.0055, error: 0.0035, density: RESIN,
      paint: (x, y) => mixc(srgb('#F6EEE4'), srgb('#F3E0D8'), smoothstep(OY - 0.2, CY - RC, y)) }],
  };
}

function tumblenub() {
  const L = { x: 0, y: 0.84, R: 0.11, r: 0.048 };
  const core = (x, y, z) => {
    let d = ellipsoid(x, y + 0.04, z, 0.84, 0.74, 0.72);
    for (const s of [-1, 1]) {
      d = smin(d, ellipsoid(x - s * 0.34, y + 0.73, z - 0.1, 0.22, 0.15, 0.25), 0.09);
      const ax = x - s * 0.72, ay = y + 0.24, az = z - 0.24;
      const c = cos(deg(-38 * s)), sn = sin(deg(-38 * s));
      d = smin(d, ellipsoid(ax * c - ay * sn, ax * sn + ay * c, az, 0.16, 0.12, 0.14), 0.09);
    }
    return d;
  };
  const hornCone = (x, y, z) => {
    let d = 1e9;
    for (const s of [-1, 1]) {
      const a = deg(24 * s), c = cos(a), sn = sin(a);
      const px = x - s * 0.4, py = y - 0.5;
      const u = px * c - py * sn, v = px * sn + py * c;
      d = min(d, roundCone(u, v, z - 0.04, 0.19, 0.105, 0.21));
    }
    return d;
  };
  const body = (x, y, z) => smin(smin(core(x, y, z), loopD(L, x, y, z), 0.05), hornCone(x, y, z) + 0.035, 0.09);
  const horn = (x, y, z) => hornCone(x, y, z);
  const front = (z) => 0.2 - z;
  const paintLayer = (reg, t, rr, x, y, z, embed = -0.02) => max(interRound(layer(core(x, y, z), embed, t), reg, rr), front(z));
  const belly = (x, y, z) => paintLayer(ellipsoid(x, y + 0.47, 0, 0.47, 0.26, 1), 0.011, 0.005, x, y, z);
  const eyeC = [[-0.27, 0.12], [0.27, 0.12]];
  const CHEEK = { x: 0.47, y: -0.07, rx: 0.17, ry: 0.12 };
  const eyes = (x, y, z) => {
    let reg = 1e9, dome = 0;
    for (const [ex, ey] of eyeC) {
      const r = ellipsoid(x - ex, y - ey, 0, 0.105, 0.15, 1);
      if (r < reg) { reg = r; dome = clamp(1 - len2((x - ex) / 0.105, (y - ey) / 0.15), 0, 1); }
    }
    return paintLayer(reg, 0.012 + 0.012 * sqrt(dome), 0.005, x, y, z);
  };
  const glints = (x, y, z) => {
    let reg = 1e9;
    for (const [ex, ey] of eyeC) reg = min(reg, ellipsoid(x - ex - 0.034, y - ey - 0.056, 0, 0.034, 0.04, 1));
    return paintLayer(reg, 0.0255, 0.004, x, y, z, 0.0);
  };
  const mouth = (x, y, z) => {
    const u = clamp(x / 0.12, -1, 1);
    const yc = -0.07 - 0.04 * (1 - u * u);
    const reg = len2(x - u * 0.12, y - yc) - 0.024;
    return paintLayer(reg, 0.011, 0.006, x, y, z);
  };
  const red = srgb('#E2382F'), blush = srgb('#FFB0B2');
  return {
    id: 'tumblenub', loop: L,
    parts: [
      { name: 'body', kind: 'gloss', f: body, bbox: [-1.02, -0.92, -0.76, 1.02, 1.0, 0.8], h: 0.0072, density: VINYL,
        colorWeight: 1.5,
        paint: (x, y, z) => {
          let b = 0;
          for (const s of [-1, 1]) b = max(b, 0.92 * (1 - smoothstep(0.4, 1.0, len2((x - s * CHEEK.x) / CHEEK.rx, (y - CHEEK.y) / CHEEK.ry))));
          return mixc(red, blush, b * smoothstep(0.2, 0.45, z));
        } },
      { name: 'horns', kind: 'gloss', f: horn, bbox: [-0.75, 0.25, -0.2, 0.75, 0.92, 0.28], h: 0.005, density: VINYL, color: srgb('#F0B22E') },
      { name: 'belly', kind: 'gloss', f: belly, bbox: [-0.54, -0.8, 0.1, 0.54, -0.15, 0.8], h: 0.004, density: VINYL, color: srgb('#F8E5C8'), occlude: false },
      { name: 'eyes', kind: 'gloss', f: eyes, bbox: [-0.42, -0.08, 0.3, 0.42, 0.3, 0.8], h: 0.0035, density: VINYL, color: srgb('#141114'), param: 0, occlude: false },
      { name: 'glints', kind: 'gloss', f: glints, bbox: [-0.28, 0.08, 0.4, 0.36, 0.24, 0.8], h: 0.0028, density: VINYL, color: srgb('#FFFFFF'), occlude: false },
      { name: 'mouth', kind: 'gloss', f: mouth, bbox: [-0.17, -0.15, 0.4, 0.17, -0.03, 0.8], h: 0.0028, density: VINYL, color: srgb('#2A1416'), occlude: false },
    ],
  };
}

export const CHARM_DEFS = [strawberry, heart, mushroom, clover, gem, dice, key, donut, rainbow, duck, shell, tumblenub].map((make) => make());

export function charmById(id) {
  return CHARM_DEFS.find((c) => c.id === id);
}

export function unionSDF(def) {
  const parts = def.parts;
  return (x, y, z) => {
    let d = 1e9;
    for (const p of parts) {
      const b = p.bbox;
      const dx = max(b[0] - x, 0, x - b[3]), dy = max(b[1] - y, 0, y - b[4]), dz = max(b[2] - z, 0, z - b[5]);
      const bd = sqrt(dx * dx + dy * dy + dz * dz);
      if (bd >= d) continue;
      const v = p.f(x, y, z);
      if (v < d) d = v;
    }
    return d;
  };
}

export function hangPoint(def) {
  const L = def.loop;
  return [L.x, L.y + L.R - L.r, 0];
}

void [pow, unionRound, mixc, sphere, roundBox, slab, smoothstep];
