// The toy as signed-distance functions, in centimetres. x right, y up, z out of the front, origin at the body's
// centre on the parting plane. Every part is its own field so each gets true fillets; build.mjs meshes them.

const { abs, sqrt, min, max, pow, hypot, cos, sin, PI } = Math;

export const DIMS = {
  BODY: [5.77737, -0.13748, 0.3694, 0.13278, -0.20638, 0.02505, -0.05067, -0.00082, 0.00334, -0.00207],
  FPC: [5.14205, -0.22525, 0.40711, 0.12288, -0.50895, -0.0201, -0.00126, -0.05844, 0.0128, 0.03387, 0.02947, -0.01329, -0.00523, 0.01588],
  HE: 0.84, CROWN: 0.38, RE: 0.82,
  GAP: 0.012, LIPR: 0.05, LIP_IN: 0.08, LIP_H: 0.16,

  HOLE_X: 3.34, HOLE_Y: 5.61, EAR_DIR: 84, EAR_LEN: 0.75, EAR_TOP: 0.22, EAR_W: 0.85, EAR_H: 0.7, EAR_RE: 0.46, EAR_K: 0.7,
  HOLE_R: 0.36, HOLE_RND: 0.15,

  BAND_MIN: 0.2, BAND_CHIN: 1.35, FP_M: 0.14, FP_K: 0.7,
  FP_GAP: 0.02, FP_DROP: -0.02, FP_EDGE: 0.1, FP_BOT: 0.55, POCKET_Z: 0.55, FP_LIP: 0.08,

  WW: 7.4, WN: 4.0, WN_MAX: 6, PIC_W: 7.0, WH_MAX: 5.0, TRIM_W: 0.13, TRIM_UP: 0.03, TRIM_GAP: 0.012, MASK_M: 0.08,
  BEZEL: 0.26, ISL_SIDE: 0.08, ISL_Z: 1.34, ISL_TOPR: 0.1, SHOULDER: 0.22, M_TOP: 0.12,
  LENS_E: 1.325, DOME: 0.05, MASK_Z: 1.21, LCD_Z: 1.11, AR: 0.5,

  KEY: 1.325, KEY_g: 0.1, KEY_G: 0.24, WELL_M: 0.08, WELL_CLEAR: 0.32, GAP_ID: 0.28, DISH: 0.035,
  DECK_D: 0.12, DECK_LIP: 0.04, DECK_FIL: 0.035,
  KEY_GAP: 0.016, KEY_R_FRAC: 0.44, KEY_PROUD: 0.25, PILLOW: 0.065, KEY_TOPR: 0.22,
  WELL_CH: 0.03, WELL_FLOOR: 0.78, TRAVEL: 0.14, OUTER_UP: 0,
  DOT_R: 0.12, DOT_H: 0.03,

  SCREWS: [[-3.2, 3.4, 0.4], [3.2, 3.4, 1.9], [-3.35, -3.35, 2.7], [3.35, -3.35, 0.9]],
  SCREW_R: 0.31, SCREW_DEPTH: 0.48, HEAD_R: 0.25, HEAD_H: 0.12,
  DOOR_X: 0, DOOR_Y: -0.95, DOOR_R: 1.45, DOOR_GAP: 0.014, DOOR_DEPTH: 0.28,
  SLOT_LEN: 1.3, SLOT_W: 0.18, SLOT_DEPTH: 0.14, SLOT_ANG: 0.35,
  SPK_X: 0, SPK_Y: 2.55, SPK_R: 0.065, SPK_PITCH: 0.3,
  PIN_X: 2.25, PIN_Y: -0.95, PIN_R: 0.05,
  ARW_X: -2.25, ARW_Y: -0.95, ARW_R: 0.5, ARW_W: 0.062, ARW_D: 0.032,
};
if (typeof process !== 'undefined' && process.env.SHAPE) Object.assign(DIMS, JSON.parse(process.env.SHAPE));

