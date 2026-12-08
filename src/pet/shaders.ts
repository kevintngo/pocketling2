import { PAL, PAL_SIZE } from './look';
import { CONFETTI_MAX, DROP_MAX, FOAM_MAX, POP_MAX, SOAP_MAX, SPARK_MAX } from './pose';
import { ARM_LEN, SP_ARM, SP_BELLY, SP_BODY, SP_FACE, SP_FOOT } from './skeleton';
import { LCD_CELLS } from '../contract';
import { TUNE } from './tune';

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : n.toFixed(5));
const v3 = (v: number[]) => `vec3(${v.map(f).join(', ')})`;
const v4 = (v: number[]) => `vec4(${v.map(f).join(', ')})`;
const palDefs = Object.entries(PAL).map(([k, v]) => `const int P_${k.toUpperCase()} = ${v};`).join('\n');

function fibonacci(n: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}
const FUZZ = fibonacci(40).filter(([x, y, z]) => !(z > 0.45 && Math.abs(x) < 0.7 && y > -0.5 && y < 0.55) && y > -0.72);
const CRAG = [
  [0, 1, 0.15], [0.7, 0.6, 0.35], [-0.75, 0.55, 0.3], [0.2, 0.55, 0.85], [-0.35, 0.5, -0.8], [0.6, 0.45, -0.65],
  [1, -0.1, 0.25], [-1, 0.05, 0.15], [0.45, -0.2, 0.9], [-0.5, -0.1, 0.88], [0.3, -0.25, -0.95], [-0.8, -0.3, -0.55],
  [0.75, -0.65, -0.1], [-0.65, -0.7, 0.2], [0.1, -1, 0.1], [0.05, 0.15, 1],
].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });
const NIMBO = [
  [0, 0.31, 0.03, 0.27], [0.23, 0.22, 0.02, 0.165], [-0.23, 0.22, 0.02, 0.165], [0.15, 0.5, -0.03, 0.165],
  [-0.15, 0.5, -0.02, 0.16], [0.01, 0.57, -0.07, 0.15], [0.3, 0.38, -0.05, 0.13], [-0.3, 0.39, -0.05, 0.13],
  [0.0, 0.32, -0.15, 0.25], [0.12, 0.15, 0.14, 0.13], [-0.12, 0.15, 0.14, 0.13], [0.21, 0.31, 0.12, 0.12], [-0.21, 0.31, 0.12, 0.12],
];
const SPOTS = [
  [0.8, 0.42, 0.42, 0.93], [-0.84, 0.28, 0.46, 0.94], [0.35, 0.88, -0.3, 0.92], [-0.42, 0.84, 0.15, 0.95],
  [0.86, -0.22, -0.45, 0.93], [-0.68, -0.32, -0.66, 0.92], [0.05, 0.5, -0.86, 0.9], [0.5, -0.62, 0.6, 0.955],
  [-0.38, -0.72, 0.58, 0.96], [0.1, 0.95, 0.3, 0.965],
].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l, v[3]]; });
const SMUDGE = [
  [0.66, -0.28, 0.7, 0.975], [-0.78, 0.12, 0.6, 0.97], [0.28, 0.75, 0.6, 0.98], [-0.3, -0.62, 0.72, 0.972],
].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l, v[3]]; });
const CAPSPOT = [
  [0, 0.92, 0.38, 0.955], [0.62, 0.6, 0.5, 0.96], [-0.58, 0.62, 0.52, 0.962], [0.35, 0.86, -0.38, 0.96],
  [-0.4, 0.82, -0.4, 0.965], [0.86, 0.35, -0.3, 0.968], [-0.88, 0.3, -0.25, 0.966], [0.05, 0.55, 0.84, 0.975],
].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l, v[3]]; });

export const VERT = `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMMON = `
#define PI 3.14159265
#define TAU 6.2831853
${palDefs}
uniform vec3 uPal[${PAL_SIZE}];
vec3 tone(int i, float lit) { return uPal[i + (lit > 0.5 ? 0 : 1)]; }
float dot2(vec2 v) { return dot(v, v); }
bool nonFinite(float x) { return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u; }
bool nonFinite(vec3 v) { return nonFinite(v.x) || nonFinite(v.y) || nonFinite(v.z); }
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float sdArc(vec2 p, float w, float h) {
  float x = clamp(p.x, -w, w);
  float y = h * (1.0 - (x / w) * (x / w));
  float s = -2.0 * h * x / (w * w);
  float dx = abs(p.x) - w;
  return dx > 0.0 ? length(vec2(dx, p.y)) : abs(p.y - y) / sqrt(1.0 + s * s);
}
float sdOval(vec2 p, vec2 s) { return (length(p / s) - 1.0) * min(s.x, s.y); }
float inside(float d) { return d < 0.0 ? 1.0 : 0.0; }
float pen(float d, float w) { return d <= w ? 1.0 : 0.0; }
`;

export const MARCH_FRAG = `
${COMMON}
in vec2 vUv;
layout(location = 0) out vec4 oCol;
layout(location = 1) out vec4 oAux;

uniform vec3 uCamPos, uCamR, uCamU, uCamF;
uniform vec4 uView;
uniform float uPix;
uniform vec4 uLine;
uniform vec2 uLineT;
uniform vec4 uKey;
uniform vec3 uSun;
uniform vec4 uShadowBox;
uniform mat4 uCreInv;
uniform vec4 uCreBound;
uniform vec4 uBody;
uniform vec4 uLook;
uniform vec3 uHornL, uHornR, uArmL, uArmR, uTailDir;
uniform vec4 uGear;
uniform vec4 uFootL, uFootR, uEye, uEye2, uMouth, uFace, uEgg;
uniform vec4 uBerry, uBerryB, uBall;
uniform mat3 uBallRot;
uniform mat4 uCapInv, uCupInv;
uniform vec4 uShell, uShellBound;
uniform vec4 uArmS;
uniform mat4 uLolliInv, uBrushInv;
uniform vec4 uLolli, uLolliB, uBrush, uBrushB, uFoamB;
uniform vec4 uFoam[${FOAM_MAX}];
uniform vec4 uSoap[${SOAP_MAX}];
uniform vec4 uNear[7];

const int TUMBLENUB = 0, PUDDLOP = 1, SPRIG = 2, FUZZLE = 3, CRAGLING = 4, SHROOMP = 5, UNIBEAN = 6, NIMBO = 7;
const vec4 SP_BODY[8] = vec4[](${SP_BODY.map(v4).join(', ')});
const vec4 SP_FACE[8] = vec4[](${SP_FACE.map(v4).join(', ')});
const vec4 SP_ARM[8] = vec4[](${SP_ARM.map(v4).join(', ')});
const vec4 SP_FOOT[8] = vec4[](${SP_FOOT.map(v4).join(', ')});
const vec3 FUZZ[${FUZZ.length}] = vec3[](${FUZZ.map(v3).join(', ')});
const vec3 CRAG[${CRAG.length}] = vec3[](${CRAG.map(v3).join(', ')});
const vec4 NIMBO_L[${NIMBO.length}] = vec4[](${NIMBO.map(v4).join(', ')});
const vec4 SPOTS[${SPOTS.length}] = vec4[](${SPOTS.map(v4).join(', ')});
const vec4 SMUDGE[${SMUDGE.length}] = vec4[](${SMUDGE.map(v4).join(', ')});
const vec4 CAPSPOT[${CAPSPOT.length}] = vec4[](${CAPSPOT.map(v4).join(', ')});
const vec4 SP_BELLY[8] = vec4[](${SP_BELLY.map(v4).join(', ')});

const float ID_BODY = 10.0, ID_FOOTL = 12.0, ID_FOOTR = 13.0, ID_ARML = 14.0, ID_ARMR = 15.0;
const float ID_GEARL = 16.0, ID_GEARR = 17.0, ID_TAIL = 18.0, ID_EGG = 19.0, ID_GEAR = 20.0, ID_STALK = 21.0;
const float ID_BERRY = 4.0, ID_LEAF = 5.0, ID_BALL = 6.0, ID_SHELL = 7.0;
const float ID_CANDY = 1.0, ID_STICK = 2.0, ID_BACK = 3.0, ID_BRISTLE = 8.0, ID_FOAM = 9.0;

int SP;
float gSq, gSqI, gDs;
float gA, gB, gC;

