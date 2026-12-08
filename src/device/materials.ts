import {
  Color, CustomBlending, Vector2, Vector4, MeshPhysicalMaterial, OneFactor, OneMinusSrcAlphaFactor,
  type WebGLProgramParametersWithUniforms, type IUniform,
} from 'three';
import { NOISE, WEAR, LINT } from './glsl';
import type { Dims, KeyDims } from './shape';
import type { KeyPrint } from './print';
import type { KeyId } from '../contract';

type Kind = 'gloss' | 'grain' | 'satin' | 'rubber' | 'steel' | 'zinc' | 'lens' | 'mask';

export const KEY_COLOURS = ['#F47C66', '#F2BC3A', '#B591E8'] as const;
export const INK = '#221B26';

export const LIGHT = {
  keyFall: 1,
  keyPower: 4.2,
  window: 0.24,
  windowSize: [0.95, 0.62, 0.25, 0.13] as const,
  windowOffset: 26,
};

export const shared: Record<string, IUniform> = {
  uLensRect: { value: new Vector4(0, 1.9, 3.6, 2.25) },
  uLensR: { value: 0.42 },
  uLensBox: { value: new Vector4(0, 1.5, 82, 1.4) },
  uLensWin: { value: new Vector4(0, 0, LIGHT.windowOffset, LIGHT.window) },
  uLensWinSize: { value: new Vector4(...LIGHT.windowSize) },
  uKeyPos: { value: new Vector4(-20, 23, 46, LIGHT.keyFall) },
};

const VERT_PARS = `
attribute vec4 bake;
varying vec4 vBake;
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vWorldP;
`;
const VERT_MAIN = `
vBake = bake;
vObj = position;
vObjN = objectNormal;
vWorldP = (modelMatrix * vec4(position, 1.0)).xyz;
`;

const SITE_WEAR: Record<string, string> = {
  front: `
    oil += pk_print(p2, vec2(4.15, -2.6), 1.15, vec2(0.66, 0.82), 3.0, fw) * 0.85;
    oil += pk_print(p2, vec2(-4.2, 3.7), -0.5, vec2(0.6, 0.74), 7.0, fw) * 0.5;
    oil += pk_print(p2, vec2(20.35, -1.2), 0.1, vec2(0.64, 0.8), 11.0, fw) * 0.8;
    oil += pk_smear(p2, vec2(-2.2, 4.9), normalize(vec2(1.0, -0.2)), vec2(1.5, 0.35), 5.0, fw) * 0.6;
    oil += pk_smear(p2, vec2(2.6, -4.85), normalize(vec2(1.0, 0.25)), vec2(1.2, 0.3), 9.0, fw) * 0.5;
    scr = pk_scratches(p2, 0.55, 0.42, fw, 1.0);
    scr = max(scr, pk_scratches(p2 * vec2(1.0, 0.7) + 3.0, 0.9, 0.25, fw, 2.0));
    dust = pk_dust(p2, 0.33, 0.13, fw, 4.0);
  `,
  plate: `
    oil += pk_print(p2, vec2(-3.7, 4.35), 0.6, vec2(0.55, 0.68), 13.0, fw) * 0.55;
    oil += pk_print(p2, vec2(3.6, -4.45), -0.4, vec2(0.6, 0.72), 15.0, fw) * 0.5;
    oil += pk_smear(p2, vec2(0.4, -4.5), normalize(vec2(1.0, 0.1)), vec2(1.6, 0.3), 21.0, fw) * 0.45;
    scr = pk_scratches(p2, 0.5, 0.3, fw, 5.0) * 0.7;
    dust = pk_dust(p2, 0.3, 0.12, fw, 6.0);
  `,
  lens: `
    oil += pk_print(p2, vec2(2.4, 1.25), 2.3, vec2(0.6, 0.76), 17.0, fw) * 0.75;
    oil += pk_smear(p2, vec2(-1.6, 3.3), normalize(vec2(1.0, 0.45)), vec2(1.4, 0.32), 19.0, fw) * 0.7;
    scr = pk_scratches(p2, 0.6, 0.3, fw, 7.0) * 0.8;
    dust = pk_dust(p2, 0.28, 0.16, fw, 8.0);
  `,
  back: `
    oil += pk_print(p2, vec2(-1.6, 1.4), 0.4, vec2(0.7, 0.86), 23.0, fw) * 0.9;
    oil += pk_print(p2, vec2(2.1, -3.4), -0.9, vec2(0.64, 0.78), 29.0, fw) * 0.6;
    scr = pk_scratches(p2, 0.7, 0.3, fw, 9.0) * 0.6;
    dust = pk_dust(p2, 0.3, 0.07, fw, 10.0);
  `,
  steel: `
    oil += pk_smear(p2, vec2(-2.8, 4.2), normalize(vec2(1.0, 0.0)), vec2(1.0, 0.3), 31.0, fw) * 0.7;
    scr = pk_scratches(p2, 0.3, 0.5, fw, 33.0);
  `,
  button: `
    dust = pk_dust(p2, 0.16, 0.06, fw, 12.0);
  `,
  none: '',
};