const D = DIMS;
const SQ1_2 = Math.SQRT1_2;
const EA = (D.EAR_DIR * PI) / 180;
const EUX = cos(EA), EUY = sin(EA);
const HOLE = { x: D.HOLE_X, y: D.HOLE_Y, z: 0 };
const EAR0 = { x: D.HOLE_X - EUX * D.EAR_LEN, y: D.HOLE_Y - EUY * D.EAR_LEN };
const EAR_SPAN = D.EAR_LEN + D.EAR_TOP;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function smin(a, b, k) {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
}
const smax = (a, b, k) => -smin(-a, -b, k);
function unionRound(a, b, r) {
  const ux = max(r - a, 0), uy = max(r - b, 0);
  return max(r, min(a, b)) - sqrt(ux * ux + uy * uy);
}
function interRound(a, b, r) {
  const ux = max(r + a, 0), uy = max(r + b, 0);
  return min(-r, max(a, b)) + sqrt(ux * ux + uy * uy);
}
const subRound = (a, b, r) => interRound(a, -b, r);

function roundRect(x, y, hw, hh, r) {
  const qx = abs(x) - hw + r, qy = abs(y) - hh + r;
  return min(max(qx, qy), 0) + hypot(max(qx, 0), max(qy, 0)) - r;
}

// Outlines measured from the concept: r(phi) about the body centre, phi from straight up, mirrored left to right.
let _s = 0;
function polar(a, x, y, keep) {
  const rho = hypot(x, y) + 1e-9;
  const c1 = y / rho, s1 = abs(x) / rho;
  let c = 1, s = 0, cp = c1, sp = -s1, r = a[0], dr = 0;
  for (let k = 1; k < a.length; k++) {
    const cn = 2 * c1 * c - cp, sn = 2 * c1 * s - sp;
    cp = c; sp = s; c = cn; s = sn;
    r += a[k] * c;
    dr -= k * a[k] * s;
  }
  if (keep) _s = rho / r;
  const q = dr / r;
  return (rho - r) / sqrt(1 + q * q);
}
const bodyDist = (x, y) => polar(D.BODY, x, y, true);
const crownH = (s) => D.HE + D.CROWN * (1 - s * s);
function surfaceZ(x, y) {
  bodyDist(x, y);
  return crownH(_s);
}
function pillow(x, y, hw, hh, n) {
  const ax = abs(x) / hw + 1e-7, ay = abs(y) / hh + 1e-7;
  const px = pow(ax, n), py = pow(ay, n);
  const s = pow(px + py, 1 / n);
  const k = 1 / pow(s, n - 1);
  const gx = ((px / ax) * k) / hw, gy = ((py / ay) * k) / hh;
  return (s - 1) / sqrt(gx * gx + gy * gy);
}