float sdEllipsoid(vec3 p, vec3 r) { float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float sdTaper(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
vec2 sphHit(vec3 ro, vec3 rd, vec3 c, float r) {
  vec3 oc = ro - c;
  float b = dot(oc, rd), h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) return vec2(1e5, -1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
vec3 toRef(vec3 q) { return vec3(q.x / gSqI, q.y / gSq, q.z / gSqI); }

vec3 bodyLocal(vec3 r) {
  vec4 B = SP_BODY[SP];
  vec3 b = r - vec3(0.0, B.x, 0.0);
  float w = 1.0 - SP_ARM[SP].w * clamp(b.y / B.z, -1.0, 1.0);
  return vec3(b.x / w, b.y, b.z / w);
}

float sdBody(vec3 r) {
  vec4 B = SP_BODY[SP];
  vec3 c = bodyLocal(r);
  if (SP == NIMBO) {
    float d = 1e3;
    for (int i = 0; i < ${NIMBO.length}; i++) d = smin(d, length(r - NIMBO_L[i].xyz) - NIMBO_L[i].w, 0.026);
    return d;
  }
  float d = sdEllipsoid(c, B.yzw) * 0.9;
  if (SP == PUDDLOP) {
    vec3 a = vec3(0.0, B.x + 0.05, 0.0), b = vec3(0.025, B.x + 0.4, -0.02);
    float tip = sdTaper(r, a, b, 0.25, 0.035);
    d = smin(d, tip, 0.1);
  } else if (SP == FUZZLE) {
    float core = sdEllipsoid(c, B.yzw * vec3(0.97, 0.95, 1.02)) * 0.9;
    float balls = 1e3;
    for (int i = 0; i < ${FUZZ.length}; i++) balls = min(balls, length(c - FUZZ[i] * B.yzw * 0.86) - 0.075);
    d = min(core, balls);
  } else if (SP == CRAGLING) {
    float pl = -1e3;
    for (int i = 0; i < ${CRAG.length}; i++) pl = max(pl, dot(c, CRAG[i]) - length(B.yzw * CRAG[i]) * 0.93);
    d = max(pl, d - 0.02);
  } else if (SP == UNIBEAN) {
    vec3 k = c;
    k.z += 0.05 * smoothstep(-0.1, 0.3, k.y);
    d = sdEllipsoid(k, B.yzw) * 0.9;
  }
  return d;
}

float sdEgg(vec3 r) {
  vec3 e = r - vec3(0.0, 0.27, 0.0);
  e.xz /= 1.0 - 0.13 * clamp(e.y / 0.28, -1.0, 1.0);
  return sdEllipsoid(e, vec3(0.215, 0.28, 0.215)) * 0.85;
}

float sdCurl(vec3 p, vec3 c, float R, float a0, float span, float r0, float r1) {
  vec3 d = p - c;
  float a = atan(d.y, d.x);
  float u = mod(a - a0, TAU);
  if (u > span) u = (u - span < TAU - u) ? span : 0.0;
  vec2 q = vec2(cos(a0 + u), sin(a0 + u)) * R;
  return length(vec3(d.xy - q, d.z)) - mix(r0, r1, u / span);
}

float sdCrystal(vec3 p, float r, float h) {
  vec2 q = abs(p.xz);
  float hx = max(q.x * 0.866025 + q.y * 0.5, q.y);
  float side = hx - r;
  float tip = (p.y - h + hx * 1.5) * 0.55;
  return max(max(side, tip), -p.y - 0.08);
}

float sdVesica(vec2 p, float r, float d) {
  p = abs(p);
  float b = sqrt(r * r - d * d);
  return ((p.y - b) * d > p.x * b) ? length(p - vec2(0.0, b)) : length(p - vec2(-d, 0.0)) - r;
}

float sdLeaf(vec3 l, float len, float hw, float th) {
  float b = len * 0.5;
  float rd = b * b / hw;
  float r = 0.5 * (rd + hw), d = 0.5 * (rd - hw);
  vec2 q = vec2(l.y, l.x - b);
  float d2 = sdVesica(q, r, d);
  float c = l.z - 0.35 * (l.x * l.x) / len;
  vec2 w = vec2(d2, abs(c) - th);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
}

vec3 leafFrame(vec3 p, vec3 base, vec3 dir, out float along) {
  vec3 t = normalize(cross(dir, vec3(0.0, 0.0, 1.0)));
  vec3 n = normalize(t * 0.45 + vec3(0.0, 0.25, 0.9));
  vec3 w = normalize(cross(n, dir));
  n = cross(dir, w);
  vec3 d = p - base;
  along = dot(d, dir);
  return vec3(along, dot(d, w), dot(d, n));
}

float gearMap(vec3 r, vec3 m, float sx, out float gid) {
  vec4 B = SP_BODY[SP];
  float top = B.x + B.z;
  vec3 hd = sx > 0.0 ? uHornL : uHornR;
  float ang = sx > 0.0 ? uGear.y : uGear.z;
  float flop = uGear.x;
  gid = sx > 0.0 ? ID_GEARL : ID_GEARR;
  if (SP == TUMBLENUB) {
    vec3 hb = vec3(0.125, 0.54, 0.02);
    return sdTaper(m, hb, hb + hd * 0.165, 0.068, 0.02);
  }
  if (SP == PUDDLOP) {
    gid = ID_GEAR;
    vec3 base = vec3(0.025, B.x + 0.37, -0.02);
    vec3 p = r - base;
    p.xy = rot2(-0.5 * flop) * p.xy;
    float stem = sdTaper(p, vec3(0.0, -0.05, 0.0), vec3(0.0, 0.02, 0.0), 0.045, 0.038);
    float curl = sdCurl(vec3(-p.x, p.yz), vec3(-0.075, 0.02, 0.0), 0.075, 0.0, 3.5, 0.038, 0.017);
    return min(stem, curl);
  }
  if (SP == SPRIG) {
    vec3 sb = vec3(0.0, top - 0.04, 0.0), st = vec3(0.0, top + 0.08, 0.01);
    float stem = sdTaper(r, sb, st, 0.022, 0.017);
    float a = 0.95 + (ang - 0.45) * 1.1;
    vec3 dir = normalize(vec3(sin(a), cos(a), 0.1));
    float along;
    vec3 l = leafFrame(m, vec3(0.008, st.y - 0.005, st.z), dir, along);
    float leaf = sdLeaf(l, 0.21, 0.052, 0.009);
    return min(stem, leaf);
  }
  if (SP == FUZZLE) {
    vec3 sb = vec3(0.09, top - 0.04, -0.02);
    vec3 tip = sb + normalize(vec3(hd.x, hd.y, -0.1)) * 0.2;
    float pom = 1e3;
    for (int i = 0; i < 7; i++) {
      float a = float(i) * 2.39996, yy = 1.0 - 2.0 * (float(i) + 0.5) / 7.0, rr = sqrt(1.0 - yy * yy);
      pom = min(pom, length(m - tip - vec3(cos(a) * rr, yy, sin(a) * rr) * 0.038) - 0.04);
    }
    return pom;
  }
  if (SP == CRAGLING) {
    gid = ID_GEAR;
    float tilt = 0.25 * flop;
    vec3 p0 = r - vec3(0.0, top - 0.04, -0.03);
    p0.xy = rot2(tilt) * p0.xy;
    p0.yz = rot2(0.08) * p0.yz;
    float d = sdCrystal(p0, 0.056, 0.26);
    vec3 p1 = r - vec3(-0.16, top - 0.06, 0.03);
    p1.xy = rot2(-0.56 + tilt) * p1.xy;
    p1.xz = rot2(0.4) * p1.xz;
    d = min(d, sdCrystal(p1, 0.045, 0.2));
    vec3 p2 = r - vec3(0.16, top - 0.07, 0.04);
    p2.xy = rot2(0.5 + tilt) * p2.xy;
    p2.xz = rot2(0.6) * p2.xz;
    d = min(d, sdCrystal(p2, 0.042, 0.18));
    return d;
  }
  if (SP == SHROOMP) {
    gid = ID_GEAR;
    vec3 c = r - vec3(0.0, 0.44, 0.0);
    c.xy = rot2(0.3 * flop) * c.xy;
    float dome = sdEllipsoid(c - vec3(0.0, -0.03, 0.0), vec3(0.45, 0.28, 0.43)) * 0.9;
    float under = -(c.y + 0.02) + 0.06 * (1.0 - dot2(c.xz / vec2(0.45, 0.43)));
    return smax(dome, under, 0.035);
  }
  if (SP == UNIBEAN) {
    gid = ID_GEAR;
    vec3 hb = vec3(0.0, top - 0.045, 0.04);
    vec3 dir = normalize(vec3(-0.6 * flop, 1.0, 0.22));
    return sdTaper(r, hb, hb + dir * 0.19, 0.055, 0.008);
  }
  gid = ID_GEAR;
  vec3 c = r - vec3(0.06, top + 0.045, 0.02);
  c.xy = rot2(-0.4 * flop) * c.xy;
  return sdCurl(c, vec3(0.0, 0.0, 0.0), 0.078, -1.5, 5.0, 0.03, 0.012);
}

float stalkMap(vec3 m, float sx) {
  vec4 B = SP_BODY[SP];
  float top = B.x + B.z;
  vec3 sb = vec3(0.09, top - 0.04, -0.02);
  vec3 hd = sx > 0.0 ? uHornL : uHornR;
  return sdTaper(m, sb, sb + normalize(vec3(hd.x, hd.y, -0.1)) * 0.19, 0.018, 0.013);
}

float creMap(vec3 p, out float id) {
  vec3 q = (uCreInv * vec4(p, 1.0)).xyz;
  vec3 r = toRef(q);
  float S = uBody.y;
  if (uEgg.x > 0.5) { id = ID_EGG; float e = sdEgg(r) * gDs * S; gA = e; gB = 1e3; gC = 1e3; return e; }
  float d = sdBody(r) * gDs;
  float dA = d, dB = 1e3, dC = 1e3;
  id = ID_BODY;
  float sx = r.x >= 0.0 ? 1.0 : -1.0;
  vec3 m = vec3(abs(r.x), r.y, r.z);
  {
    vec3 sh = SP_ARM[SP].xyz;
    float st = sx > 0.0 ? uArmS.x : uArmS.y;
    float da = sdTaper(m, sh, sh + (sx > 0.0 ? uArmL : uArmR) * ${f(ARM_LEN)} * st, 0.046, 0.039 / sqrt(max(st, 1.0))) * gDs;
    dB = min(dB, da);
    if (da < d) { d = da; id = sx > 0.0 ? ID_ARML : ID_ARMR; }
  }
  if (SP_FOOT[SP].w > 0.0) {
    float k = SP_FOOT[SP].w;
    vec3 ta = SP == UNIBEAN ? vec3(0.0, 0.16, -0.24) : vec3(0.0, 0.17, -0.25);
    float dt = sdTaper(r, ta, ta + uTailDir * 0.075 * k, 0.04 * k, 0.026 * k) * gDs;
    dB = min(dB, dt);
    if (dt < d) { d = dt; id = ID_TAIL; }
  }
  {
    vec4 FT = SP_FOOT[SP];
    float fx = q.x >= 0.0 ? 1.0 : -1.0;
    vec3 fq = vec3(abs(q.x), q.y, q.z);
    vec4 F = fx > 0.0 ? uFootL : uFootR;
    vec3 fp = fq - vec3(FT.x + (fx > 0.0 ? uArmS.z : uArmS.w), 0.07 * FT.z + F.x, FT.y + F.y);
    fp.xz = mat2(0.95534, 0.29552, -0.29552, 0.95534) * fp.xz;
    fp.yz = mat2(F.z, -F.w, F.w, F.z) * fp.yz;
    float df = sdEllipsoid(fp, vec3(0.088, 0.07, 0.108) * FT.z) * 0.9;
    dB = min(dB, df);
    if (df < d) { d = df; id = fx > 0.0 ? ID_FOOTL : ID_FOOTR; }
  }
  if (SP == FUZZLE) {
    float ds = stalkMap(m, sx) * gDs;
    dB = min(dB, ds);
    if (ds < d) { d = ds; id = ID_STALK; }
  }
  {
    float gid;
    float dg = gearMap(r, m, sx, gid) * gDs * (SP == FUZZLE ? 0.9 : 0.85);
    dC = dg;
    if (dg < d) { d = dg; id = gid; }
  }
  gA = dA * S; gB = dB * S; gC = dC * S;
  return d * S;
}

float creDist(vec3 p, out float id) {
  id = ID_BODY;
  float db = length(p - uCreBound.xyz) - uCreBound.w;
  if (db > 0.03) { gA = db; gB = db; gC = db; return db; }
  return creMap(p, id);
}

vec3 creNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  float h = 0.0012 * max(uBody.y, 0.3);
  float i;
  return normalize(k.xyy * creMap(p + k.xyy * h, i) + k.yyx * creMap(p + k.yyx * h, i) +
                   k.yxy * creMap(p + k.yxy * h, i) + k.xxx * creMap(p + k.xxx * h, i));
}

float berryMap(vec3 p, out float id) {
  id = ID_BERRY;
  gA = 1e3; gB = 1e3;
  if (uBerry.w <= 0.0) return 1e3;
  vec3 b = (p - uBerry.xyz) / uBerry.w;
  float bound = length(b - vec3(0.0, 0.08, 0.0)) - 0.13;
  if (bound > 0.05) { gA = gB = bound * uBerry.w; return gA; }
  float sq = uBerryB.y, si = 1.0 / sqrt(sq);
  b = vec3(b.x / si, b.y / sq, b.z / si);
  float d = length(b - vec3(0.0, 0.07, 0.0)) - 0.07;
  vec2 bd = vec2(sin(uBerryB.z), cos(uBerryB.z));
  vec2 bs = vec2(bd.y, -bd.x);
  if (uBerryB.x > 0.5) d = max(d, 0.045 - length(b - vec3(bd.x * 0.07 + bs.x * 0.02, 0.105, bd.y * 0.07 + bs.y * 0.02)));
  if (uBerryB.x > 1.5) d = max(d, 0.05 - length(b - vec3(bd.x * 0.07 - bs.x * 0.035, 0.045, bd.y * 0.07 - bs.y * 0.035)));
  vec3 l = b - vec3(0.0, 0.14, 0.0);
  l.xy = rot2(-0.45) * l.xy;
  float dl = sdEllipsoid(l - vec3(0.03, 0.0, 0.0), vec3(0.04, 0.013, 0.024));
  float k = uBerry.w * min(sq, si) * 0.9;
  gA = d * k;
  gB = dl * k;
  if (dl < d) { d = dl; id = ID_LEAF; }
  return d * k;
}
float berryDist(vec3 p) { float i; return berryMap(p, i); }
vec3 berryNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0012;
  return normalize(k.xyy * berryDist(p + k.xyy * h) + k.yyx * berryDist(p + k.yyx * h) +
                   k.yxy * berryDist(p + k.yxy * h) + k.xxx * berryDist(p + k.xxx * h));
}
float ballDist(vec3 p) { return uBall.w > 0.0 ? length(p - uBall.xyz) - uBall.w : 1e3; }

float crackZig(vec3 e) {
  float ph = atan(e.x, e.z + 1e-6);
  float tri = abs(fract(ph * 7.0 / PI) - 0.5) * 2.0;
  return 0.025 + 0.045 * (tri - 0.5);
}
float shellPiece(vec3 q, float top) {
  vec3 e = q - vec3(0.0, 0.27, 0.0);
  float d = abs(sdEgg(q)) - 0.011;
  float cut = (e.y - crackZig(e)) / 1.3;
  return max(d, top > 0.5 ? -cut : cut);
}
float shellDist(vec3 p) {
  if (uShell.x < 0.5) return 1e3;
  vec3 qa = (uCapInv * vec4(p, 1.0)).xyz, qb = (uCupInv * vec4(p, 1.0)).xyz;
  return min(shellPiece(qa, 1.0), shellPiece(qb, 0.0)) * uShell.y;
}
vec3 shellNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0008;
  return normalize(k.xyy * shellDist(p + k.xyy * h) + k.yyx * shellDist(p + k.yyx * h) +
                   k.yxy * shellDist(p + k.yxy * h) + k.xxx * shellDist(p + k.xxx * h));
}

float sdRoundBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float sdDisc(vec3 p, float r, float h, float rr) {
  vec2 d = vec2(length(p.xy) - r + rr, abs(p.z) - h + rr);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - rr;
}

float lolliMap(vec3 p, out float id) {
  id = ID_CANDY;
  gA = 1e3; gB = 1e3;
  if (uLolli.x < 0.5) return 1e3;
  float bound = length(p - uLolliB.xyz) - uLolliB.w;
  if (bound > 0.05) { gA = gB = bound; return bound; }
  vec3 l = (uLolliInv * vec4(p, 1.0)).xyz;
  float rc = 0.088 * uLolli.y;
  float dc = uLolli.y > 0.02 ? sdDisc(l, rc, min(0.026, rc * 0.5), min(0.014, rc * 0.3)) : 1e3;
  float ds = sdTaper(l, vec3(0.0, -max(uLolli.w, 0.1), 0.0), vec3(0.0, min(-0.004, -rc * 0.4), 0.0), 0.018, 0.018);
  gA = dc; gB = ds;
  if (ds < dc) { id = ID_STICK; return ds; }
  return dc;
}
float lolliDist(vec3 p) { float i; return lolliMap(p, i); }
vec3 lolliNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0008;
  return normalize(k.xyy * lolliDist(p + k.xyy * h) + k.yyx * lolliDist(p + k.yyx * h) +
                   k.yxy * lolliDist(p + k.yxy * h) + k.xxx * lolliDist(p + k.xxx * h));
}

float brushMap(vec3 p, out float id) {
  id = ID_BACK;
  gA = 1e3; gB = 1e3;
  if (uBrush.x < 0.5) return 1e3;
  float bound = length(p - uBrushB.xyz) - uBrushB.w;
  if (bound > 0.05) { gA = gB = bound; return bound; }
  const float K = 1.2;
  vec3 l = (uBrushInv * vec4(p, 1.0)).xyz / K;
  float back = sdRoundBox(l - vec3(0.0, 0.062, 0.0), vec3(0.125, 0.026, 0.052), 0.022) * K;
  back = min(back, sdTaper(l, vec3(0.0, 0.08, 0.0), vec3(0.0, 0.12, 0.0), 0.022, 0.026) * K);
  float bris = sdRoundBox(l - vec3(0.0, 0.02, 0.0), vec3(0.108, 0.022, 0.04), 0.008) * K;
  gA = back; gB = bris;
  if (bris < back) { id = ID_BRISTLE; return bris; }
  return back;
}
float brushDist(vec3 p) { float i; return brushMap(p, i); }
vec3 brushNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0008;
  return normalize(k.xyy * brushDist(p + k.xyy * h) + k.yyx * brushDist(p + k.yyx * h) +
                   k.yxy * brushDist(p + k.yxy * h) + k.xxx * brushDist(p + k.xxx * h));
}

