import {
  Color, CustomBlending, MeshPhysicalMaterial, NormalBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SrcColorFactor, Vector3,
  Vector4, ZeroFactor, type IUniform, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import { CH_NOISE, CH_WEAR } from './glsl';
import type { CharmKind } from './model';

const VERT_PARS = `
attribute vec4 bake;
attribute vec4 paint;
varying vec4 vBake;
varying vec4 vPaint;
varying vec3 vObj;
varying vec3 vObjN;
`;
const VERT_MAIN = `
vBake = bake;
vPaint = paint;
vObj = position;
vObjN = objectNormal;
`;

const FRAG_PARS = `
varying vec4 vBake;
varying vec4 vPaint;
varying vec3 vObj;
varying vec3 vObjN;
uniform mat3 normalMatrix;
uniform mat4 modelMatrix;
uniform float uFade;
uniform vec4 uOcc[3];
${CH_NOISE}
${CH_WEAR}
vec3 ch_srgb(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
float ch_ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float ch_sphOcc(vec3 p, vec3 n, vec4 s) {
  vec3 d = s.xyz - p;
  float l = length(d);
  if (s.w <= 0.0 || l < 1e-4) return 0.0;
  float c = dot(n, d / l);
  float k = s.w / l;
  return clamp(c * k * k, 0.0, 1.0);
}
`;

const PRELUDE = `
  if (uFade < 0.999 && ch_ign(gl_FragCoord.xy) > uFade) discard;
  vec3 chN = normalize(vObjN);
  float fw = max(length(dFdx(vObj)), length(dFdy(vObj))) + 1e-6;
  vec4 chBk = clamp(vBake, 0.0, 1.0);
  vec3 chPaint = ch_srgb(clamp(vPaint.rgb, 0.0, 1.0));
  float chParam = clamp(vPaint.a, 0.0, 1.0);
  float chAO = chBk.r;
  float chCurv = (chBk.g - 0.5) * 240.0;
  float chCav = chBk.b;
  float chThick = chBk.a * 1.6;
  diffuseColor.rgb *= chPaint;
  float chWorn = smoothstep(14.0, 55.0, chCurv) * smoothstep(-0.25, 0.55, ch_noise(vObj * 11.0 + 1.3));
  float chSmudge = ch_smudge(vObj * 1.6, 3.0);
  float chScr = ch_scratches(vObj, chN, 0.24, 0.32, fw, 4.0);
  float chDust = ch_dust(vObj, chN, 0.12, 0.07, fw, 6.0);
  vec3 chBump = chN;
`;

interface KindCode { color?: string; rough?: string; metal?: string; normal?: string; coat?: string; after?: string; occ?: string; out?: string; pars?: string; sss?: [number, number]; bounce?: number }

const BUMP = (scale: number, amp: number) => `
  {
    vec4 nz = ch_noised(vObj * ${scale.toFixed(1)});
    float fa = ch_fade(fw, ${scale.toFixed(1)});
    vec3 g = nz.yzw * ${amp.toFixed(4)} * fa;
    g -= chN * dot(g, chN);
    chBump = normalize(chBump - g);
  }
`;

const ORANGE_PEEL = `
  #ifdef USE_CLEARCOAT
  {
    vec4 a = ch_noised(vObj * 38.0);
    vec4 b = ch_noised(vObj * 95.0 + 4.0);
    vec3 g = a.yzw * 0.0022 * ch_fade(fw, 38.0) + b.yzw * 0.0012 * ch_fade(fw, 95.0);
    g -= chN * dot(g, chN);
    clearcoatNormal = normalize(normalMatrix * normalize(chN - g));
  }
  #endif
`;

const GLASS_PARS = `
vec3 ch_env(vec3 dirW, float r) {
  #if defined(ENVMAP_TYPE_CUBE_UV)
    return textureCubeUV(envMap, envMapRotation * dirW, r).rgb * envMapIntensity;
  #else
    return vec3(0.5);
  #endif
}
float ch_fresnel(float c, float ior) {
  float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
}
float ch_window(vec3 r, vec3 c, vec2 size, float soft) {
  vec3 ax = normalize(cross(vec3(0.0, 1.0, 0.0), c));
  vec3 ay = cross(c, ax);
  float d = dot(r, c);
  if (d <= 0.0) return 0.0;
  vec2 q = vec2(dot(r, ax), dot(r, ay)) / d;
  vec2 e = 1.0 - smoothstep(size * (1.0 - soft) - 0.002, size, abs(q));
  return e.x * e.y;
}
`;

const ACRYLIC_SIGMA = '0.03, 1.6, 0.8';
const ACRYLIC_THROUGH = 0.82;
const GEM_SIGMA = '0.14, 0.01, 0.11';
const GEM_THROUGH = 0.3;
const GEM_CLEAR = 0.85;

const KINDS: Record<CharmKind, KindCode> = {
  gloss: {
    color: `
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.1 + 0.015, chWorn * 0.35);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.45), chDust * 0.85);
    `,
    rough: 'roughnessFactor = mix(0.3, 0.55, chParam);',
    coat: ORANGE_PEEL,
    after: `
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(max(material.clearcoatRoughness, mix(0.028, 0.32, chParam * chParam) + geometryRoughness) + chSmudge * 0.05 + chScr * 0.28 + chWorn * 0.03 + chDust * 0.5, 0.0, 1.0);
        material.clearcoat *= 1.0 - chDust * 0.9;
      #endif
    `,
    sss: [0.32, 7.0],
  },
  rubber: {
    color: `
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.45), chDust * 0.85);
    `,
    normal: BUMP(140.0, 0.018) + BUMP(42.0, 0.008),
    rough: 'roughnessFactor = clamp(0.36 + chSmudge * 0.05 - chWorn * 0.12 + chDust * 0.3, 0.05, 1.0);',
    after: `
      #ifdef USE_SHEEN
        material.sheenColor = mix(vec3(1.0), material.diffuseColor, 0.55) * 0.55;
      #endif
    `,
    sss: [0.45, 5.0],
  },
  dough: {
    color: `
      diffuseColor.rgb *= 0.9 + 0.16 * ch_noise(vObj * 26.0) + 0.06 * ch_noise(vObj * 80.0);
    `,
    normal: BUMP(85.0, 0.05) + BUMP(24.0, 0.03),
    rough: 'roughnessFactor = 0.6;',
    occ: 'float occD = 0.3 + 0.7 * pow(max(chAO * chCav, 1e-4), 0.6);',
    bounce: 0.6,
    after: `
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + chSmudge * 0.05, 0.0, 1.0);
      #endif
    `,
    sss: [0.18, 6.0],
  },
  enamel: {
    color: `
      diffuseColor.rgb *= mix(1.12, 0.84, smoothstep(0.03, 0.12, chThick));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.45), chDust * 0.8);
    `,
    rough: 'roughnessFactor = 0.34;',
    coat: `
      #ifdef USE_CLEARCOAT
      {
        vec4 a = ch_noised(vObj * 22.0);
        vec3 g = a.yzw * 0.004 * ch_fade(fw, 22.0);
        g -= chN * dot(g, chN);
        clearcoatNormal = normalize(normalMatrix * normalize(chN - g));
      }
      #endif
    `,
    after: `
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + chSmudge * 0.04 + chScr * 0.25 + chDust * 0.5, 0.0, 1.0);
      #endif
    `,
    sss: [0.35, 22.0],
  },
  gold: {
    color: `
      float gc = clamp(chCav * mix(1.0, chAO, 0.5), 0.0, 1.0);
      diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.2, 0.95, gc));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.08 + vec3(0.02, 0.015, 0.0), chWorn * 0.5);
    `,
    normal: `
      {
        vec4 nz = ch_noised(vObj * vec3(260.0, 30.0, 260.0));
        vec3 g = nz.yzw * vec3(1.0, 0.12, 1.0) * 0.012 * ch_fade(fw, 260.0);
        g -= chN * dot(g, chN);
        chBump = normalize(chBump - g);
      }
    `,
    rough: 'roughnessFactor = clamp(0.13 + (1.0 - gc) * 0.22 - chWorn * 0.05 + chSmudge * 0.06 + chScr * 0.2 + chDust * 0.4, 0.05, 1.0);',
  },
  brass: {
    color: `
      float occl = clamp(chCav * mix(1.0, chAO, 0.85), 0.0, 1.0);
      float bn1 = ch_noise(vObj * 7.0 + 2.0), bn2 = ch_noise(vObj * 31.0 + 7.0), bn3 = ch_noise(vObj * 90.0 + 1.0);
      float recess = 1.0 - smoothstep(0.5, 0.97, occl);
      float tarnish = clamp(0.22 + 0.28 * bn1 + 0.12 * bn2, 0.0, 1.0);
      float patina = clamp(max(recess * 1.15, tarnish) + 0.08 * bn3, 0.0, 1.0);
      float polish = smoothstep(3.0, 16.0, chCurv) * (0.75 + 0.25 * bn1);
      polish = clamp(polish + 0.25 * smoothstep(0.35, 0.8, bn2) * (1.0 - recess), 0.0, 1.0);
      vec3 brass = diffuseColor.rgb;
      vec3 dark = vec3(0.028, 0.017, 0.007);
      vec3 olive = brass * vec3(0.42, 0.36, 0.24);
      vec3 bright = vec3(1.0, 0.78, 0.4);
      vec3 bc = mix(brass, olive, smoothstep(0.15, 0.5, tarnish) * 0.7);
      bc = mix(bc, dark, smoothstep(0.25, 0.95, recess) * 0.92);
      diffuseColor.rgb = mix(bc, bright, polish * 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.33, 0.3), chDust * 0.6);
    `,
    normal: BUMP(70.0, 0.03) + BUMP(190.0, 0.014),
    metal: 'metalnessFactor = mix(1.0, 0.55, smoothstep(0.3, 1.0, recess) * 0.8);',
    rough: 'roughnessFactor = clamp(mix(0.32, 0.62, max(tarnish, recess)) * (1.0 - 0.6 * polish) + chDust * 0.3 + chScr * 0.15, 0.1, 1.0);',
  },
  steel: {
    color: 'diffuseColor.rgb *= mix(0.7, 1.0, smoothstep(0.2, 0.9, chCav));',
    rough: 'roughnessFactor = clamp(0.12 + 0.05 * ch_noise(vObj * 30.0) + (1.0 - chCav) * 0.15 + chScr * 0.2, 0.05, 1.0);',
  },
  pearl: {
    pars: `
vec3 ch_pearl(float h) {
  vec3 w = max(cos(6.28318 * (h - vec3(0.0, 0.3333, 0.6667))), 0.0);
  w *= w;
  w /= max(w.x + w.y + w.z, 1e-4);
  return w.x * vec3(1.0, 0.68, 0.82) + w.y * vec3(1.0, 0.9, 0.68) + w.z * vec3(0.7, 0.8, 1.0);
}
`,
    color: `
      float nac = ch_noise(vObj * 5.0 + 3.0);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.95, 0.94), 0.5 + 0.5 * nac);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.45), chDust * 0.8);
    `,
    normal: BUMP(60.0, 0.006) + BUMP(14.0, 0.01),
    rough: 'roughnessFactor = 0.3 + chSmudge * 0.05;',
    coat: ORANGE_PEEL,
    after: `
      {
        float nv = saturate(dot(normal, normalize(vViewPosition)));
        float hue = fract(0.15 + 0.8 * (1.0 - nv) + 0.3 * ch_noise(vObj * 4.0) + 0.7 * atan(vObj.x, 1.1 - vObj.y));
        vec3 rb = ch_pearl(hue);
        vec3 lus = mix(vec3(1.0), rb, 0.6);
        float edge = pow(1.0 - nv, 1.5);
        material.diffuseContribution *= mix(vec3(1.0), lus, 0.5 + 0.45 * edge);
        material.specularColor = mix(material.specularColor, material.specularColor * lus * 1.3, 0.6);
        material.specularColorBlended = material.specularColor;
      }
      #ifdef USE_IRIDESCENCE
        float band = 0.5 + 0.5 * sin(dot(chN, vec3(5.0, 3.0, 2.0)) * 1.7 + ch_noise(vObj * 3.5) * 2.4 + vObj.y * 3.0);
        material.iridescenceThickness = mix(260.0, 460.0, band);
      #endif
      #ifdef USE_SHEEN
        {
          float nv2 = saturate(dot(normal, normalize(vViewPosition)));
          float h2 = fract(0.55 + 1.1 * (1.0 - nv2) + 0.3 * ch_noise(vObj * 3.0 + 5.0) + 0.9 * atan(vObj.x, 1.1 - vObj.y));
          vec3 rb2 = ch_pearl(h2);
          material.sheenColor = mix(vec3(1.0, 0.95, 0.96), rb2, 0.75) * 0.8;
        }
      #endif
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + chSmudge * 0.05 + chScr * 0.25 + chDust * 0.5, 0.0, 1.0);
      #endif
    `,
    sss: [0.55, 4.0],
  },
  acrylic: {
    pars: GLASS_PARS + `
#ifdef CH_REFRACT
uniform sampler2D uBg;
uniform vec4 uBgRect;
#endif
`,
    rough: 'roughnessFactor = 0.03 + chSmudge * 0.05 + chScr * 0.25;',
    out: `
      {
        mat3 R = mat3(modelMatrix);
        vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        vec3 Vw = normalize((vec4(geometryViewDir, 0.0) * viewMatrix).xyz);
        vec3 Vo = normalize(transpose(R) * Vw);
        float cI = clamp(dot(Nw, Vw), 0.0, 1.0);
        float F = min(ch_fresnel(cI, 1.49), 0.7);
        vec3 sigma = vec3(${ACRYLIC_SIGMA});
        float edge = smoothstep(0.35, 0.92, 1.0 - cI);
        float path = chThick / max(abs(Vo.z), 0.35) + edge * 1.6;
        vec3 Tb = exp(-sigma * path);
        vec3 Tm = exp(-sigma * 0.55);
        vec3 T1 = refract(-Vw, Nw, 1.0 / 1.49);
        vec3 Nb = normalize(R * normalize(vec3(chN.xy, -chN.z)));
        vec3 R2 = reflect(T1, -Nb);
        vec3 rimDir = refract(R2, -Nw, 1.49);
        if (dot(rimDir, rimDir) < 1e-5) rimDir = reflect(R2, -Nw);
        vec3 irr = 0.6 * ch_env(Nw, 1.0) + 0.4 * ch_env(-Nw, 1.0);
        float thick = smoothstep(0.1, 0.62, chThick);
        vec3 inner = ch_env(normalize(rimDir), 0.22) * Tb * (0.08 + 0.4 * edge);
        vec3 pink = vec3(1.0, 0.3, 0.52);
        vec3 glow = irr * pink * (0.06 + 0.12 * thick) * (0.6 + 0.4 * chAO);
        vec2 tp = vObj.xy - vec2(0.0, -0.8);
        float tip = exp(-dot(tp, tp) / 0.045);
        vec3 tipGlow = (ch_env(-Vw, 0.45) + irr) * mix(pink, vec3(1.0), 0.35) * tip * 0.6;
        vec3 rimGlow = irr * pink * pink * edge * 0.5;
        vec3 Nv = normalize(normal);
        vec3 Rv = reflect(-normalize(geometryViewDir), Nv);
        float win = ch_window(Rv, normalize(vec3(-0.42, 0.5, 0.76)), vec2(0.1, 0.07), 0.2);
        float win2 = ch_window(Rv, normalize(vec3(0.5, -0.5, 0.71)), vec2(0.26, 0.16), 0.8);
        float dust = chDust * 0.35 * (1.0 - edge);
        vec3 lit = (inner + glow + tipGlow + rimGlow);
        vec3 col = outgoingLight + (1.0 - F) * lit + vec3(1.0, 0.98, 0.97) * (win * 3.0 + win2 * 0.45);
        col = mix(col, vec3(0.5, 0.48, 0.45) * ch_env(Nw, 1.0), dust);
        vec3 Tbg = Tb * (1.0 - F) * ${ACRYLIC_THROUGH.toFixed(3)} * (1.0 - dust);
        #ifdef CH_REFRACT
          vec2 suv = (gl_FragCoord.xy - uBgRect.xy) / uBgRect.zw;
          vec2 off = -Nv.xy * (0.03 + 0.05 * thick);
          vec3 bg = texture2D(uBg, clamp(suv + off, vec2(0.002), vec2(0.998))).rgb;
          float bl = dot(bg, vec3(0.2126, 0.7152, 0.0722));
          float cool = smoothstep(0.05, 0.5, (0.5 * (bg.g + bg.b) - bg.r) / max(bl, 1e-3));
          bg = mix(vec3(bl), bg, mix(1.0, 0.25, cool));
          col += (1.0 - F) * irr * pink * (0.22 + 0.25 * thick) * cool;
          Tbg *= 1.0 - 0.4 * cool;
          gl_FragColor = vec4(col + bg * Tbg, 1.0);
        #else
          gl_FragColor = vec4(col, clamp(1.0 - min(Tbg.r, min(Tbg.g, Tbg.b)), 0.0, 1.0));
        #endif
      }
    `,
  },
  gem: {
    pars: GLASS_PARS + `
#ifdef CH_REFRACT
uniform sampler2D uBg;
uniform vec4 uBgRect;
#endif
uniform vec4 uPlanes[64];
uniform int uPlaneCount;
vec3 ch_exit(inout vec3 P, vec3 D, out float t) {
  float tmin = 1e9;
  vec3 nE = vec3(0.0, 0.0, -1.0);
  for (int k = 0; k < 64; k++) {
    if (k >= uPlaneCount) break;
    vec4 pl = uPlanes[k];
    float dn = dot(pl.xyz, D);
    if (dn > 1e-4) {
      float tt = (pl.w - dot(pl.xyz, P)) / dn;
      if (tt < tmin) { tmin = tt; nE = pl.xyz; }
    }
  }
  t = max(tmin, 0.0);
  P += D * t;
  return nE;
}
float ch_exitF(float cE, float eta) {
  float s2 = eta * eta * max(0.0, 1.0 - cE * cE);
  if (s2 >= 1.0) return 1.0;
  float cT = sqrt(1.0 - s2);
  float f0 = pow((eta - 1.0) / (eta + 1.0), 2.0);
  return f0 + (1.0 - f0) * pow(1.0 - cT, 5.0);
}
vec3 ch_rainbow(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
`,
    normal: `
      float chEdge = 0.0;
      vec3 chSmoothN = chN;
      {
        float best = -1e9, second = -1e9;
        vec3 fn = chN;
        for (int k = 0; k < 64; k++) {
          if (k >= uPlaneCount) break;
          vec4 pl = uPlanes[k];
          float dd = dot(pl.xyz, vObj) - pl.w;
          if (dd > best) { second = best; best = dd; fn = pl.xyz; }
          else if (dd > second) second = dd;
        }
        if (best > -0.03 && dot(fn, chN) > 0.4) {
          chBump = fn; chN = fn;
          chEdge = 1.0 - smoothstep(0.0, 0.004 + fw * 1.5, best - second);
        }
      }
    `,
    rough: 'roughnessFactor = 0.025 + chSmudge * 0.04 + chScr * 0.25;',
    out: `
      {
        mat3 R = mat3(modelMatrix);
        vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        vec3 Vw = normalize((vec4(geometryViewDir, 0.0) * viewMatrix).xyz);
        float cI = clamp(dot(Nw, Vw), 0.0, 1.0);
        float F = ch_fresnel(cI, 1.56);
        vec3 D = normalize(transpose(R) * refract(-Vw, Nw, 1.0 / 1.56));
        vec3 P = vObj - chN * 0.002;
        vec3 sigma = vec3(${GEM_SIGMA});
        float travel = 0.0, energy = 1.0 - F, rgh = 0.02, clear = 0.0;
        vec3 acc = vec3(0.0);
        #ifdef CH_REFRACT
          vec2 suv = (gl_FragCoord.xy - uBgRect.xy) / uBgRect.zw;
          vec3 Vv = normalize(geometryViewDir);
        #endif
        for (int b = 0; b < 3; b++) {
          float t;
          vec3 nE = ch_exit(P, D, t);
          travel += t;
          vec3 ab = exp(-sigma * travel);
          float cE = dot(D, nE);
          vec3 oG = refract(D, -nE, 1.56);
          if (dot(oG, oG) > 1e-5) {
            vec3 oR = refract(D, -nE, 1.548), oB = refract(D, -nE, 1.574);
            if (dot(oR, oR) < 1e-5) oR = oG;
            if (dot(oB, oB) < 1e-5) oB = oG;
            float Fe = ch_exitF(cE, 1.56);
            vec3 eG = normalize(R * oG);
            float w = energy * (1.0 - Fe);
            float back = smoothstep(0.15, -0.35, dot(eG, Vw));
            vec3 c = vec3(ch_env(normalize(R * oR), rgh).r, ch_env(eG, rgh).g, ch_env(normalize(R * oB), rgh).b);
            float lum = dot(c, vec3(0.3, 0.55, 0.15));
            c = c * (0.03 + 2.6 * smoothstep(0.1, 1.3, lum)) + ch_env(eG, 0.7) * 0.6;
            c *= 1.0 - 0.75 * smoothstep(0.85, 0.985, dot(eG, Vw));
            acc += w * (1.0 - back) * c * ab;
            #ifdef CH_REFRACT
              vec3 ev = (viewMatrix * vec4(eG, 0.0)).xyz;
              vec3 bgc = texture2D(uBg, clamp(suv + (ev.xy + Vv.xy) * 0.18, vec2(0.002), vec2(0.998))).rgb;
              acc += w * back * bgc * ab * ${GEM_CLEAR.toFixed(3)};
            #else
              clear += w * back * dot(ab, vec3(0.3333)) * ${GEM_CLEAR.toFixed(3)};
            #endif
            energy *= Fe;
          }
          D = reflect(D, -nE);
          rgh += 0.03;
        }
        acc += energy * ch_env(normalize(R * D), 0.45) * exp(-sigma * (travel + 0.5)) * 0.3;
        vec3 irr = 0.5 * ch_env(Nw, 1.0) + 0.5 * ch_env(-Nw, 1.0);
        vec3 body = irr * exp(-sigma * 1.4) * 0.06;
        vec3 Rs = reflect(-Vw, normalize(R * chSmoothN));
        vec3 glint = ch_env(Rs, 0.03) * mix(vec3(1.0), ch_rainbow(dot(Rs, vec3(2.1, 1.3, 0.7)) * 1.5 + vObj.y * 3.0), 0.6) * chEdge * 1.1;
        vec3 Nv = normalize(normal);
        vec3 Rv = reflect(-normalize(geometryViewDir), Nv);
        float wins = ch_window(Rv, normalize(vec3(-0.3, 0.74, 0.6)), vec2(0.42, 0.26), 0.45)
          + ch_window(Rv, normalize(vec3(0.5, 0.78, 0.44)), vec2(0.14, 0.14), 0.6) * 0.6
          + ch_window(Rv, normalize(vec3(0.2, -0.85, 0.5)), vec2(0.5, 0.3), 0.8) * 0.3;
        vec3 col = outgoingLight + acc + body + glint + vec3(0.98, 1.0, 0.98) * wins * 2.6;
        col = mix(col, vec3(0.5, 0.48, 0.45) * ch_env(Nw, 1.0), chDust * 0.5);
        #ifdef CH_REFRACT
          gl_FragColor = vec4(col, 1.0);
        #else
          gl_FragColor = vec4(col, clamp(1.0 - clear * (1.0 - chDust * 0.5), 0.0, 1.0));
        #endif
      }
    `,
  },
};

const FILTER_VERT = `
attribute vec4 bake;
varying vec3 vN;
varying vec3 vW;
varying vec3 vON;
varying vec3 vOV;
varying float vThick;
void main() {
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vON = normal;
  vOV = transpose(mat3(modelMatrix)) * (cameraPosition - vW);
  vThick = clamp(bake.a, 0.0, 1.0) * 1.6;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
}`;

const FILTER_FRAG = `
uniform float uFade;
uniform vec3 sigma;
uniform float ior;
uniform float gem;
uniform float through;
varying vec3 vN;
varying vec3 vW;
varying vec3 vON;
varying vec3 vOV;
varying float vThick;
float ch_ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  if (uFade < 0.999 && ch_ign(gl_FragCoord.xy) > uFade) discard;
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float c = clamp(dot(N, V), 0.0, 1.0);
  float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  float F = f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
  if (gem < 0.5) F = min(F, 0.7);
  vec3 T;
  if (gem > 0.5) {
    T = exp(-sigma * 1.2) * through;
  } else {
    vec3 Vo = normalize(vOV);
    float edge = smoothstep(0.35, 0.92, 1.0 - c);
    T = exp(-sigma * (vThick / max(abs(Vo.z), 0.35) + edge * 1.6)) * through;
  }
  T *= 1.0 - F;
  gl_FragColor = vec4(mix(vec3(1.0), T, uFade), 1.0);
}`;

export const CHARM_KINDS: CharmKind[] = ['gloss', 'rubber', 'dough', 'enamel', 'gold', 'brass', 'steel', 'pearl', 'acrylic', 'gem'];

export const GLASS_KINDS: CharmKind[] = ['acrylic', 'gem'];
export const FILTER_KINDS: CharmKind[] = ['acrylic'];

export interface CharmMaterials {
  get(kind: CharmKind): MeshPhysicalMaterial;
  create(kind: CharmKind): MeshPhysicalMaterial;
  filter(kind: CharmKind): ShaderMaterial;
  refract(kind: CharmKind, bg: IUniform, rect: IUniform): MeshPhysicalMaterial;
  setPlanes(planes: number[][]): void;
  dispose(): void;
}

function patch(mat: MeshPhysicalMaterial, kind: CharmKind, shared: Record<string, IUniform>, variant = '') {
  const k = KINDS[kind];
  mat.customProgramCacheKey = () => 'charm-' + kind + variant;
  mat.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uFade = mat.userData.fade;
    sh.uniforms.uOcc = mat.userData.occ;
    if (mat.userData.bg) { sh.uniforms.uBg = mat.userData.bg; sh.uniforms.uBgRect = mat.userData.bgRect; }
    if (kind === 'gem') { sh.uniforms.uPlanes = shared.uPlanes; sh.uniforms.uPlaneCount = shared.uPlaneCount; }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    const sss = k.sss ? `
      {
        vec3 irrB = getIBLIrradiance(-geometryNormal);
        float tr = exp(-chThick * ${k.sss[1].toFixed(2)});
        reflectedLight.indirectDiffuse += irrB * BRDF_Lambert(material.diffuseContribution * material.diffuseContribution) * tr * ${k.sss[0].toFixed(3)};
      }` : '';
    let fs = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <envmap_physical_pars_fragment>', '#include <envmap_physical_pars_fragment>\n' + (k.pars ?? ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PRELUDE + (k.color ?? '') + (k.normal ?? ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (k.rough ?? ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (k.metal ?? ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normalMatrix * chBump);\n')
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n' + (k.coat ?? ''))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + (k.after ?? ''))
      .replace('#include <aomap_fragment>', `
        {
          ${k.occ ?? 'float occD = 0.12 + 0.88 * pow(max(chAO * chCav, 1e-4), 0.75);'}
          float prox = 1.0;
          {
            vec3 Pw = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
            vec3 Nw0 = normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz);
            for (int i = 0; i < 3; i++) prox *= 1.0 - 0.8 * ch_sphOcc(Pw, Nw0, uOcc[i]);
          }
          occD *= prox;
          float dotNV = saturate(dot(geometryNormal, geometryViewDir));
          reflectedLight.indirectDiffuse *= occD;
          reflectedLight.indirectSpecular *= computeSpecularOcclusion(dotNV, occD, material.roughness);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= computeSpecularOcclusion(dotNV, mix(1.0, occD, 0.85), material.clearcoatRoughness);
          #endif
          #ifdef USE_SHEEN
            sheenSpecularIndirect *= occD;
          #endif
          reflectedLight.indirectDiffuse += (1.0 - occD) * getIBLIrradiance(geometryViewDir) * BRDF_Lambert(material.diffuseContribution * material.diffuseContribution) * ${(k.bounce ?? 0.3).toFixed(3)};
          ${sss}
        }
      `);
    if (k.out) fs = fs.replace('#include <opaque_fragment>', k.out);
    sh.fragmentShader = fs;
  };
  return mat;
}