// The layout: keys of the set size in three dished wells, as low as the body lets them sit with a teal band beside
// them; the faceplate is the concept's bell widened round the wells; the screen fills what is left above.
const L = (() => {
  const k = D.KEY, g = D.KEY_g, G = D.KEY_G, m = D.WELL_M;
  const pitch = 2 * k + g + G;
  const whw = k + g / 2 + m, wr = k * D.KEY_R_FRAC + m;
  const up = (c) => (c ? D.OUTER_UP : 0);
  const wellPts = (wy) => {
    const P = [];
    for (let c = -1; c <= 1; c++) {
      for (let i = 0; i < 4; i++) {
        const sx = i & 1 ? 1 : -1, sy = i & 2 ? 1 : -1;
        const ox = c * pitch + sx * (whw - wr), oy = wy + up(c) + sy * (whw - wr);
        for (let a = 0; a <= 12; a++) { const t = (a / 12) * (PI / 2); P.push([ox + sx * wr * cos(t), oy + sy * wr * sin(t)]); }
      }
    }
    return P;
  };
  const clear = (wy) => wellPts(wy).reduce((acc, [x, y]) => min(acc, -bodyDist(x, y)), 9);
  let lo = -5, hi = -1;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (clear(mid) >= D.WELL_CLEAR) hi = mid; else lo = mid; }
  const wy = min(hi, D.WELL_Y ?? 0);
  const wells = [-1, 0, 1].map((c) => ({ x: c * pitch, y: wy + up(c), hw: whw, r: wr }));
  const wells2 = (x, y) => {
    const c = clamp(Math.round(x / pitch), -1, 1);
    return roundRect(x - c * pitch, y - wy - up(c), whw, whw, wr);
  };
  const hull = D.OUTER_UP
    ? (x, y) => smin(smin(roundRect(x + pitch, y - wy - D.OUTER_UP, whw, whw, wr), roundRect(x, y - wy, whw, whw, wr), 0.4),
      roundRect(x - pitch, y - wy - D.OUTER_UP, whw, whw, wr), 0.4)
    : (x, y) => roundRect(x, y - wy, pitch + whw, whw, wr);
  const fpOut = (x, y) => {
    const f = smin(polar(D.FPC, x, y, false), hull(x, y) - D.FP_M, D.FP_K);
    const t = clamp((-y / (hypot(x, y) + 1e-9) - 0.72) / 0.22, 0, 1);
    return smax(f, bodyDist(x, y) + D.BAND_MIN + (D.BAND_CHIN - D.BAND_MIN) * t * t * (3 - 2 * t), 0.3);
  };
  const pos = [];
  for (let c = 0; c < 3; c++) {
    const cx = (c - 1) * pitch, cy = wy + up(c - 1);
    for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) pos.push({ x: cx + (col ? 1 : -1) * (k + g) / 2, y: cy + (row ? -1 : 1) * (k + g) / 2, c });
  }
  const names = ['feed', 'treat', 'wash', 'sleep', 'play', 'bubbles', 'dance', 'trick', 'monster', 'scene', 'charms', 'photo'];
  const r = k * D.KEY_R_FRAC;
  const keys = pos.map((p, i) => ({ id: names[i], x: p.x, y: p.y, c: p.c, hw: k / 2, r, zs: 0 }));
  const dots = [0, 1, 2].map((c) => ({ x: (c - 1) * pitch, y: wy + up(c - 1) }));
  const wellTop = wy + max(0, D.OUTER_UP) + whw, wellBot = wy + min(0, D.OUTER_UP) - whw;
  let fpTop = 0;
  { let a = 0, b = 7; for (let i = 0; i < 40; i++) { const mm = (a + b) / 2; if (fpOut(0, mm) < 0) a = mm; else b = mm; } fpTop = a; }
  let fpBot = 0;
  { let a = 0, b = -7; for (let i = 0; i < 40; i++) { const mm = (a + b) / 2; if (fpOut(0, mm) < 0) a = mm; else b = mm; } fpBot = a; }
  const iTop = fpTop - D.M_TOP, iBot = wellTop + D.GAP_ID;
  const ring = D.TRIM_W + D.BEZEL;
  const WY = (iTop + iBot) / 2, WH = min(D.WH_MAX, iTop - iBot - 2 * ring);
  const winPts = (hw, hh, n) => {
    const P = [];
    for (let a = 0; a < 96; a++) {
      const t = (a / 96) * 2 * PI, c = cos(t), s = sin(t);
      const e = pow(pow(abs(c), n) + pow(abs(s), n), -1 / n);
      P.push([hw * c * e, WY + hh * s * e]);
    }
    return P;
  };
  const picFits = (w, hw, n) => {
    const h = w / 1.6, R = D.AR;
    for (let a = 0; a <= 16; a++) {
      const t = (a / 16) * (PI / 2);
      if (pillow(w / 2 - R + R * cos(t), h / 2 - R + R * sin(t), hw, WH / 2, n) > -D.MASK_M) return false;
    }
    return true;
  };
  const sideOk = (hw, n) => winPts(hw, WH / 2, n).every(([x, y]) => -fpOut(x, y) >= D.TRIM_W + D.ISL_SIDE);
  const widest = (n) => {
    let a = 3, b = D.WW / 2;
    if (sideOk(b, n)) return b;
    for (let i = 0; i < 30; i++) { const mm = (a + b) / 2; if (sideOk(mm, n)) a = mm; else b = mm; }
    return a;
  };
  const picW = (hw, n) => {
    let a = 1, b = D.PIC_W;
    if (picFits(b, hw, n)) return b;
    for (let i = 0; i < 30; i++) { const mm = (a + b) / 2; if (picFits(mm, hw, n)) a = mm; else b = mm; }
    return a;
  };
  let WN = D.WN, wa = widest(WN), pa = picW(wa, WN);
  for (let n = D.WN + 0.05; pa < D.PIC_W && n <= D.WN_MAX; n += 0.05) {
    const hw = widest(n), w = picW(hw, n);
    if (w > pa + 1e-4) { WN = n; wa = hw; pa = w; }
  }
  const WW = 2 * wa;
  const AW = Math.floor(pa * 1000) / 1000, AH = AW / 1.6;
  return { WX: 0, WY, WW, WH, WN, AW, AH, KEY: k, keys, dots, wells, wells2, hull, fpOut, pitch, fpTop, fpBot, wellTop, wellBot, clear: clear(wy) };
})();
D.WW = L.WW; D.WH = L.WH; D.WN = L.WN; D.AW = L.AW; D.AH = L.AH;
const fpOut = L.fpOut;
const WX = L.WX, WY = L.WY;
const winDist = (x, y) => pillow(x - WX, y - WY, D.WW / 2, D.WH / 2, D.WN);
const islDist = (x, y) => smax(winDist(x, y) - D.TRIM_W - D.BEZEL, fpOut(x, y) + D.ISL_SIDE, 0.25);