float foamDist(vec3 p) {
  if (uFoamB.w <= 0.0) return 1e3;
  float bound = length(p - uFoamB.xyz) - uFoamB.w;
  if (bound > 0.05) return bound;
  float d = 1e3;
  for (int i = 0; i < ${FOAM_MAX}; i++) {
    vec4 b = uFoam[i];
    if (b.w <= 0.0) continue;
    d = smin(d, length(p - b.xyz) - b.w, 0.03);
  }
  return d;
}
vec3 foamNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.001;
  return normalize(k.xyy * foamDist(p + k.xyy * h) + k.yyx * foamDist(p + k.yyx * h) +
                   k.yxy * foamDist(p + k.yxy * h) + k.xxx * foamDist(p + k.xxx * h));
}

float litOf(vec3 n) { return dot(n, uKey.xyz) > uKey.w ? 1.0 : 0.0; }

vec2 gJx = vec2(0.0), gJy = vec2(0.0);
float penN(float d, vec2 n, float w) {
  float need = 0.51 * (abs(dot(n, gJx)) + abs(dot(n, gJy)));
  return d <= max(w, min(need, w * 2.6)) ? 1.0 : 0.0;
}
vec2 arcN(vec2 p, float w, float h) {
  float dx = abs(p.x) - w;
  if (dx > 0.0) return normalize(vec2(sign(p.x) * dx, p.y) + vec2(1e-6));
  float s = -2.0 * h * p.x / (w * w);
  return normalize(vec2(-s, 1.0));
}
vec2 segN(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  vec2 d = pa - ba * h;
  return dot(d, d) > 1e-10 ? normalize(d) : normalize(vec2(-ba.y, ba.x));
}
float arcPen(vec2 p, float w, float h, float pw) { return penN(sdArc(p, w, h), arcN(p, w, h), pw); }

vec3 paintEye(vec2 e, float side, float cu, float sc) {
  float open = uEye.x, mode = uEye.y, lid = uEye2.x, style = uLook.y;
  if (uFace.y * side > 0.5) mode = 4.0;
  if (uFace.z * side > 0.25) { mode = 0.0; open = 1.0; lid = max(lid, mix(0.9, 0.5, (abs(uFace.z) - 0.25) / 0.75)); }
  float pw = max(0.0058, uLine.w * cu);
  vec2 sz = vec2(0.047, 0.066) * uEye2.y * sc;
  bool dotty = style > 2.5, sparkle = style > 0.5 && style < 1.5, sleepy = style > 1.5 && style < 2.5;
  if (dotty) sz = vec2(0.03, 0.034) * uEye2.y * sc;
  if (sparkle) sz *= vec2(1.12, 1.1);
  if (sleepy) lid = max(lid, 0.4);
  if (mode < 0.5) {
    if (open > 0.3) {
      vec2 s2 = vec2(sz.x, sz.y * open);
      float d = sdOval(e, s2);
      float cut = s2.y * (1.0 - 1.7 * lid);
      float tilt = -0.6 * side * lid, bow = 0.6 * lid / sz.x;
      float le = e.y - cut - tilt * e.x + bow * e.x * e.x;
      float sl = tilt - 2.0 * bow * e.x;
      float lg = sqrt(1.0 + sl * sl);
      d = max(d, le / lg);
      float ink = inside(d);
      float heavy = lid > 0.3 ? 1.0 : 0.0;
      if (lid > 0.02) {
        float xo = e.x * side;
        float span = max(xo - sz.x * 1.25, -xo - sz.x * 0.95);
        ink = max(ink, penN(max(abs(le) / lg, span), normalize(vec2(-sl, 1.0)), pw));
      }
      float gr = max(0.36 * sz.x * (1.0 - 0.4 * heavy), 0.8 * cu);
      if (sparkle) gr = max(0.42 * sz.x, 0.9 * cu);
      vec2 gc = vec2(-0.3 * sz.x, min(0.38 * s2.y, cut - 0.5 * sz.x));
      float gl = (length(e - gc) < gr && open > 0.55 && d < -0.3 * cu) ? 1.0 : 0.0;
      if (dotty && sz.x < 2.2 * cu) gl = 0.0;
      float ir = 0.0;
      if (sparkle) {
        vec2 g2 = vec2(0.36 * sz.x, -0.32 * s2.y);
        if (length(e - g2) < max(0.17 * sz.x, 0.55 * cu) && d < 0.0 && open > 0.55) gl = 1.0;
        if (e.y < -0.38 * s2.y && d < -0.9 * cu && gl < 0.5) ir = 1.0;
      }
      return vec3(ink, gl, ir);
    }
    return vec3(arcPen(e - vec2(0.0, 0.004), sz.x * 0.95, -0.012, pw), 0.0, 0.0);
  }
  float w = max(sz.x, 0.04 * sc);
  if (mode < 1.5) return vec3(arcPen(e - vec2(0.0, -0.3 * w), w * 1.02, w * 1.0, pw), 0.0, 0.0);
  if (mode < 2.5) return vec3(arcPen(e - vec2(0.0, 0.05 * w), w * 1.0, -w * 0.6, pw), 0.0, 0.0);
  if (mode < 3.5) {
    float r = length(e);
    float a = atan(e.y, e.x * side + 1e-6) + uEye2.z;
    float pitch = max(sz.y, 0.05 * sc) * 0.5;
    float s = r / pitch - a / TAU;
    float d = abs(s - floor(s + 0.5)) * pitch;
    return vec3(penN(d, normalize(e + vec2(1e-6)), pw * 0.85) * inside(r - max(sz.y, 0.05 * sc) * 0.95), 0.0, 0.0);
  }
  vec2 q = vec2(e.x * side, e.y);
  vec2 a0 = vec2(0.75 * w, 0.75 * w), a1 = vec2(-0.6 * w, 0.0), a2 = vec2(0.75 * w, -0.75 * w);
  float d0 = sdSeg(q, a0, a1), d1 = sdSeg(q, a1, a2);
  vec2 n = d0 < d1 ? segN(q, a0, a1) : segN(q, a1, a2);
  return vec3(penN(min(d0, d1), vec2(n.x * side, n.y), pw), 0.0, 0.0);
}

vec2 paintMouth(vec2 m, float cu) {
  float open = uMouth.x, curve = uMouth.y, hw = 0.036 * uMouth.z;
  float pw = max(0.0046, uLine.w * cu);
  if (open < 0.08) {
    float h = -curve * max(0.011, 1.1 * cu);
    return vec2(arcPen(m - vec2(0.0, -h * 0.5), hw, h, pw), 0.0);
  }
  vec2 s = vec2(hw * (0.7 + 0.25 * open), max(0.01 + 0.034 * open, 1.2 * cu));
  vec2 c = m - vec2(0.0, -s.y * 0.55);
  float d = sdOval(c, s);
  float ink = inside(d);
  float tg = inside(sdOval(c - vec2(0.0, -s.y * 0.72), vec2(s.x * 0.72, s.y * 0.5))) * inside(d + max(0.0045, cu));
  return vec2(ink, tg * uMouth.w);
}

bool capOf(vec3 d, vec4 s) { return dot(d, s.xyz) > s.w; }

void paintEgg(vec3 r, float lit, float cu, float crack, out vec3 col) {
  col = tone(P_BODY, lit);
  vec3 e = r - vec3(0.0, 0.27, 0.0);
  vec3 u = normalize(e / vec3(0.215, 0.28, 0.215));
  for (int i = 0; i < ${SPOTS.length}; i++) if (capOf(u, SPOTS[i])) col = tone(P_ACCENT, lit);
  if (crack > 0.0) {
    float ph = atan(e.x, e.z + 1e-6);
    float d = abs(e.y - crackZig(e)) / 1.3;
    d = max(d, (abs(ph) - crack * PI) * 0.21);
    if (pen(d, max(0.006, uLine.w * cu)) > 0.5) col = uPal[P_INK];
  }
}