const HAZE: Record<string, number> = { front: 0.025 };

interface PatchOpts { kind: Kind; site: string }

function patch(mat: MeshPhysicalMaterial, o: PatchOpts) {
  const kind = o.kind;
  mat.customProgramCacheKey = () => `pk2-${kind}-${o.site}`;
  mat.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms) => {
    sh.uniforms.uKeyPos = shared.uKeyPos;
    if (kind === 'lens') {
      sh.uniforms.uLensRect = shared.uLensRect; sh.uniforms.uLensR = shared.uLensR; sh.uniforms.uLensBox = shared.uLensBox;
      sh.uniforms.uLensWin = shared.uLensWin; sh.uniforms.uLensWinSize = shared.uLensWinSize;
    }
    if (kind === 'rubber') {
      const u = mat.userData;
      Object.assign(sh.uniforms, { uSink: u.sink, uKey: u.key, uInk: u.ink, uCell: u.cell, tLabelA: u.labelA, tLabelB: u.labelB, uLabelMix: u.labelMix });
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);

    const pars = `
      varying vec4 vBake;
      varying vec3 vObj;
      varying vec3 vObjN;
      varying vec3 vWorldP;
      uniform mat3 normalMatrix;
      uniform vec4 uKeyPos;
      ${kind === 'lens' ? 'uniform mat4 modelMatrix; uniform vec4 uLensRect, uLensBox, uLensWin, uLensWinSize; uniform float uLensR;' : ''}
      ${kind === 'rubber' ? 'uniform vec2 uSink; uniform vec4 uKey, uCell; uniform vec3 uInk; uniform sampler2D tLabelA, tLabelB; uniform float uLabelMix;' : ''}
      ${NOISE}
      ${WEAR}
      ${kind === 'rubber' ? LINT : ''}
      ${kind === 'rubber' ? `
      float pk_label(vec2 uv) {
        if (uLabelMix < 0.001) return texture2D(tLabelA, uv).r;
        if (uLabelMix > 0.999) return texture2D(tLabelB, uv).r;
        return mix(texture2D(tLabelA, uv).r, texture2D(tLabelB, uv).r, uLabelMix);
      }` : ''}
    `;
    const prelude = `
      vec3 pkN = normalize(vObjN);
      float fw = max(length(dFdx(vObj)), length(dFdy(vObj))) + 1e-6;
      vec2 p2 = abs(pkN.z) > 0.55 ? vObj.xy : (abs(pkN.x) > abs(pkN.y) ? vec2(vObj.z * sign(pkN.x) + (pkN.x > 0.0 ? 20.0 : 40.0), vObj.y) : vec2(vObj.x, vObj.z + (pkN.y > 0.0 ? 60.0 : 80.0)));
      if (pkN.z < -0.55) p2.x = -p2.x;
      float oil = 0.0, scr = 0.0, dust = 0.0;
      ${SITE_WEAR[o.site] ?? ''}
      oil = clamp(oil, 0.0, 1.0);
      float lap = (vBake.g - 0.5) * 60.0;
      float worn = smoothstep(7.0, 22.0, lap) * smoothstep(-0.2, 0.6, pk_noise(vObj * 4.0 + 1.3));
      vec3 pkBump = pkN;
      float pkRough = 0.0;
      float pkGlow = 0.0;
    `;
    let color = '', rough = '', normalCode = '', coatCode = '', after = '', emissive = '';
    if (kind === 'gloss') {
      color = `
        {
          float nv = saturate(dot(normalize(normalMatrix * pkN), normalize(vViewPosition)));
          float turn = clamp((1.0 - nv) * 2.4, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, pow(diffuseColor.rgb, vec3(1.3)) * 0.92, turn * 0.55);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + 0.025, worn * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.5, 0.47), dust * 0.9);
        diffuseColor.rgb += scr * 0.012;
      `;
      coatCode = `
        #ifdef USE_CLEARCOAT
        {
          vec4 a = pk_noised(vObj * 7.0);
          vec4 b = pk_noised(vObj * 19.0 + 4.0);
          float fa = 1.0 - smoothstep(0.12, 0.4, fw * 7.0);
          float fb = 1.0 - smoothstep(0.12, 0.4, fw * 19.0);
          vec3 g = a.yzw * 0.0017 * fa + b.yzw * 0.001 * fb;
          g -= pkN * dot(g, pkN);
          clearcoatNormal = normalize(normalMatrix * normalize(pkN - g));
        }
        #endif
      `;
      after = `
        #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + oil * 0.2 + scr * 0.35 + worn * 0.06 + dust * 0.5, 0.0, 1.0);
        material.clearcoat *= 1.0 - dust * 0.9;
        #endif
        material.roughness = clamp(material.roughness + dust * 0.5, 0.0, 1.0);
      `;
    } else if (kind === 'satin') {
      normalCode = `
        {
          vec4 a = pk_noised(vObj * 38.0);
          vec4 b = pk_noised(vObj * 110.0 + 2.0);
          float fa = 1.0 - smoothstep(0.15, 0.45, fw * 38.0);
          float fb = 1.0 - smoothstep(0.15, 0.45, fw * 110.0);
          vec3 g = a.yzw * 0.0042 * fa + b.yzw * 0.0026 * fb;
          g -= pkN * dot(g, pkN);
          g *= 1.0 - oil * 0.8;
          normal = normalize(normalMatrix * normalize(pkN - g));
        }
      `;
      color = `
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.94, oil * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.05 + 0.01, worn * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.53, 0.5), dust * 0.85);
      `;
      rough = `
        roughnessFactor = clamp(roughnessFactor - oil * 0.14 - worn * 0.08 + dust * 0.35 + scr * 0.12, 0.08, 1.0);
      `;
    } else if (kind === 'grain') {
      normalCode = `
        {
          vec4 a = pk_noised(vObj * 60.0);
          vec4 b = pk_noised(vObj * 150.0 + 3.0);
          vec3 g = a.yzw * 0.11 * gFa * 0.55 + b.yzw * 0.32 * gFb * 0.55;
          g -= pkN * dot(g, pkN);
          g *= 1.0 - oil * 0.7;
          normal = normalize(normalMatrix * normalize(pkN - g * 0.68));
        }
      `;
      color = `
        float gFa = 1.0 - smoothstep(0.15, 0.45, fw * 60.0);
        float gFb = 1.0 - smoothstep(0.15, 0.45, fw * 150.0);
        pkRough = (1.0 - gFa) * 0.05 + (1.0 - gFb) * 0.04;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.9, oil * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.49, 0.47), dust * 0.9);
      `;
      rough = `
        roughnessFactor = clamp(roughnessFactor + pkRough - oil * 0.2 - worn * 0.16 + dust * 0.3 + scr * 0.15, 0.05, 1.0);
      `;
    } else if (kind === 'rubber') {
      color = `
        vec2 kq = (vObj.xy - uKey.xy) / uKey.z;
        vec2 luv = uCell.xy + vec2(kq.x * 0.5 + 0.5, 0.5 - kq.y * 0.5) * uCell.zw;
        float topFace = smoothstep(0.6, 0.85, pkN.z) * step(abs(kq.x), 1.0) * step(abs(kq.y), 1.0);
        float cov = topFace > 0.0 ? pk_label(luv) : 0.0;
        float cw = fwidth(cov);
        float polish = 1.0 - smoothstep(0.15, 0.7, length(kq * vec2(1.0, 1.1) - vec2(0.03, -0.06)) + 0.1 * pk_noise(vec3(kq * 3.0, uKey.w + 3.0)));
        float soft = max(cw * 0.6, 0.12);
        float ink = smoothstep(0.5 - soft, 0.5 + soft, cov) * topFace;
        float tex = length(fwidth(luv)) * 2048.0;
        ink *= 1.0 - 0.42 * polish * smoothstep(0.15, 0.75, pk_noise(vec3(kq * 11.0, uKey.w * 7.0 + 1.0))) * (1.0 - smoothstep(0.5, 2.0, tex));
        float lintShade;
        float lint = pk_lint(kq * 0.9, uKey.w, uKey.z, fw, lintShade);
        float kFa = 1.0 - smoothstep(0.15, 0.45, fw * 90.0);
        float kFs = 1.0 - smoothstep(0.15, 0.4, fw * 26.0);
        pkRough = ((1.0 - kFa) * 0.04 + (1.0 - kFs) * 0.05) * (1.0 - ink);
        diffuseColor.rgb = mix(diffuseColor.rgb, uInk, ink * 0.97);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.57), dust * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lintShade), lint * 0.5);
        pkGlow = (1.0 - ink) * smoothstep(0.25, 0.85, 1.0 - abs(pkN.z));
      `;
      normalCode = `
        {
          vec4 a = pk_noised(vObj * 90.0);
          vec3 sc = vObj * 26.0, ci = floor(sc);
          vec3 hc = pk_hash33(ci + 17.0);
          vec3 dv = sc - (ci + 0.3 + 0.4 * hc);
          float rr = 0.2 + 0.1 * hc.x;
          float q = max(0.0, 1.0 - dot(dv, dv) / (rr * rr));
          vec3 g = a.yzw * 0.028 * kFa - dv * (4.0 * q / (rr * rr)) * 0.04 * kFs;
          g *= (1.0 - ink) * (1.0 - 0.65 * polish);
          if (topFace > 0.0 && tex < 1.5) {
            float e = 1.0 / 2048.0;
            vec2 gr = vec2(pk_label(luv + vec2(e, 0.0)) - pk_label(luv - vec2(e, 0.0)), pk_label(luv - vec2(0.0, e)) - pk_label(luv + vec2(0.0, e)));
            g.xy += gr * 0.22 * (1.0 - smoothstep(0.5, 1.5, tex)) * topFace;
          }
          g -= pkN * dot(g, pkN);
          normal = normalize(normalMatrix * normalize(pkN - g));
        }
      `;
      rough = `
        roughnessFactor = clamp(roughnessFactor + pkRough - polish * 0.2 + dust * 0.3 + lint * 0.3, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.3, ink);
      `;
      after = `
        #ifdef USE_SHEEN
          material.sheenColor *= 1.0 - 0.9 * ink;
        #endif
      `;
      emissive = `
        {
          float nvG = saturate(dot(normal, normalize(vViewPosition)));
          totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * pkGlow * (0.05 + 0.22 * pow(1.0 - nvG, 2.0)) * (1.0 - 1.2 * uSink.x);
        }
      `;
    } else if (kind === 'zinc') {
      normalCode = `
        {
          vec4 a = pk_noised(vObj * vec3(220.0, 220.0, 40.0));
          float fa = 1.0 - smoothstep(0.15, 0.45, fw * 220.0);
          vec3 g = a.yzw * vec3(220.0, 220.0, 40.0) / 220.0 * 0.05 * fa;
          g -= pkN * dot(g, pkN);
          normal = normalize(normalMatrix * normalize(pkN - g));
        }
      `;
      rough = 'roughnessFactor = clamp(roughnessFactor + 0.08 * pk_noise(vObj * 30.0), 0.05, 1.0);';
    } else if (kind === 'steel') {
      rough = 'roughnessFactor = clamp(roughnessFactor + oil * 0.1 + scr * 0.18 + 0.02 * pk_noise(vObj * 40.0), 0.02, 1.0);';
    } else if (kind === 'lens') {
      after = `
        material.roughness = clamp(material.roughness + oil * 0.16 + scr * 0.3 + dust * 0.6, 0.0, 1.0);
      `;
    }

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + pars)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + prelude + color)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + rough)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + normalCode)
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n' + coatCode)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emissive)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + after)
      .replace('#include <aomap_fragment>', `
        {
          float occD = 0.12 + 0.88 * pow(max(vBake.r * vBake.b, 1e-4), 0.75);
          float dotNV = saturate(dot(geometryNormal, geometryViewDir));
          float keyFall = mix(1.0, pow(length(uKeyPos.xyz) / length(uKeyPos.xyz - vWorldP), ${LIGHT.keyPower.toFixed(2)}), uKeyPos.w);
          reflectedLight.indirectDiffuse *= occD * keyFall;
          reflectedLight.indirectSpecular *= computeSpecularOcclusion(dotNV, occD, material.roughness);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= computeSpecularOcclusion(dotNV, mix(1.0, occD, 0.9), material.clearcoatRoughness);
          #endif
          #ifdef USE_SHEEN
            sheenSpecularIndirect *= occD * keyFall;
          #endif
          ${kind === 'rubber' ? `{
            float below = clamp((uSink.y - (vObj.z - uSink.x)) / 0.12, 0.0, 1.0) - clamp((uSink.y - vObj.z) / 0.12, 0.0, 1.0);
            float sink = (1.0 - 0.75 * max(below, 0.0)) * (1.0 - 1.8 * uSink.x);
            reflectedLight.indirectDiffuse *= sink;
            reflectedLight.indirectSpecular *= sink;
            #ifdef USE_SHEEN
              sheenSpecularIndirect *= sink;
            #endif
          }` : ''}
          ${HAZE[o.site] ? `
          #if defined(USE_CLEARCOAT) && defined(USE_ENVMAP)
            clearcoatSpecularIndirect += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, 0.55) * ${HAZE[o.site].toFixed(3)} * occD;
          #endif` : ''}
        }
      `);
    if (kind === 'lens') {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        float lensF = 0.04 + 0.96 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0);
        vec3 lensAdd = vec3(0.0);
        float lensA = 0.0;
        {
          vec3 P = (modelMatrix * vec4(vObj, 1.0)).xyz;
          vec3 Nw = normalize(mat3(modelMatrix) * pkN);
          vec3 R = reflect(normalize(P - cameraPosition), Nw);
          float t = (uLensBox.z - P.z) / max(R.z, 1e-3);
          vec2 H = P.xy + R.xy * t - uLensBox.xy;
          float u = dot(H, vec2(-0.7071, 0.7071));
          float box = smoothstep(0.2, 7.5, u) * step(0.0, R.z);
          float boxL = box * uLensBox.w * (0.6 + 2.4 * oil);
          lensAdd += vec3(0.98, 0.99, 1.0) * boxL * lensF;
          {
            vec2 W = P.xy + R.xy * (uLensWin.z / max(R.z, 0.05)) - uLensWin.xy;
            vec2 wq = abs(W) - uLensWinSize.xy + uLensWinSize.z;
            float wd = length(max(wq, 0.0)) + min(max(wq.x, wq.y), 0.0) - uLensWinSize.z;
            float pane = 1.0 - smoothstep(-uLensWinSize.w, uLensWinSize.w, wd);
            float bar = smoothstep(0.06, 0.2, abs(W.x + 0.25));
            float fall = 0.55 + 0.45 * smoothstep(-uLensWinSize.y, uLensWinSize.y, W.y);
            float win = pane * mix(0.35, 1.0, bar) * fall * step(0.0, R.z);
            lensAdd += vec3(1.0, 0.985, 0.96) * win * uLensWin.w * (1.0 + 1.5 * oil);
          }
          float refl = dot(outgoingLight, vec3(0.3, 0.59, 0.11));
          lensAdd += dust * (0.08 * boxL + 1.5 * refl + 0.003);
          lensA += dust * 0.08;
          vec2 q0 = vObj.xy - uLensRect.xy;
          vec2 qa = abs(q0) / uLensRect.zw + 1e-5;
          vec2 qp = pow(qa, vec2(uLensR));
          float qs = pow(qp.x + qp.y, 1.0 / uLensR);
          vec2 qg = (qp / qa) * pow(qs, 1.0 - uLensR) / uLensRect.zw;
          float dE = (qs - 1.0) / length(qg);
          vec2 g2 = normalize(qg) * sign(q0);
          const float BEV = 0.018;
          float band = smoothstep(-BEV - fw, -BEV + fw, dE) * (1.0 - smoothstep(-fw, 0.0, dE));
          vec3 nb = normalize(normalMatrix * normalize(vec3(g2 * 0.6, 0.8)));
          #ifdef USE_ENVMAP
            vec3 bev = 0.08 * getIBLIrradiance(nb) + 0.12 * getIBLRadiance(geometryViewDir, nb, 0.12);
          #else
            vec3 bev = vec3(0.04);
          #endif
          lensAdd += band * (bev + 0.003);
          lensA += band * 0.5;
        }
        gl_FragColor = vec4(outgoingLight + lensAdd, clamp(lensF + lensA, 0.0, 1.0));
      `);
    }
  };
  return mat;
}