export const LAYOUT = L;

function slab(d2, z, h, r) {
  const qx = d2 + r, qz = abs(z) - h + r;
  return min(max(qx, qz), 0) + hypot(max(qx, 0), max(qz, 0)) - r;
}

function bodyMain(x, y, z) {
  const d2 = bodyDist(x, y);
  return slab(d2, z, crownH(_s), D.RE);
}

function bodyFull(x, y, z) {
  const ex = x - EAR0.x, ey = y - EAR0.y;
  if (ex * ex + ey * ey > 16) return bodyMain(x, y, z);
  const db = bodyDist(x, y);
  const s = _s;
  const hb = crownH(s);
  const lx = ex * EUX + ey * EUY, ly = -ex * EUY + ey * EUX;
  const de = hypot(lx - clamp(lx, 0, EAR_SPAN), ly) - D.EAR_W;
  const k = D.EAR_K;
  const h = clamp(0.5 + (0.5 * (db - de)) / k, 0, 1);
  const d2 = db + (de - db) * h - k * h * (1 - h);
  const o = clamp((db + 0.35) / 0.8, 0, 1);
  const hs = h * h * (3 - 2 * h) * o * o * (3 - 2 * o);
  let d = slab(d2, z, hb + (D.EAR_H - hb) * hs, D.RE + (D.EAR_RE - D.RE) * hs);
  const dh = hypot(x - HOLE.x, y - HOLE.y) - D.HOLE_R;
  if (dh < 0.5) d = subRound(d, dh, D.HOLE_RND);
  _s = s;
  return d;
}

const dish = (x, y, w) => D.DISH * max(0, 1 - ((x - w.x) ** 2 + (y - w.y) ** 2) / (1.6 * w.hw * w.hw));
const wellOf = (x) => L.wells[clamp(Math.round(x / L.pitch), -1, 1) + 1];
const floorAt = (x, y) => surfaceZ(x, y) - D.FP_DROP - D.DECK_D - dish(x, y, wellOf(x));
for (const k of L.keys) k.zs = floorAt(k.x, k.y);
for (const d of L.dots) d.zs = floorAt(d.x, d.y);

function shellFront(x, y, z) {
  let d = interRound(bodyFull(x, y, z), D.GAP - z, D.LIPR);
  const fp = fpOut(x, y) - D.FP_GAP;
  if (fp < 0.3) {
    const pocket = interRound(fp, D.POCKET_Z - z, 0.04);
    d = subRound(d, pocket, D.FP_LIP);
  }
  return d;
}