void paintGear(vec3 r, float lit, float pid, out vec3 col) {
  col = tone(P_ACCENT, lit);
  vec4 B = SP_BODY[SP];
  float top = B.x + B.z;
  float flop = uGear.x;
  if (SP == SHROOMP) {
    vec3 c = r - vec3(0.0, 0.44, 0.0);
    c.xy = rot2(0.3 * flop) * c.xy;
    vec3 u = normalize((c - vec3(0.0, -0.03, 0.0)) / vec3(0.45, 0.28, 0.43));
    if (c.y > -0.005) for (int i = 0; i < ${CAPSPOT.length}; i++) if (capOf(u, CAPSPOT[i])) col = tone(P_ACCENT2, lit);
  } else if (SP == UNIBEAN) {
    vec3 hb = vec3(0.0, top - 0.045, 0.04);
    vec3 dir = normalize(vec3(-0.6 * flop, 1.0, 0.22));
    vec3 d = r - hb;
    float h = dot(d, dir);
    vec3 side = normalize(cross(dir, vec3(1.0, 0.0, 0.0)));
    vec3 d2 = d - dir * h;
    float a = atan(dot(d2, cross(dir, side)), dot(d2, side));
    if (fract(a / TAU + h * 6.0) < 0.33 && h > 0.02) col = tone(P_ACCENT2, lit);
  } else if (SP == NIMBO) {
    vec3 c = r - vec3(0.06, top + 0.045, 0.02);
    c.xy = rot2(-0.4 * flop) * c.xy;
    float a = atan(c.y, c.x);
    if (c.z > 0.0 && abs(fract((length(c.xy) / 0.045) - a / TAU) - 0.5) < 0.1) col = tone(P_ACCENT2, lit);
  }
}

void faceSteps(vec3 P, vec3 n, float t) {
  vec3 rd = normalize(P - uCamPos);
  float dn = min(dot(n, rd), -0.12);
  mat3 L = mat3(uCreInv);
  vec3 sx = uCamR * (t * uPix), sy = uCamU * (t * uPix);
  gJx = toRef(L * (sx - rd * (dot(n, sx) / dn))).xy;
  gJy = toRef(L * (sy - rd * (dot(n, sy) / dn))).xy;
}

void shadeCreature(vec3 P, float t, float pid, out vec3 col) {
  vec3 n = creNormal(P);
  float lit = litOf(n);
  vec3 q = (uCreInv * vec4(P, 1.0)).xyz;
  vec3 r = toRef(q);
  float cu = t * uPix / max(uBody.y, 0.05);
  faceSteps(P, n, t);
  if (pid == ID_EGG) { paintEgg(r, lit, cu, uEgg.y, col); return; }
  if (pid == ID_GEAR || pid == ID_GEARL || pid == ID_GEARR) { paintGear(r, lit, pid, col); return; }
  col = tone(P_BODY, lit);
  if (pid != ID_BODY) return;
  vec4 B = SP_BODY[SP];
  vec3 u = normalize(bodyLocal(r) / B.yzw);
  int pat = int(uLook.x + 0.5);
  if (pat == 1) {
    vec4 bd = SP_BELLY[SP];
    if (dot(normalize(u * vec3(bd.w, 1.0, 1.0)), normalize(vec3(0.0, bd.xy))) > bd.z) col = tone(P_BELLY, lit);
  } else if (pat == 2) {
    for (int i = 0; i < ${SPOTS.length}; i++) if (capOf(u, SPOTS[i])) col = tone(P_PATTERN, lit);
  } else if (pat == 3) {
    if (SP == SHROOMP) {
      float a = atan(u.x, u.z);
      float k = fract(a / 0.5 + 0.5 + 0.05 * sin(u.y * 6.0));
      bool face = abs(a) < 0.62 && u.y > -0.5;
      if (!face && u.y < 0.75 && abs(k - 0.5) < 0.27) col = tone(P_PATTERN, lit);
    } else {
      vec3 su = u;
      float per = 0.55, wid = 0.24;
      if (SP == FUZZLE) {
        vec3 c = bodyLocal(r);
        float best = 1e3;
        for (int i = 0; i < ${FUZZ.length}; i++) {
          float d = length(c - FUZZ[i] * B.yzw * 0.86) - 0.075;
          if (d < best) { best = d; su = FUZZ[i]; }
        }
        if (best > 0.01) su = u;
        per = 0.78; wid = 0.27;
      }
      float ph = atan(su.z, su.y);
      float k = fract((0.95 - ph + 0.05 * sin(su.x * 7.0)) / per);
      float w = wid * (1.0 - smoothstep(0.35, 0.95, abs(su.x)));
      if (ph < 0.95 && ph > -2.3 && abs(k - 0.5) < w) col = tone(P_PATTERN, lit);
    }
  }
  float dirt = uLook.z;
  if (dirt > 0.0) {
    for (int i = 0; i < ${SMUDGE.length}; i++) {
      if (float(i) >= dirt * ${f(SMUDGE.length)}) break;
      vec4 s = SMUDGE[i];
      vec3 o = normalize(s.xyz + vec3(0.12, -0.08, 0.0) * (i % 2 == 0 ? 1.0 : -1.0));
      if (capOf(u, s) || dot(u, o) > s.w + 0.008) col = tone(P_DIRT, lit);
    }
  }
  if (r.z <= 0.0) return;
  vec4 F = SP_FACE[SP];
  vec2 fc = r.xy - vec2(0.0, B.x);
  float side = fc.x >= 0.0 ? 1.0 : -1.0;
  vec2 g = vec2(uEye.z * 0.03, uEye.w * 0.022);
  vec2 cs = vec2(0.046, 0.026) * (1.0 + 0.25 * uFace.x) * F.w;
  if (sdOval(vec2(abs(fc.x) - F.y * 1.74, fc.y - F.z) - g * vec2(side * 0.3, 0.3), cs) < 0.0) col = tone(P_CHEEK, lit);
  vec3 ey = paintEye(vec2(fc.x - side * F.y, fc.y - F.x) - g, side, cu, F.w);
  if (ey.x > 0.5) col = uPal[P_EYE];
  if (ey.z > 0.5) col = uPal[P_IRIS];
  if (ey.y > 0.5) col = uPal[P_GLINT];
  vec2 mo = paintMouth(fc - vec2(g.x * 0.55, F.z + g.y * 0.4), cu);
  if (mo.x > 0.5) col = uPal[P_EYE];
  if (mo.y > 0.5) col = uPal[P_TONGUE];
}

void shadeShell(vec3 P, out vec3 col) {
  vec3 n = shellNormal(P);
  vec3 qa = (uCapInv * vec4(P, 1.0)).xyz, qb = (uCupInv * vec4(P, 1.0)).xyz;
  vec3 q = shellPiece(qa, 1.0) < shellPiece(qb, 0.0) ? qa : qb;
  float lit = litOf(n);
  if (sdEgg(q) < 0.0) col = tone(P_SHELL, 1.0);
  else paintEgg(q, lit, 0.0, 0.0, col);
}

bool castAt(vec3 o) {
  vec2 h = sphHit(o, uSun, uCreBound.xyz, uCreBound.w);
  if (h.y > 0.0) {
    float t = max(h.x, 0.0);
    for (int i = 0; i < 48; i++) {
      float id;
      float d = creMap(o + uSun * t, id);
      if (d < 0.003) return true;
      t += max(d, 0.004);
      if (t > h.y) break;
    }
  }
  if (uBerry.w > 0.0) {
    vec2 b = sphHit(o, uSun, uBerry.xyz + vec3(0.0, 0.07 * uBerry.w, 0.0), 0.075 * uBerry.w);
    if (b.y > 0.0) return true;
  }
  if (uBall.w > 0.0) {
    vec2 b = sphHit(o, uSun, uBall.xyz, uBall.w);
    if (b.y > 0.0) return true;
  }
  if (uShell.x > 0.5) {
    vec2 b = sphHit(o, uSun, uShellBound.xyz, uShellBound.w * 0.6);
    if (b.y > 0.0) {
      float t = max(b.x, 0.0);
      for (int i = 0; i < 24; i++) {
        float d = shellDist(o + uSun * t);
        if (d < 0.003) return true;
        t += max(d, 0.004);
        if (t > b.y) break;
      }
    }
  }
  if (uLolli.x > 0.5) {
    vec2 b = sphHit(o, uSun, uLolliB.xyz, uLolliB.w);
    if (b.y > 0.0) {
      float t = max(b.x, 0.0);
      for (int i = 0; i < 24; i++) {
        float d = lolliDist(o + uSun * t);
        if (d < 0.003) return true;
        t += max(d, 0.004);
        if (t > b.y) break;
      }
    }
  }
  if (uBrush.x > 0.5) {
    vec2 b = sphHit(o, uSun, uBrushB.xyz, uBrushB.w);
    if (b.y > 0.0) {
      float t = max(b.x, 0.0);
      for (int i = 0; i < 24; i++) {
        float d = brushDist(o + uSun * t);
        if (d < 0.003) return true;
        t += max(d, 0.004);
        if (t > b.y) break;
      }
    }
  }
  if (uFoamB.w > 0.0) {
    vec2 b = sphHit(o, uSun, uFoamB.xyz, uFoamB.w);
    if (b.y > 0.0) {
      for (int i = 0; i < ${FOAM_MAX}; i++) {
        vec4 f = uFoam[i];
        if (f.w > 0.0 && sphHit(o, uSun, f.xyz, f.w).y > 0.0) return true;
      }
    }
  }
  return false;
}

