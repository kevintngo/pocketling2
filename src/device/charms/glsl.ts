export const CH_NOISE = `
uvec3 ch_pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 ch_hash33(vec3 p) {
  uvec3 h = ch_pcg3(uvec3(ivec3(floor(p)) + 65536));
  return vec3(h) * (1.0 / 4294967295.0);
}
vec3 ch_grad(vec3 i) { return ch_hash33(i) * 2.0 - 1.0; }
vec4 ch_noised(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec3 ga = ch_grad(i), gb = ch_grad(i + vec3(1, 0, 0)), gc = ch_grad(i + vec3(0, 1, 0)), gd = ch_grad(i + vec3(1, 1, 0));
  vec3 ge = ch_grad(i + vec3(0, 0, 1)), gf = ch_grad(i + vec3(1, 0, 1)), gg = ch_grad(i + vec3(0, 1, 1)), gh = ch_grad(i + vec3(1, 1, 1));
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
float ch_noise(vec3 x) { return ch_noised(x).x; }
float ch_fade(float fw, float scale) { return 1.0 - smoothstep(0.15, 0.45, fw * scale); }
`;

export const CH_WEAR = `
float ch_scratches(vec3 p, vec3 n, float cell, float density, float fw, float seed) {
  vec3 an = abs(n);
  vec2 q = an.z > max(an.x, an.y) ? p.xy : (an.x > an.y ? p.zy : p.xz);
  vec2 c0 = floor(q / cell);
  float acc = 0.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 c = c0 + vec2(i, j);
    vec3 h = ch_hash33(vec3(c, seed));
    if (h.z > density) continue;
    vec3 h2 = ch_hash33(vec3(c, seed + 1.0));
    vec2 a = (c + h.xy) * cell;
    float ang = h2.x * 6.2831853;
    float len = cell * (0.3 + 1.1 * h2.y);
    vec2 dir = vec2(cos(ang), sin(ang));
    vec2 pa = q - a;
    float t = clamp(dot(pa, dir), 0.0, len);
    float dist = length(pa - dir * t);
    float w = 0.00035 + 0.0005 * h2.z;
    float cov = min(1.0, 2.0 * w / max(fw, 1e-5)) * (1.0 - smoothstep(0.0, w + fw, dist));
    cov *= smoothstep(0.0, 0.25, t / len) * smoothstep(1.0, 0.6, t / len);
    acc = max(acc, cov * (0.35 + 0.65 * h.x));
  }
  return acc;
}
float ch_dust(vec3 p, vec3 n, float cell, float density, float fw, float seed) {
  vec3 a = abs(n);
  float face = a.x > a.y && a.x > a.z ? 1.0 : (a.y > a.z ? 2.0 : 3.0);
  vec2 uv = face < 1.5 ? p.yz : (face < 2.5 ? p.xz : p.xy);
  vec2 c = floor(uv / cell);
  vec3 h = ch_hash33(vec3(c, face * 17.0 + seed));
  if (h.z > density) return 0.0;
  vec2 sp = (c + 0.2 + 0.6 * h.xy) * cell;
  float r = cell * (0.03 + 0.05 * fract(h.x * 7.31));
  float d = length(uv - sp);
  float cov = 1.0 - smoothstep(r - fw * 0.5, r + fw * 0.5, d);
  return cov * min(1.0, (r * r) / max(fw * fw, 1e-9) * 2.0);
}
float ch_smudge(vec3 p, float seed) {
  float a = ch_noise(p * 2.3 + seed);
  float b = ch_noise(p * vec3(9.0, 30.0, 9.0) + seed * 1.7);
  return smoothstep(0.15, 0.7, a) * (0.6 + 0.4 * b);
}
`;