const keyOutline = (k, x, y) => roundRect(x - k.x, y - k.y, k.hw, k.hw, k.r);

function faceplate(x, y, z) {
  const f2 = fpOut(x, y);
  const top = surfaceZ(x, y) - D.FP_DROP;
  let d = interRound(f2, z - top, D.FP_EDGE);
  const isl2 = islDist(x, y);
  if (isl2 < 0.6) {
    const isl = interRound(isl2, z - D.ISL_Z, D.ISL_TOPR);
    d = unionRound(d, isl, D.SHOULDER);
  }
  d = interRound(d, D.FP_BOT - z, 0.02);
  if (y < L.wellTop + 0.3 && y > L.wellBot - 0.3) {
    const wl = L.wells2(x, y);
    if (wl < 0.3) {
      const w = wellOf(x);
      const floor = top - D.DECK_D - dish(x, y, w);
      d = subRound(d, interRound(wl, floor - z, D.DECK_FIL), D.DECK_LIP);
      for (const k of L.keys) {
        if (abs(x - k.x) > k.hw + 0.12 || abs(y - k.y) > k.hw + 0.12) continue;
        const w2 = keyOutline(k, x, y) - D.KEY_GAP;
        const z0 = floor - D.WELL_CH;
        const well = interRound(unionRound(w2, (w2 - min(z - z0, D.WELL_CH + 0.012)) * SQ1_2, 0.012), D.WELL_FLOOR - z, 0.02);
        d = subRound(d, well, 0.012);
      }
      for (const p of L.dots) {
        if (abs(x - p.x) > 0.2 || abs(y - p.y) > 0.2) continue;
        const dot = hypot(x - p.x, y - p.y, z - (p.zs - D.DOT_R + D.DOT_H)) - D.DOT_R;
        d = unionRound(d, dot, 0.025);
      }
    }
  }
  if (abs(x - WX) < D.WW / 2 + 0.4 && abs(y - WY) < D.WH / 2 + 0.4) {
    const w2 = winDist(x, y) - (D.TRIM_W + D.TRIM_GAP);
    d = subRound(d, interRound(w2, D.LCD_Z - 0.05 - z, 0.02), 0.025);
  }
  return d;
}

function trim(x, y, z) {
  const inner = winDist(x, y);
  const band = max(inner - D.TRIM_W, -inner);
  const d = interRound(band, z - (D.ISL_Z + D.TRIM_UP), 0.052);
  return interRound(d, D.MASK_Z - 0.03 - z, 0.01);
}

function key(k, x, y, z) {
  const lx = x - k.x, ly = y - k.y;
  const qx = clamp(lx / k.hw, -1, 1), qy = clamp(ly / k.hw, -1, 1);
  const zt = k.zs + D.KEY_PROUD - D.PILLOW * (qx * qx + qy * qy - qx * qx * qy * qy);
  const d = interRound(keyOutline(k, x, y), z - zt, D.KEY_TOPR);
  return interRound(d, D.WELL_FLOOR + 0.02 - z, 0.03);
}

const SCREW_Z = D.SCREWS.map(([x, y]) => -surfaceZ(x, y));
const DOOR_ZS = -surfaceZ(D.DOOR_X, D.DOOR_Y);
const PIN_ZS = -surfaceZ(D.PIN_X, D.PIN_Y);
const ARW_ZS = -surfaceZ(D.ARW_X, D.ARW_Y);
const SPEAKERS = [];
{
  const rows = [3, 4, 5, 4, 3];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const x = D.SPK_X + (i - (n - 1) / 2) * D.SPK_PITCH;
      const y = D.SPK_Y + (2 - r) * D.SPK_PITCH * 0.866;
      SPEAKERS.push([x, y, -surfaceZ(x, y)]);
    }
  });
}