bool contactAt(vec3 G) {
  float h = 0.075;
  vec3 q = G + vec3(0.0, h, 0.0);
  float k = h * 0.8;
  float id;
  float kc = k * max(uBody.y, 0.4);
  if (uCreBound.w > 0.0 && length(q - uCreBound.xyz) - uCreBound.w < kc && creMap(q, id) < kc) return true;
  if (ballDist(q) < k) return true;
  if (uBerry.w > 0.0 && berryDist(q) < k * 0.6 * uBerry.w) return true;
  if (uShell.x > 0.5 && shellDist(q) < k * 0.6) return true;
  if (uFoamB.w > 0.0 && foamDist(q) < k * 0.6) return true;
  return false;
}

bool faintAt(vec3 o) {
  for (int i = 0; i < ${SOAP_MAX}; i++) {
    vec4 b = uSoap[i];
    if (b.w > 0.0 && sphHit(o, uSun, b.xyz, b.w * 0.92).y > 0.0) return true;
  }
  return false;
}

float shadowAt(vec3 G) {
  vec3 o = G + vec3(0.0, 0.003, 0.0);
  float fl = 0.0;
  bool hard = castAt(o);
  if (hard) fl += 1.0;
  if (contactAt(G)) fl += 2.0;
  if (!hard && faintAt(o)) fl += 4.0;
  return fl / 255.0;
}

float lineW(float tt) { return mix(uLine.x, uLine.y, clamp((tt - uLineT.x) / (uLineT.y - uLineT.x), 0.0, 1.0)); }

bool nearAt(int i, vec2 px) { return length(px - uNear[i].xy) < uNear[i].z; }

void shadeLolli(vec3 P, float id, out vec3 col) {
  float lit = litOf(lolliNormal(P));
  if (id == ID_STICK) { col = tone(P_CREAM, lit); return; }
  vec3 l = (uLolliInv * vec4(P, 1.0)).xyz;
  float rc = 0.088 * max(uLolli.y, 0.05);
  float r = length(l.xy) / rc, a = atan(l.y, l.x) + uLolli.z;
  float k = abs(l.z) > 0.6 * min(0.026, rc * 0.5) && r < 0.9 ? fract(a / TAU * 2.0 + r * 1.35) : fract(a / TAU * 8.0);
  col = tone(k < 0.5 ? P_CANDY : P_CREAM, lit);
}

void shadeBrush(vec3 P, float id, out vec3 col) {
  float lit = litOf(brushNormal(P));
  if (id == ID_BACK) { col = tone(P_WOOD, lit); return; }
  vec3 l = (uBrushInv * vec4(P, 1.0)).xyz;
  col = tone(P_BRISTLE, fract(l.x * 26.0) < 0.5 ? lit : 0.0);
}

vec4 soapHit(vec3 ro, vec3 rd, out float tEnter, out vec3 nrm) {
  tEnter = 1e5; nrm = vec3(0.0, 1.0, 0.0);
  float kind = 0.0;
  for (int i = 0; i < ${SOAP_MAX}; i++) {
    vec4 B = uSoap[i];
    if (B.w <= 0.0) continue;
    vec3 oc = ro - B.xyz;
    float b = dot(oc, rd);
    float tc = -b;
    if (tc <= 0.0) continue;
    float perp = sqrt(max(dot(oc, oc) - b * b, 0.0));
    float cell = tc * uPix;
    float edge = (perp - B.w) / cell;
    if (edge > max(1.0, lineW(tc) * 0.75)) continue;
    float h = sqrt(max(B.w * B.w - perp * perp, 0.0));
    float te = tc - h;
    if (te >= tEnter) continue;
    float k = 0.0;
    vec3 n = vec3(0.0, 1.0, 0.0);
    if (edge > 0.0) k = 1.0;
    else {
      n = normalize(ro + rd * te - B.xyz);
      float rim = (B.w - perp) / cell;
      float glint = dot(n, normalize(vec3(-0.45, 0.62, 0.0) - rd * 0.6));
      float back = dot(n, normalize(vec3(0.5, -0.55, 0.0) - rd * 0.6));
      if (glint > 0.93) k = 2.0;
      else if (rim < max(1.2, B.w / cell * 0.16)) k = 3.0;
      else if (back > 0.9) k = 4.0;
    }
    if (k < 0.5) continue;
    kind = k; tEnter = te; nrm = n;
  }
  return vec4(kind, 0.0, 0.0, 0.0);
}

