// Signed-distance helpers for the charms, in centimetres. Scalar-only so the hot loops never allocate.
export const { abs, sqrt, min, max, pow, hypot, cos, sin, atan2, acos, asin, PI, exp, floor, round, sign, tan } = Math;
export const TAU = PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const deg = (d) => (d * PI) / 180;

export function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
}
export const smax = (a, b, k) => -smin(-a, -b, k);
export function unionRound(a, b, r) {
  const ux = max(r - a, 0), uy = max(r - b, 0);
  return max(r, min(a, b)) - sqrt(ux * ux + uy * uy);
}
export function interRound(a, b, r) {
  const ux = max(r + a, 0), uy = max(r + b, 0);
  return min(-r, max(a, b)) + sqrt(ux * ux + uy * uy);
}
export const subRound = (a, b, r) => interRound(a, -b, r);

export const len2 = (x, y) => sqrt(x * x + y * y);
export const len3 = (x, y, z) => sqrt(x * x + y * y + z * z);

export const sphere = (x, y, z, r) => len3(x, y, z) - r;

export function ellipsoid(x, y, z, a, b, c) {
  const k0 = len3(x / a, y / b, z / c);
  const k1 = len3(x / (a * a), y / (b * b), z / (c * c));
  if (k1 < 1e-9) return -min(a, b, c);
  return (k0 * (k0 - 1)) / k1;
}

export function capsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const px = x - ax, py = y - ay, pz = z - az;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return len3(px - dx * t, py - dy * t, pz - dz * t) - r;
}

export function torusZ(x, y, z, R, r) {
  return len2(len2(x, y) - R, z) - r;
}

export function slab(d2, z, h, r) {
  const qx = d2 + r, qz = abs(z) - h + r;
  return min(max(qx, qz), 0) + len2(max(qx, 0), max(qz, 0)) - r;
}

export function roundBox(x, y, z, bx, by, bz, r) {
  const qx = abs(x) - bx + r, qy = abs(y) - by + r, qz = abs(z) - bz + r;
  return len3(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, max(qy, qz)), 0) - r;
}

export function roundCone(x, y, z, r1, r2, h) {
  const b = (r1 - r2) / h, a = sqrt(1 - b * b);
  const qx = len2(x, z), qy = y;
  const k = -b * qx + a * qy;
  if (k < 0) return len2(qx, qy) - r1;
  if (k > a * h) return len2(qx, qy - h) - r2;
  return qx * a + qy * b - r1;
}

export const circle2 = (x, y, r) => len2(x, y) - r;
export function roundRect2(x, y, hw, hh, r) {
  const qx = abs(x) - hw + r, qy = abs(y) - hh + r;
  return min(max(qx, qy), 0) + len2(max(qx, 0), max(qy, 0)) - r;
}
export function segment2(x, y, ax, ay, bx, by) {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const t = clamp((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1);
  return len2(px - dx * t, py - dy * t);
}
export function vesica2(x, y, r, d) {
  x = abs(x); y = abs(y);
  const b = sqrt(r * r - d * d);
  return (y - b) * d > x * b ? len2(x, y - b) : len2(x + d, y) - r;
}
export function heart2(x, y) {
  x = abs(x);
  if (y + x > 1) return len2(x - 0.25, y - 0.75) - Math.SQRT2 / 4;
  const a = (x * x + (y - 1) * (y - 1));
  const m = 0.5 * max(x + y, 0);
  const b = (x - m) * (x - m) + (y - m) * (y - m);
  return sqrt(min(a, b)) * sign(x - y);
}
export function polygon2(x, y, P) {
  let d = (x - P[0]) * (x - P[0]) + (y - P[1]) * (y - P[1]);
  let s = 1;
  const n = P.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const ex = P[j * 2] - P[i * 2], ey = P[j * 2 + 1] - P[i * 2 + 1];
    const wx = x - P[i * 2], wy = y - P[i * 2 + 1];
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const bx = wx - ex * t, by = wy - ey * t;
    d = min(d, bx * bx + by * by);
    const c1 = y >= P[i * 2 + 1], c2 = y < P[j * 2 + 1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * sqrt(d);
}

export function hash(n) {
  const s = sin(n * 127.1 + 311.7) * 43758.5453;
  return s - floor(s);
}
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export function gradient(f, x, y, z, e = 1e-4) {
  const gx = f(x + e, y, z) - f(x - e, y, z);
  const gy = f(x, y + e, z) - f(x, y - e, z);
  const gz = f(x, y, z + e) - f(x, y, z - e);
  const l = len3(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

export function surfaceAlong(f, ox, oy, oz, dx, dy, dz, maxT = 4) {
  const l = len3(dx, dy, dz);
  dx /= l; dy /= l; dz /= l;
  let t = 0;
  let inside = f(ox, oy, oz) < 0;
  let lo = 0, hi = -1;
  const step = 0.004;
  for (; t < maxT; t += step) {
    const v = f(ox + dx * t, oy + dy * t, oz + dz * t);
    if ((v < 0) !== inside) { hi = t; lo = t - step; break; }
  }
  if (hi < 0) return null;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    const v = f(ox + dx * m, oy + dy * m, oz + dz * m);
    if ((v < 0) === inside) lo = m; else hi = m;
  }
  const t1 = (lo + hi) / 2;
  const p = [ox + dx * t1, oy + dy * t1, oz + dz * t1];
  return { p, n: gradient(f, p[0], p[1], p[2]) };
}

export function tangentFrame(n, hint) {
  let tx = hint[0], ty = hint[1], tz = hint[2];
  const d = tx * n[0] + ty * n[1] + tz * n[2];
  tx -= n[0] * d; ty -= n[1] * d; tz -= n[2] * d;
  let l = len3(tx, ty, tz);
  if (l < 1e-6) {
    const alt = abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return tangentFrame(n, alt);
  }
  tx /= l; ty /= l; tz /= l;
  const bx = n[1] * tz - n[2] * ty, by = n[2] * tx - n[0] * tz, bz = n[0] * ty - n[1] * tx;
  return { t: [tx, ty, tz], b: [bx, by, bz], n };
}

export function layer(dBody, inner, outer) {
  return max(dBody - outer, inner - dBody);
}

export const srgb = (hex) => {
  const v = parseInt(hex.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
export const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function h3(ix, iy, iz) {
  let h = (ix * 374761393 + iy * 668265263 + iz * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, y, z) {
  const ix = floor(x), iy = floor(y), iz = floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const a = h3(ix, iy, iz), b = h3(ix + 1, iy, iz), c = h3(ix, iy + 1, iz), d = h3(ix + 1, iy + 1, iz);
  const e = h3(ix, iy, iz + 1), f = h3(ix + 1, iy, iz + 1), g = h3(ix, iy + 1, iz + 1), k = h3(ix + 1, iy + 1, iz + 1);
  const x1 = mix(a, b, ux), x2 = mix(c, d, ux), x3 = mix(e, f, ux), x4 = mix(g, k, ux);
  return mix(mix(x1, x2, uy), mix(x3, x4, uy), uz) * 2 - 1;
}