function boreHole(x, y, z, cx, cy, zs, r, depth, chamfer) {
  const rho = hypot(x - cx, y - cy);
  const z0 = zs + chamfer;
  const d = chamfer > 0 ? unionRound(rho - r, (rho - r - (z0 - z)) * SQ1_2, 0.03) : rho - r;
  return interRound(d, z - (zs + depth), 0.03);
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return hypot(px - ax - dx * t, py - ay - dy * t);
}
function triDist(px, py, a, b, c) {
  const e = [[a, b], [b, c], [c, a]];
  let d = Infinity, inside = true;
  for (const [p, q] of e) {
    d = min(d, segDist(px, py, p[0], p[1], q[0], q[1]));
    if ((q[0] - p[0]) * (py - p[1]) - (q[1] - p[1]) * (px - p[0]) < 0) inside = false;
  }
  return inside ? -d : d;
}
const ARROWS = (() => {
  const out = [];
  const R = D.ARW_R;
  const C = [0, 1, 2].map((i) => { const a = PI / 2 + (i * 2 * PI) / 3; return [R * cos(a), R * sin(a) * 0.98 - 0.06 * R]; });
  for (let i = 0; i < 3; i++) {
    const p = C[i], q = C[(i + 1) % 3];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = hypot(dx, dy), ux = dx / len, uy = dy / len;
    const a = [p[0] + ux * len * 0.2, p[1] + uy * len * 0.2];
    const tip = [p[0] + ux * len * 0.84, p[1] + uy * len * 0.84];
    const base = [tip[0] - ux * 0.17, tip[1] - uy * 0.17];
    const nx = -uy, ny = ux, hw = 0.11;
    out.push({ a, b: base, tri: [tip, [base[0] + nx * hw, base[1] + ny * hw], [base[0] - nx * hw, base[1] - ny * hw]] });
  }
  return out;
})();
function arrows2(x, y) {
  const px = x - D.ARW_X, py = y - D.ARW_Y;
  let d = Infinity;
  for (const s of ARROWS) {
    d = min(d, segDist(px, py, s.a[0], s.a[1], s.b[0], s.b[1]) - D.ARW_W / 2);
    d = min(d, triDist(px, py, s.tri[0], s.tri[1], s.tri[2]) - 0.012);
  }
  return d;
}

function shellBack(x, y, z) {
  const bf = bodyFull(x, y, z);
  const zs = -crownH(_s);
  let d = interRound(bf, z + D.GAP, D.LIPR);
  d = min(d, max(bf + D.LIP_IN, abs(z) - D.LIP_H));
  if (z > 0.3) return d;
  const rd = hypot(x - D.DOOR_X, y - D.DOOR_Y);
  if (rd < D.DOOR_R + 0.2) d = subRound(d, interRound(rd - (D.DOOR_R + D.DOOR_GAP), z - (zs + D.DOOR_DEPTH), 0.03), 0.03);
  for (let i = 0; i < 4; i++) {
    const [sx, sy] = D.SCREWS[i];
    if (abs(x - sx) < 0.55 && abs(y - sy) < 0.55) d = subRound(d, boreHole(x, y, z, sx, sy, SCREW_Z[i], D.SCREW_R, D.SCREW_DEPTH, 0.06), 0.03);
  }
  if (abs(x - D.SPK_X) < 0.95 && abs(y - D.SPK_Y) < 0.75) {
    for (const [hx, hy, hz] of SPEAKERS) {
      if (abs(x - hx) < 0.13 && abs(y - hy) < 0.13) d = subRound(d, boreHole(x, y, z, hx, hy, hz, D.SPK_R, 0.3, 0), 0.028);
    }
  }
  if (abs(x - D.PIN_X) < 0.14 && abs(y - D.PIN_Y) < 0.14) d = subRound(d, boreHole(x, y, z, D.PIN_X, D.PIN_Y, PIN_ZS, D.PIN_R, 0.3, 0), 0.026);
  if (abs(x - D.ARW_X) < D.ARW_R + 0.2 && abs(y - D.ARW_Y) < D.ARW_R + 0.2) {
    const a2 = arrows2(x, y);
    if (a2 < 0.1) d = subRound(d, interRound(a2, z - (ARW_ZS + D.ARW_D), 0.008), 0.01);
  }
  return d;
}