void main() {
  gSq = uBody.x; gSqI = 1.0 / sqrt(gSq); gDs = min(gSq, gSqI);
  SP = int(uBody.z + 0.5);
  vec2 px = gl_FragCoord.xy;
  vec2 ndc = (px - 0.5 * uView.zy) / uView.y;
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamF * uView.x + uCamR * ndc.x + uCamU * ndc.y);
  bool live = uView.w < 0.5;
  float tG = (live && rd.y < -1e-5) ? -ro.y / rd.y : 1e5;

  bool nC = nearAt(0, px), nB = nearAt(1, px), nBa = nearAt(2, px), nS = nearAt(3, px);
  bool nL = nearAt(4, px), nR = nearAt(5, px), nF = nearAt(6, px);
  float t0 = 1e5, t1 = -1.0;
  if (nC) { vec2 h = sphHit(ro, rd, uCreBound.xyz, uCreBound.w + 0.03); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nC = false; }
  if (nB) { vec2 h = sphHit(ro, rd, uBerry.xyz + vec3(0.0, 0.08 * uBerry.w, 0.0), 0.17 * uBerry.w); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nB = false; }
  if (nBa) { vec2 h = sphHit(ro, rd, uBall.xyz, uBall.w + 0.04); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nBa = false; }
  if (nS) { vec2 h = sphHit(ro, rd, uShellBound.xyz, uShellBound.w); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nS = false; }
  if (nL) { vec2 h = sphHit(ro, rd, uLolliB.xyz, uLolliB.w + 0.03); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nL = false; }
  if (nR) { vec2 h = sphHit(ro, rd, uBrushB.xyz, uBrushB.w + 0.03); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nR = false; }
  if (nF) { vec2 h = sphHit(ro, rd, uFoamB.xyz, uFoamB.w + 0.03); if (h.y > 0.0) { t0 = min(t0, h.x); t1 = max(t1, h.y); } else nF = false; }
  float t = max(t0, 0.0);
  float tStop = min(t1, tG);

  float mC = 1e3, mB = 1e3, mBa = 1e3, mS = 1e3, mL = 1e3, mR = 1e3, mF = 1e3;
  float tC = 1e4, tB = 1e4, tBa = 1e4, tS = 1e4, tL = 1e4, tR = 1e4, tF = 1e4;
  float mCA = 1e3, mCB = 1e3, mCC = 1e3, mBA = 1e3, mBB = 1e3, mLA = 1e3, mLB = 1e3, mRA = 1e3, mRB = 1e3;
  float hitId = -1.0;
  if (t < tStop) {
    for (int i = 0; i < 96; i++) {
      vec3 p = ro + rd * t;
      float ifp = 1.0 / (t * uPix);
      float cid = ID_BODY, bid = ID_BERRY, lid = ID_CANDY, rid = ID_BACK;
      gA = gB = gC = 1e3;
      float dC = nC ? creDist(p, cid) : 1e3;
      mCA = min(mCA, gA * ifp); mCB = min(mCB, gB * ifp); mCC = min(mCC, gC * ifp);
      gA = gB = 1e3;
      float dB = nB ? berryMap(p, bid) : 1e3;
      mBA = min(mBA, gA * ifp); mBB = min(mBB, gB * ifp);
      gA = gB = 1e3;
      float dL = nL ? lolliMap(p, lid) : 1e3;
      mLA = min(mLA, gA * ifp); mLB = min(mLB, gB * ifp);
      gA = gB = 1e3;
      float dR = nR ? brushMap(p, rid) : 1e3;
      mRA = min(mRA, gA * ifp); mRB = min(mRB, gB * ifp);
      float dBa = nBa ? ballDist(p) : 1e3;
      float dS = nS ? shellDist(p) : 1e3;
      float dF = nF ? foamDist(p) : 1e3;
      float dO = min(min(min(dC, dB), min(dBa, dS)), min(min(dL, dR), dF));
      if (dC * ifp < mC) { mC = dC * ifp; tC = t; }
      if (dB * ifp < mB) { mB = dB * ifp; tB = t; }
      if (dBa * ifp < mBa) { mBa = dBa * ifp; tBa = t; }
      if (dS * ifp < mS) { mS = dS * ifp; tS = t; }
      if (dL * ifp < mL) { mL = dL * ifp; tL = t; }
      if (dR * ifp < mR) { mR = dR * ifp; tR = t; }
      if (dF * ifp < mF) { mF = dF * ifp; tF = t; }
      if (dO * ifp < 0.15) {
        hitId = dO == dC ? cid : dO == dB ? bid : dO == dBa ? ID_BALL : dO == dS ? ID_SHELL : dO == dL ? lid : dO == dR ? rid : ID_FOAM;
        break;
      }
      t += max(dO, 0.3 / ifp);
      if (t >= tStop) break;
    }
  }

  vec3 col = vec3(0.0);
  float cover = 0.0, shadow = 0.0, depth = 1.0, fig = 0.0;
  if (hitId >= 0.0) {
    vec3 P = ro + rd * t;
    cover = 1.0;
    depth = clamp(t / 32.0, 0.0, 1.0);
    if (hitId == ID_BERRY || hitId == ID_LEAF) {
      fig = 2.0;
      col = tone(hitId == ID_LEAF ? P_LEAF : P_BERRY, litOf(berryNormal(P)));
    } else if (hitId == ID_BALL) {
      fig = 3.0;
      vec3 n = normalize(P - uBall.xyz);
      vec3 l = transpose(uBallRot) * n;
      float band = abs(l.y);
      float teal = (band > 0.3 && band < 0.78) ? 0.0 : 1.0;
      col = tone(teal > 0.5 ? P_BALLB : P_BALLA, litOf(n));
    } else if (hitId == ID_SHELL) {
      fig = 4.0;
      shadeShell(P, col);
    } else if (hitId == ID_CANDY || hitId == ID_STICK) {
      fig = 6.0;
      shadeLolli(P, hitId, col);
    } else if (hitId == ID_BACK || hitId == ID_BRISTLE) {
      fig = 7.0;
      shadeBrush(P, hitId, col);
    } else if (hitId == ID_FOAM) {
      fig = 8.0;
      col = tone(P_FOAM, litOf(foamNormal(P)));
    } else {
      fig = 1.0;
      shadeCreature(P, t, hitId, col);
    }
  } else if (live && tG < 1e4 && px.x >= uShadowBox.x && px.y >= uShadowBox.y && px.x <= uShadowBox.z && px.y <= uShadowBox.w) {
    shadow = shadowAt(ro + rd * tG);
  }

  bool inked = false;
  vec3 inkC = uPal[P_INK];
  float tPast = hitId >= 0.0 ? t - 1e-4 : 1e5;
  vec3 PH = ro + rd * t, PB = PH + rd * 0.012;
  float hid;
  if (fig != 2.0 && mB < lineW(tB) && (tB < tPast || berryDist(PB) - berryDist(PH) > -0.006)) { inked = true; inkC = uPal[P_PROPINK]; }
  if (fig != 3.0 && mBa < lineW(tBa) && (tBa < tPast || ballDist(PB) - ballDist(PH) > -0.006)) { inked = true; inkC = uPal[P_PROPINK]; }
  if (fig != 8.0 && mF < lineW(tF) && (tF < tPast || foamDist(PB) - foamDist(PH) > -0.006)) { inked = true; inkC = uPal[P_PROPINK]; }
  if (fig != 4.0 && mS < lineW(tS) && (tS < tPast || shellDist(PB) - shellDist(PH) > -0.006)) { inked = true; inkC = uPal[P_INK]; }
  if (fig != 1.0 && mC < lineW(tC) && (tC < tPast || creDist(PB, hid) - creDist(PH, hid) > -0.006)) { inked = true; inkC = uPal[P_INK]; }
  if (fig != 6.0 && mL < lineW(tL) && (tL < tPast || lolliDist(PB) - lolliDist(PH) > -0.006)) { inked = true; inkC = uPal[P_PROPINK]; }
  if (fig != 7.0 && mR < lineW(tR) && (tR < tPast || brushDist(PB) - brushDist(PH) > -0.006)) { inked = true; inkC = uPal[P_PROPINK]; }
  if (!inked && fig == 1.0 && hitId != ID_EGG) {
    float inner = 1e3;
    if (hitId == ID_BODY) inner = min(mCB, mCC);
    else if (hitId == ID_GEAR || hitId == ID_GEARL || hitId == ID_GEARR) inner = min(mCA, mCB);
    else inner = min(mCA, mCC);
    if (inner < uLine.z) { inked = true; inkC = uPal[P_INK]; }
  }
  if (!inked && fig == 2.0) {
    float inner = hitId == ID_BERRY ? mBB : mBA;
    if (inner < uLine.z) { inked = true; inkC = uPal[P_PROPINK]; }
  }
  if (!inked && fig == 6.0) {
    float inner = hitId == ID_CANDY ? mLB : mLA;
    if (inner < uLine.z) { inked = true; inkC = uPal[P_PROPINK]; }
  }
  if (!inked && fig == 7.0) {
    float inner = hitId == ID_BACK ? mRB : mRA;
    if (inner < uLine.z) { inked = true; inkC = uPal[P_PROPINK]; }
  }
  if (inked) {
    col = inkC; cover = 1.0;
    if (fig == 0.0) depth = clamp(min(min(min(tC, tB), min(tBa, tS)), min(min(tL, tR), tF)) / 32.0, 0.0, 1.0);
  }

  if (live) {
    float tE;
    vec3 sn;
    vec4 sh = soapHit(ro, rd, tE, sn);
    float tFront = cover > 0.5 ? depth * 32.0 : 1e5;
    if (sh.x > 0.5 && tE < tFront) {
      float lit = litOf(sn);
      if (sh.x < 1.5) col = uPal[P_PROPINK];
      else if (sh.x < 2.5) col = uPal[P_GLINT];
      else if (sh.x < 3.5) col = tone(P_SOAP, lit);
      else col = tone(P_SOAP, 0.0);
      cover = 1.0; fig = 5.0; depth = clamp(tE / 32.0, 0.0, 1.0);
    }
  }
  if (nonFinite(col)) { col = vec3(0.0); cover = 0.0; }
  oCol = vec4(clamp(col, 0.0, 1.0), cover);
  oAux = vec4(shadow, depth, fig / 255.0, 1.0);
}
`;

export const COMPOSITE_FRAG = `
${COMMON}
in vec2 vUv;
layout(location = 0) out vec4 oCol;
uniform sampler2D tM0, tM1, tA0, tA1, tB0, tB1, tStrip;
uniform vec4 uScene;
uniform float uNightB;
uniform vec3 uShMul;
uniform vec4 uDig;
uniform vec4 uHearts[3];
uniform vec4 uBubble, uDizzy, uBurst, uPuff, uStink;
uniform vec4 uConf[${CONFETTI_MAX}];
uniform vec4 uConf2[${CONFETTI_MAX}];
uniform float uConfN;
uniform vec4 uSpark[${SPARK_MAX}];
uniform vec4 uDrop[${DROP_MAX}];
uniform vec4 uPop[${POP_MAX}];