function premultiplied(m: MeshPhysicalMaterial) {
  m.blending = CustomBlending;
  m.blendSrc = OneFactor; m.blendDst = OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = OneFactor; m.blendDstAlpha = OneMinusSrcAlphaFactor;
  return m;
}

function additive(m: MeshPhysicalMaterial) {
  m.blending = CustomBlending;
  m.blendSrc = OneFactor; m.blendDst = OneFactor;
  m.blendSrcAlpha = OneFactor; m.blendDstAlpha = OneMinusSrcAlphaFactor;
  return m;
}

export function makeCharmMaterials(env: Texture): CharmMaterials {
  const shared: Record<string, IUniform> = {
    uPlanes: { value: Array.from({ length: 64 }, () => new Vector4(0, 0, 1, 1e3)) },
    uPlaneCount: { value: 0 },
  };
  const base = { envMap: env, envMapIntensity: 1 };
  const make: Record<CharmKind, () => MeshPhysicalMaterial> = {
    gloss: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.35, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, specularIntensity: 0.5, ior: 1.5 }),
    rubber: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.38, metalness: 0, specularIntensity: 0.62, sheen: 0.5, sheenRoughness: 0.42, sheenColor: new Color(1, 1, 1) }),
    dough: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.6, metalness: 0, specularIntensity: 0.35, clearcoat: 0.32, clearcoatRoughness: 0.26 }),
    enamel: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.34, metalness: 0, specularIntensity: 0.4, clearcoat: 1, clearcoatRoughness: 0.025 }),
    gold: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.14, metalness: 1 }),
    brass: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.42, metalness: 1 }),
    steel: () => new MeshPhysicalMaterial({ ...base, color: 0xffffff, roughness: 0.13, metalness: 1 }),
    pearl: () => new MeshPhysicalMaterial({
      ...base, color: 0xffffff, roughness: 0.34, metalness: 0, specularIntensity: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.12,
      iridescence: 0.42, iridescenceIOR: 1.35, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 460, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new Color(1, 0.92, 0.95),
    }),
    acrylic: () => additive(new MeshPhysicalMaterial({ ...base, color: 0x000000, roughness: 0.035, metalness: 0, ior: 1.49, specularIntensity: 0.45, transparent: true })),
    gem: () => premultiplied(new MeshPhysicalMaterial({ ...base, color: 0x000000, roughness: 0.02, metalness: 0, ior: 1.56, specularIntensity: 1, transparent: true })),
  };
  const cache = new Map<CharmKind, MeshPhysicalMaterial>();
  const live = new Set<MeshPhysicalMaterial | ShaderMaterial>();
  const create = (kind: CharmKind) => {
    const m = make[kind]();
    m.name = 'charm-' + kind;
    m.userData.fade = { value: 1 };
    m.userData.occ = { value: [new Vector4(), new Vector4(), new Vector4()] };
    patch(m, kind, shared);
    return m;
  };
  return {
    get(kind) {
      let m = cache.get(kind);
      if (!m) { m = create(kind); cache.set(kind, m); }
      return m;
    },
    create(kind) {
      const m = create(kind);
      live.add(m);
      m.addEventListener('dispose', () => live.delete(m));
      return m;
    },
    filter(kind) {
      const gem = kind === 'gem';
      const sig = (gem ? GEM_SIGMA : ACRYLIC_SIGMA).split(',').map(Number);
      const m = new ShaderMaterial({
        name: 'charm-filter-' + kind,
        uniforms: {
          uFade: { value: 1 },
          sigma: { value: new Vector3(sig[0], sig[1], sig[2]) },
          ior: { value: gem ? 1.56 : 1.49 },
          gem: { value: gem ? 1 : 0 },
          through: { value: gem ? GEM_THROUGH : ACRYLIC_THROUGH },
        },
        vertexShader: FILTER_VERT,
        fragmentShader: FILTER_FRAG,
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: ZeroFactor, blendDst: SrcColorFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      });
      m.userData.fade = m.uniforms.uFade;
      m.userData.occ = { value: [new Vector4(), new Vector4(), new Vector4()] };
      live.add(m);
      m.addEventListener('dispose', () => live.delete(m));
      return m;
    },
    refract(kind, bg, rect) {
      const m = make[kind]();
      m.name = 'charm-' + kind + '-refract';
      m.blending = NormalBlending;
      m.transparent = false;
      m.defines = { CH_REFRACT: '' };
      m.userData.fade = { value: 1 };
      m.userData.occ = { value: [new Vector4(), new Vector4(), new Vector4()] };
      m.userData.bg = bg;
      m.userData.bgRect = rect;
      patch(m, kind, shared, '-refract');
      live.add(m);
      m.addEventListener('dispose', () => live.delete(m));
      return m;
    },
    setPlanes(planes) {
      const arr = shared.uPlanes.value as Vector4[];
      planes.slice(0, 64).forEach((p, i) => arr[i].set(p[0], p[1], p[2], p[3]));
      shared.uPlaneCount.value = Math.min(64, planes.length);
    },
    dispose() {
      for (const m of [...live]) m.dispose();
      for (const m of cache.values()) m.dispose();
      cache.clear();
    },
  };
}