function batteryDoor(x, y, z) {
  const bf = bodyMain(x, y, z);
  const zs = -crownH(_s);
  const rd = hypot(x - D.DOOR_X, y - D.DOOR_Y);
  let d = interRound(bf, rd - D.DOOR_R, 0.035);
  d = interRound(d, z - (zs + D.DOOR_DEPTH - 0.01), 0.03);
  const c = cos(D.SLOT_ANG), s = sin(D.SLOT_ANG);
  const lx = (x - D.DOOR_X) * c + (y - D.DOOR_Y) * s, ly = -(x - D.DOOR_X) * s + (y - D.DOOR_Y) * c;
  const hl = D.SLOT_LEN / 2 - D.SLOT_W / 2;
  const slot2 = hypot(lx - clamp(lx, -hl, hl), ly) - D.SLOT_W / 2;
  const slot = interRound(slot2, z - (DOOR_ZS + D.SLOT_DEPTH), 0.025);
  return subRound(d, slot, 0.03);
}

function screw(i, x, y, z) {
  const [sx, sy, ang] = D.SCREWS[i];
  const zf = SCREW_Z[i] + D.SCREW_DEPTH;
  const lx = x - sx, ly = y - sy;
  const rho = hypot(lx, ly);
  const t = zf - z;
  const u = rho / D.HEAD_R;
  let d = interRound(rho - D.HEAD_R, t - (D.HEAD_H - 0.035 * u * u), 0.04);
  d = max(d, -t - 0.07);
  const c = cos(ang), s = sin(ang);
  const rx = abs(lx * c + ly * s), ry = abs(-lx * s + ly * c);
  const arm = 0.16 - max(0, D.HEAD_H - t) * 0.6;
  const cross = min(max(rx - 0.032, ry - arm), max(ry - 0.032, rx - arm));
  const recess = max(cross, D.HEAD_H - 0.085 + rho * 0.3 - t);
  return subRound(d, recess, 0.012);
}

function lcdModule(x, y, z) {
  return max(winDist(x, y), max(z - D.LCD_Z, 0.6 - z));
}
function lensBlock(x, y, z) {
  return max(winDist(x, y), max(z - D.LENS_E, D.MASK_Z - z));
}

function edge(f, ox, oy, ux, uy) {
  let lo = 0, hi = 8;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(ox + ux * m, oy + uy * m) < 0) lo = m; else hi = m; }
  return lo;
}
const EXTENT = (() => {
  const f = (x, y) => bodyFull(x, y, 0);
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (let y = -6.5; y <= 7.5; y += 0.01) { x1 = max(x1, edge(f, 0, y, 1, 0)); x0 = min(x0, -edge(f, 0, y, -1, 0)); }
  for (let x = -6; x <= 6; x += 0.01) { y1 = max(y1, edge(f, x, 0, 0, 1)); y0 = min(y0, -edge(f, x, 0, 0, -1)); }
  let fx = 0;
  for (let y = L.fpBot; y <= L.fpTop; y += 0.01) fx = max(fx, edge(fpOut, 0, y, 1, 0));
  return { x0, x1, y0, y1, fx };
})();
const X0 = EXTENT.x0 - 0.15, X1 = EXTENT.x1 + 0.15, Y0 = EXTENT.y0 - 0.15, Y1 = EXTENT.y1 + 0.15;
const ZT = D.HE + D.CROWN + 0.06;
const FPX = EXTENT.fx + 0.05, FPY0 = L.fpBot - 0.05, FPY1 = L.fpTop + 0.05;
const TW = D.WW / 2 + D.TRIM_W + 0.04, TH = D.WH / 2 + D.TRIM_W + 0.04;
export const PARTS = [
  { name: 'shell_front', f: shellFront, h: 0.0125, bbox: [X0, Y0, -0.05, X1, Y1, ZT] },
  { name: 'shell_back', f: shellBack, h: 0.0125, err: 0.0019, bbox: [X0, Y0, -ZT, X1, Y1, 0.22] },
  { name: 'battery_door', f: batteryDoor, h: 0.0125, bbox: [D.DOOR_X - 1.6, D.DOOR_Y - 1.6, -ZT, D.DOOR_X + 1.6, D.DOOR_Y + 1.6, -0.7] },
  { name: 'faceplate', f: faceplate, h: 0.011, bbox: [-FPX, FPY0, D.FP_BOT - 0.04, FPX, FPY1, D.ISL_Z + 0.04] },
  { name: 'trim', f: trim, h: 0.006, err: 0.0022, bbox: [WX - TW, WY - TH, D.MASK_Z - 0.06, WX + TW, WY + TH, D.ISL_Z + D.TRIM_UP + 0.02] },
  ...L.keys.map((k) => ({
    name: 'key_' + k.id, f: (x, y, z) => key(k, x, y, z), h: 0.008,
    bbox: [k.x - k.hw - 0.03, k.y - k.hw - 0.03, D.WELL_FLOOR - 0.02, k.x + k.hw + 0.03, k.y + k.hw + 0.03, k.zs + D.KEY_PROUD + 0.03],
  })),
  ...D.SCREWS.map(([sx, sy], i) => ({
    name: 'screw_' + i, f: (x, y, z) => screw(i, x, y, z), h: 0.005, lock: false,
    bbox: [sx - 0.29, sy - 0.29, SCREW_Z[i] + D.SCREW_DEPTH - D.HEAD_H - 0.04, sx + 0.29, sy + 0.29, SCREW_Z[i] + D.SCREW_DEPTH + 0.09],
  })),
];

