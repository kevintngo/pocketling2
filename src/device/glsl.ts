export const NOISE = `
uvec3 pk_pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 pk_hash33(vec3 p) {
  uvec3 h = pk_pcg3(uvec3(ivec3(floor(p)) + 65536));
  return vec3(h) * (1.0 / 4294967295.0);
}
float pk_hash12(vec2 p) { return pk_hash33(vec3(p, 17.0)).x; }
vec3 pk_grad(vec3 i) { return pk_hash33(i) * 2.0 - 1.0; }

vec4 pk_noised(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec3 ga = pk_grad(i), gb = pk_grad(i + vec3(1, 0, 0)), gc = pk_grad(i + vec3(0, 1, 0)), gd = pk_grad(i + vec3(1, 1, 0));
  vec3 ge = pk_grad(i + vec3(0, 0, 1)), gf = pk_grad(i + vec3(1, 0, 1)), gg = pk_grad(i + vec3(0, 1, 1)), gh = pk_grad(i + vec3(1, 1, 1));
  float va = dot(ga, f), vb = dot(gb, f - vec3(1, 0, 0)), vc = dot(gc, f - vec3(0, 1, 0)), vd = dot(gd, f - vec3(1, 1, 0));
  float ve = dot(ge, f - vec3(0, 0, 1)), vf = dot(gf, f - vec3(1, 0, 1)), vg = dot(gg, f - vec3(0, 1, 1)), vh = dot(gh, f - vec3(1, 1, 1));
  float v = va + u.x * (vb - va) + u.y * (vc - va) + u.z * (ve - va) + u.x * u.y * (va - vb - vc + vd)
    + u.y * u.z * (va - vc - ve + vg) + u.z * u.x * (va - vb - ve + vf) + (-va + vb + vc - vd + ve - vf - vg + vh) * u.x * u.y * u.z;
  vec3 g = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga) + u.x * u.y * (ga - gb - gc + gd)
    + u.y * u.z * (ga - gc - ge + gg) + u.z * u.x * (ga - gb - ge + gf) + (-ga + gb + gc - gd + ge - gf - gg + gh) * u.x * u.y * u.z
    + du * (vec3(vb, vc, ve) - va + u.yzx * vec3(va - vb - vc + vd, va - vc - ve + vg, va - vb - ve + vf)
    + u.zxy * vec3(va - vb - ve + vf, va - vb - vc + vd, va - vc - ve + vg) + u.yzx * u.zxy * (-va + vb + vc - vd + ve - vf - vg + vh));
  return vec4(v * 1.6, g * 1.6);
}
float pk_noise(vec3 x) { return pk_noised(x).x; }
`;

export const WEAR = `
float pk_print(vec2 p, vec2 c, float ang, vec2 rad, float seed, float fw) {
  vec2 d = p - c;
  float cs = cos(ang), sn = sin(ang);
  d = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
  vec2 q = d / rad;
  float r = length(q);
  if (r > 1.4) return 0.0;
  float warp = pk_noise(vec3(d * 2.4, seed)) * 0.9 + pk_noise(vec3(d * 6.0, seed + 4.0)) * 0.25;
  vec2 e = vec2(d.x * 1.1, d.y * 0.9 + 0.1 * d.x * d.x / rad.x);
  float ridge = length(e) / 0.047 + warp * 2.2;
  float period = 0.047;
  float aa = 1.0 - smoothstep(0.18, 0.42, fw / period);
  float ridges = mix(0.5, 0.5 + 0.5 * cos(6.2831853 * ridge), aa);
  ridges *= mix(1.0, smoothstep(-0.3, 0.4, pk_noise(vec3(d * 18.0, seed + 9.0))), aa * 0.6);
  float edge = r + pk_noise(vec3(d * 3.5, seed + 2.0)) * 0.22;
  float pressure = smoothstep(1.05, 0.55, edge) * (0.55 + 0.45 * smoothstep(-0.4, 0.5, pk_noise(vec3(d * 2.0, seed + 6.0))));
  return ridges * pressure;
}

float pk_smear(vec2 p, vec2 c, vec2 dir, vec2 rad, float seed, float fw) {
  vec2 d = p - c;
  vec2 q = vec2(dot(d, dir), dot(d, vec2(-dir.y, dir.x)));
  float blob = smoothstep(1.0, 0.3, length(q / rad) + pk_noise(vec3(q * 2.0, seed)) * 0.3);
  if (blob <= 0.0) return 0.0;
  float aa = 1.0 - smoothstep(0.1, 0.3, fw / 0.02);
  float streak = 0.5 + 0.5 * pk_noise(vec3(q.x * 1.5, q.y * 38.0, seed + 1.0));
  streak = mix(0.5, streak, aa);
  return blob * streak;
}

float pk_scratches(vec2 p, float cell, float density, float fw, float seed) {
  vec2 c0 = floor(p / cell);
  float acc = 0.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 c = c0 + vec2(i, j);
    vec3 h = pk_hash33(vec3(c, seed));
    if (h.z > density) continue;
    vec3 h2 = pk_hash33(vec3(c, seed + 1.0));
    vec2 a = (c + h.xy) * cell;
    float ang = h2.x * 6.2831853;
    float len = cell * (0.3 + 1.1 * h2.y);
    vec2 dir = vec2(cos(ang), sin(ang));
    vec2 pa = p - a;
    float t = clamp(dot(pa, dir), 0.0, len);
    float dist = length(pa - dir * t);
    float w = 0.0007 + 0.0012 * h2.z;
    float cov = min(1.0, 2.0 * w / max(fw, 1e-5)) * (1.0 - smoothstep(0.0, w + fw, dist));
    cov *= smoothstep(0.0, 0.25, t / len) * smoothstep(1.0, 0.6, t / len);
    acc = max(acc, cov * (0.35 + 0.65 * h.x));
  }
  return acc;
}

float pk_dust(vec2 p, float cell, float density, float fw, float seed) {
  vec2 c = floor(p / cell);
  vec3 h = pk_hash33(vec3(c, seed));
  if (h.z > density) return 0.0;
  vec2 sp = (c + 0.15 + 0.7 * h.xy) * cell;
  float r = 0.0025 + 0.006 * pk_hash12(c + seed);
  float d = length(p - sp) + pk_noise(vec3((p - sp) * 900.0, seed)) * r * 0.3;
  float cov = 1.0 - smoothstep(r - fw * 0.5, r + fw * 0.5, d);
  return cov * min(1.0, (r * r) / max(fw * fw, 1e-9) * 2.0 + 0.0);
}
`;