const int BAYER[16] = int[](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
const vec2 CELLS = vec2(${f(LCD_CELLS.x)}, ${f(LCD_CELLS.y)});

vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 quantise(vec3 s, float th) { return clamp(floor(s * uDig.x + mix(0.5, th, uDig.y)), 0.0, uDig.x) / uDig.x; }
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
void inkFill(inout vec3 col, float d, vec3 fillC, vec3 ink, float rim) {
  if (d < 0.0) col = ink;
  if (d < -rim) col = fillC;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

vec3 scene(sampler2D d, sampler2D n, vec2 uv, float k) {
  return k <= 0.0 ? texture(d, uv).rgb : k >= 1.0 ? texture(n, uv).rgb : mix(texture(d, uv).rgb, texture(n, uv).rgb, k);
}

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  ivec2 c = ivec2(ip.x, int(CELLS.y) - 1 - ip.y);
  vec2 pc = vec2(c) + 0.5;
  vec2 uv = pc / CELLS;
  float th = (float(BAYER[(c.y & 3) * 4 + (c.x & 3)]) + 0.5) / 16.0;
  vec3 bg = scene(tA0, tA1, uv, uScene.x);
  bool post = false;
  if (uScene.y >= 0.0) {
    vec2 blk = floor(vec2(c) / uDig.w);
    vec2 nb = CELLS / uDig.w;
    float jit = float(BAYER[(int(blk.y) & 3) * 4 + (int(blk.x) & 3)]) / 16.0;
    float tb = (blk.x / nb.x) * 0.78 + (blk.y / nb.y) * 0.22 + jit * 0.12;
    float p = uScene.y * 1.18;
    if (tb < p) { bg = scene(tB0, tB1, uv, uNightB); post = tb > p - 0.1; }
  }
  vec4 m0 = texelFetch(tM0, ip, 0), m1 = texelFetch(tM1, ip, 0);
  int sf = int(m1.r * 255.0 + 0.5);
  if ((sf & 1) != 0) bg *= uShMul;
  else if ((sf & 4) != 0) bg *= mix(vec3(1.0), uShMul, 0.5);
  if ((sf & 2) != 0) bg *= mix(vec3(1.0), uShMul, 0.72);
  vec3 s = post ? floor(toSrgb(bg) * 3.0 + 0.5) / 3.0 : quantise(toSrgb(bg), th);
  if (m0.a > 0.5) s = m0.rgb;
  float figD = m0.a > 0.5 ? m1.g : 2.0;
  vec3 ink = uPal[P_INK];

  for (int i = 0; i < ${CONFETTI_MAX}; i++) {
    if (float(i) >= uConfN) break;
    vec4 A = uConf[i], Bc = uConf2[i];
    if (A.z <= 0.0) continue;
    if (Bc.z > figD) continue;
    vec2 q = rot2(Bc.x) * (pc - A.xy);
    vec2 hs = vec2(A.z, A.w);
    if (abs(q.x) <= hs.x && abs(q.y) <= hs.y) s = uPal[P_CONF + int(Bc.y + 0.5)];
  }

  for (int i = 0; i < 3; i++) {
    vec4 H = uHearts[i];
    if (H.w < 0.5 || !(H.z > 0.5)) continue;
    vec2 p = (pc - H.xy) / H.z * vec2(1.0, -1.0) + vec2(0.0, 0.55);
    float d = sdHeart(p) * H.z;
    inkFill(s, d, uPal[P_HEART], ink, 1.3);
    vec2 g = (pc - H.xy) / H.z * vec2(1.0, -1.0) - vec2(-0.24, 0.2);
    if ((length(g) - 0.12) * H.z < 0.0 && d < -1.3) s = uPal[P_GLINT];
  }
  if (uBubble.z > 0.5 && uBubble.z < 400.0) {
    vec2 bc = uBubble.xy;
    float r = uBubble.z;
    if (uBubble.w > 0.5) {
      vec2 d = pc - bc;
      float ang = atan(d.y, d.x);
      float seg = abs(fract(ang / TAU * 8.0) - 0.5);
      if (abs(length(d) - r * 1.15) < 0.6 && seg < 0.22) s = uPal[P_BUBBLE];
    } else {
      float d = length(pc - bc) - r;
      if (d < 0.0) s = uPal[P_BUBBLE];
      if (d < 0.0 && d > -max(1.0, r * 0.18)) s = ink;
      if (length(pc - bc - vec2(-0.4, -0.4) * r) < max(r * 0.22, 0.75)) s = uPal[P_GLINT];
    }
  }
  if (uDizzy.w > 0.0) {
    for (int i = 0; i < 3; i++) {
      float ph = uDizzy.w + float(i) * TAU / 3.0;
      vec2 dc = uDizzy.xy + vec2(cos(ph), -sin(ph) * 0.32) * uDizzy.z;
      bool back = sin(ph) > 0.0;
      if (back && m0.a > 0.5 && m1.b * 255.0 > 0.5 && m1.b * 255.0 < 1.5) continue;
      float d = length(pc - dc) - max(2.2, uDizzy.z * 0.22);
      inkFill(s, d, uPal[P_GLINT], ink, 1.0);
    }
  }
  if (uBurst.w >= 0.0 && uBurst.z > 0.0) {
    const vec2 V[5] = vec2[](vec2(-1.1, 0.7), vec2(-0.5, 1.25), vec2(0.4, 1.3), vec2(1.0, 0.75), vec2(1.25, 0.2));
    float a = uBurst.w + 2.0, k = uBurst.z;
    float fade = clamp(1.0 - (uBurst.w - 6.0) / 4.0, 0.0, 1.0);
    for (int i = 0; i < 5; i++) {
      vec2 bc = uBurst.xy + (V[i] * 7.5 * a - vec2(0.0, 1.25 * a * a)) * k * vec2(1.0, -1.0);
      float sz = (6.4 - 0.7 * float(i % 3)) * k * fade;
      if (sz < 0.6) continue;
      vec2 q = rot2(a * (0.8 + 0.35 * float(i)) * (i % 2 == 0 ? 1.0 : -1.0) + float(i) * 1.3) * (pc - bc) / sz;
      float d = sdTri(q, vec2(-1.0, -0.62), vec2(0.95, -0.85), vec2(0.15 + 0.3 * float(i % 2), 0.95)) * sz;
      inkFill(s, d, tone(P_BODY, 1.0), ink, 1.0);
    }
  }
  if (uStink.w >= 0.0) {
    float k = uStink.z;
    for (int i = 0; i < 3; i++) {
      float rise = fract(uStink.w * 0.4 + float(i) * 0.37);
      float x0 = uStink.x + (float(i) - 1.0) * 6.5 * k;
      float y0 = uStink.y + (1.0 - float(i % 2) * 2.5 - rise * 5.0) * k;
      float yy = y0 - pc.y;
      float len = (12.0 - 3.0 * float(i % 2)) * k * (1.0 - 0.45 * rise);
      if (yy < -1.5 || yy > len + 1.5) continue;
      float x = x0 + 1.5 * k * sin(yy / (1.7 * k) + uStink.w * 2.4 + float(i) * 2.1);
      float d = max(abs(pc.x - x) - max(0.5, 0.55 * k), max(-yy, yy - len));
      inkFill(s, d - 1.0, uPal[P_STINK], ink, 1.0);
    }
  }
  for (int i = 0; i < ${POP_MAX}; i++) {
    vec4 Q = uPop[i];
    if (Q.w < 0.0 || Q.z <= 0.0) continue;
    vec2 d = pc - Q.xy;
    float R = Q.z * (1.0 + 0.28 * Q.w), len = max(1.6, Q.z * (0.42 - 0.12 * Q.w));
    float ang = atan(d.y, d.x) + 0.39;
    float seg = abs(fract(ang / TAU * 8.0) - 0.5);
    float rr = length(d);
    if (rr > R && rr < R + len && seg * rr * TAU / 8.0 < 0.75) s = ink;
    if (Q.w < 1.5 && rr > R * 0.55 && rr < R * 0.55 + 1.0 && seg < 0.18) s = uPal[P_SOAP];
  }
  for (int i = 0; i < ${DROP_MAX}; i++) {
    vec4 D = uDrop[i];
    if (D.w < 0.5) continue;
    float d = length((pc - D.xy) * vec2(1.0, 0.8)) - D.z;
    inkFill(s, d, uPal[P_SOAP], ink, 1.0);
  }
  for (int i = 0; i < ${SPARK_MAX}; i++) {
    vec4 S = uSpark[i];
    if (S.w < 0.5 || S.z < 0.6) continue;
    vec2 q = abs(pc - S.xy);
    float a = S.z, b = max(1.0, S.z * 0.24);
    float star = min(q.x / a + q.y / b, q.x / b + q.y / a) - 1.0;
    float d = star * min(a, b) * 1.35;
    inkFill(s, d - 0.5, uPal[P_GLINT], ink, 1.0);
  }
  if (uPuff.w >= 0.0) {
    float age = uPuff.w, R = uPuff.z;
    float grow = age < 2.0 ? 0.72 + 0.14 * age : 1.0;
    float brk = max(0.0, age - 5.0);
    float d = 1e3, lo = 0.0;
    for (int i = 0; i < 9; i++) {
      float a = float(i) * 2.39996 + 0.4;
      float rr = i == 0 ? 0.0 : (0.42 + 0.12 * float(i % 3)) * R * grow;
      vec2 o = vec2(cos(a), -sin(a) * 0.82) * rr * (1.0 + brk * 0.22) + vec2(0.0, -brk * brk * 0.05 * R);
      float br = R * (i == 0 ? 0.62 : 0.4 + 0.06 * float(i % 4)) * grow * clamp(1.0 - brk * (0.11 + 0.025 * float(i % 3)), 0.0, 1.0);
      if (br < 0.8) continue;
      vec2 pp = pc - uPuff.xy - o;
      float di = length(pp) - br;
      if (di < d) { d = di; lo = dot(pp / br, normalize(vec2(0.55, 0.85))) > 0.3 ? 1.0 : 0.0; }
    }
    if (d < 0.0) s = ink;
    if (d < -1.2) s = tone(P_PUFF, 1.0 - lo);
  }

  if (uDig.z > 0.5 && c.y < ${TUNE.stripCells}) {
    vec4 st = texelFetch(tStrip, ivec2(c.x, c.y), 0);
    if (st.a > 0.5) s = st.rgb;
  }
  if (uScene.z < 1.0) s = quantise(mix(uPal[P_PANEL], s, uScene.z), th);
  if (uScene.w > 0.5) s = uPal[P_WHITE];
  oCol = vec4(toLinear(s), 1.0);
}
`;

export const THUMB_FRAG = `
in vec2 vUv;
layout(location = 0) out vec4 oCol;
uniform sampler2D tSrc;
uniform int uK;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * uK;
  vec4 acc = vec4(0.0);
  for (int y = 0; y < 8; y++) {
    if (y >= uK) break;
    for (int x = 0; x < 8; x++) {
      if (x >= uK) break;
      vec4 t = texelFetch(tSrc, o + ivec2(x, y), 0);
      acc += vec4(t.rgb * t.a, t.a);
    }
  }
  acc /= float(uK * uK);
  oCol = vec4(acc.a > 0.0 ? acc.rgb / acc.a : vec3(0.0), acc.a);
}
`;