const OCCLUDERS = [
  ...PARTS.map((p) => ({ f: p.f, bbox: p.bbox })),
  { f: lcdModule, bbox: [WX - D.WW / 2, WY - D.WH / 2, 0.6, WX + D.WW / 2, WY + D.WH / 2, D.LCD_Z] },
];
function boxDist(b, x, y, z) {
  const dx = max(b[0] - x, 0, x - b[3]), dy = max(b[1] - y, 0, y - b[4]), dz = max(b[2] - z, 0, z - b[5]);
  return sqrt(dx * dx + dy * dy + dz * dz);
}
export function sceneSDF(x, y, z) {
  let best = 1e9;
  for (let i = 0; i < OCCLUDERS.length; i++) {
    const o = OCCLUDERS[i];
    if (boxDist(o.bbox, x, y, z) >= best) continue;
    const d = o.f(x, y, z);
    if (d < best) best = d;
  }
  return best;
}
export { lensBlock };

export function runtimeDims() {
  const ring = D.TRIM_W + D.BEZEL;
  return {
    ...DIMS,
    HOLE, WX, WY, EAR0: { ...EAR0 }, EAR_SPAN, EAR_BOX: { x0: EXTENT.x0, x1: EXTENT.x1, y0: EXTENT.y0, y1: EXTENT.y1 },
    IX: WX, IY: WY, IHW: D.WW / 2 + ring, IHH: D.WH / 2 + ring, IR: 1.1,
    DECK_TOP: L.wellTop, DECK_BOT: L.wellBot, KEY: L.KEY,
    KEYS: L.keys.map(({ id, x, y, c, hw, r, zs }) => ({ id, x, y, c, hw, r, zs })),
    DOTS: L.dots, WELLS: L.wells.map(({ x, y, hw, r }) => ({ x, y, hw, r })),
    SCREW_Z, DOOR_ZS, SPEAKERS,
  };
}

export const FIELDS2D = {
  body: (x, y) => bodyFull(x, y, 0),
  faceplate: fpOut,
  island: islDist,
  window: winDist,
  hole: (x, y) => hypot(x - HOLE.x, y - HOLE.y) - D.HOLE_R,
  wells: L.wells2,
  keys: (x, y) => L.keys.reduce((a, k) => min(a, keyOutline(k, x, y)), 9),
  picture: (x, y) => roundRect(x - WX, y - WY, D.AW / 2, D.AH / 2, D.AR),
};