export const LINT = `
float pk_dot2(vec2 v) { return dot(v, v); }

float pk_bez(vec2 pos, vec2 A, vec2 B, vec2 C) {
  vec2 a = B - A, b = A - 2.0 * B + C, c = a * 2.0, d = A - pos;
  float kk = 1.0 / dot(b, b);
  float kx = kk * dot(a, b);
  float ky = kk * (2.0 * dot(a, a) + dot(d, b)) / 3.0;
  float kz = kk * dot(d, a);
  float p = ky - kx * kx, q = kx * (2.0 * kx * kx - 3.0 * ky) + kz;
  float h = q * q + 4.0 * p * p * p;
  float res;
  if (h >= 0.0) {
    h = sqrt(h);
    vec2 x = (vec2(h, -h) - q) / 2.0;
    vec2 uv = sign(x) * pow(abs(x), vec2(1.0 / 3.0));
    float t = clamp(uv.x + uv.y - kx, 0.0, 1.0);
    res = pk_dot2(d + (c + b * t) * t);
  } else {
    float z = sqrt(-p);
    float v = acos(clamp(q / (p * z * 2.0), -1.0, 1.0)) / 3.0;
    float m = cos(v), n = sin(v) * 1.732050808;
    vec2 t = clamp(vec2(m + m, -n - m) * z - kx, 0.0, 1.0);
    res = min(pk_dot2(d + (c + b * t.x) * t.x), pk_dot2(d + (c + b * t.y) * t.y));
  }
  return sqrt(res);
}

float pk_lint(vec2 p, float id, float r, float fw, out float shade) {
  float cov = 0.0;
  shade = 0.86;
  for (int i = 0; i < 3; i++) {
    vec3 h = pk_hash33(vec3(id * 13.0 + 101.0, float(i), 3.0));
    vec3 h2 = pk_hash33(vec3(id * 13.0 + 101.0, float(i), 7.0));
    float ang = h.x * 6.2831853;
    float rad = i == 0 ? 0.64 + 0.1 * h.y : 0.84 + 0.08 * h.y;
    vec2 c = rad * vec2(cos(ang), sin(ang));
    float len = 0.08 + 0.1 * h.z;
    if (length(p - c) > len) continue;
    float fa = h2.x * 6.2831853;
    vec2 dir = vec2(cos(fa), sin(fa)), nrm = vec2(-dir.y, dir.x);
    float dist = pk_bez(p, c - dir * len * 0.5, c + nrm * (h2.y - 0.5) * len * 0.5, c + dir * len * 0.5) * r;
    float wid = 0.0012 + 0.0008 * h2.z;
    float cv = min(1.0, 2.0 * wid / fw) * (1.0 - smoothstep(wid - 0.5 * fw, wid + 0.5 * fw, dist));
    if (cv > cov) { cov = cv; shade = i == 2 ? 0.32 : 0.86; }
  }
  return cov;
}
`;