const srgb = (hex: string) => new Color(hex);

export function makeMaterials(dims: Dims, labels: KeyPrint) {
  const shellFront = patch(new MeshPhysicalMaterial({
    name: 'shell_front', color: srgb('#0FA898'), roughness: 0.42, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.18, ior: 1.5,
  }), { kind: 'gloss', site: 'front' });

  const shellBack = patch(new MeshPhysicalMaterial({
    name: 'shell_back', color: srgb('#0A8279'), roughness: 0.6, metalness: 0, specularIntensity: 0.9,
  }), { kind: 'grain', site: 'back' });

  const faceplate = patch(new MeshPhysicalMaterial({
    name: 'faceplate', color: srgb('#F1E4C6'), roughness: 0.34, metalness: 0, specularIntensity: 0.8, ior: 1.5,
  }), { kind: 'satin', site: 'plate' });

  const trim = patch(new MeshPhysicalMaterial({
    name: 'trim', color: srgb('#ECEDEF'), metalness: 1, roughness: 0.05,
  }), { kind: 'steel', site: 'steel' });

  const keyMats = {} as Record<KeyId, MeshPhysicalMaterial>;
  const sheens = ['#ffc0b2', '#fae0a0', '#dccaf8'];
  dims.KEYS.forEach((k: KeyDims, i) => {
    const m = new MeshPhysicalMaterial({
      name: 'key_' + k.id, color: srgb(KEY_COLOURS[k.c]), roughness: 0.46, metalness: 0, specularIntensity: 0.5,
      sheen: 0.35, sheenRoughness: 0.45, sheenColor: srgb(sheens[k.c]),
    });
    m.userData.sink = { value: new Vector2(0, k.zs) };
    m.userData.key = { value: new Vector4(k.x, k.y, k.hw, i + 1) };
    m.userData.ink = { value: srgb(INK) };
    m.userData.cell = { value: labels.cells[k.id] };
    m.userData.labelA = { value: labels.maps[0] };
    m.userData.labelB = { value: labels.maps[1] };
    m.userData.labelMix = labels.mix;
    keyMats[k.id] = patch(m, { kind: 'rubber', site: 'button' });
  });

  const zinc = patch(new MeshPhysicalMaterial({
    name: 'zinc', color: srgb('#c9ccd0'), metalness: 1, roughness: 0.3,
  }), { kind: 'zinc', site: 'none' });

  const mask = patch(new MeshPhysicalMaterial({
    name: 'mask', color: srgb('#060607'), roughness: 0.5, metalness: 0, specularIntensity: 0.45,
  }), { kind: 'mask', site: 'none' });

  const lens = patch(new MeshPhysicalMaterial({
    name: 'lens', color: 0x000000, roughness: 0.015, metalness: 0, ior: 1.5, specularIntensity: 1,
    transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  }), { kind: 'lens', site: 'lens' });

  const chain = new MeshPhysicalMaterial({ name: 'chain', color: srgb('#d8dadd'), metalness: 1, roughness: 0.13 });

  return { shellFront, shellBack, faceplate, trim, keyMats, zinc, mask, lens, chain };
}
