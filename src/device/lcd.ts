import {
  LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, SRGBColorSpace, Texture, UnsignedByteType,
  Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { NOISE } from './glsl';
import type { Dims } from './shape';

export const SCREEN = {
  rise: 0.011,
  fall: 0.019,
  gain: 1.06,
  black: new Vector3(0.011, 0.012, 0.016),
  stripeGap: 0.05,
  rowGap: 0.085,
  colGap: 0.06,
  stripeFade: new Vector2(0.055, 0.11),
  gridFade: new Vector2(0.16, 0.36),
  pixelFade: new Vector2(0.75, 1.35),
  uneven: 0.05,
  vignette: 0.2,
  steepLoss: 0.34,
  steepDim: 0.2,
};

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Lcd {
  readonly material: ShaderMaterial;
  private rts: WebGLRenderTarget[] = [];
  private cur = 0;
  private readonly quad: FullScreenQuad;
  private readonly feed: ShaderMaterial;
  private src: Texture | null = null;
  private settle = 0;
  private fresh = true;

  constructor(dims: Dims, private readonly renderer: WebGLRenderer) {
    this.feed = new ShaderMaterial({
      uniforms: { tSrc: { value: null }, tPrev: { value: null }, kRise: { value: 1 }, kFall: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: `
        uniform sampler2D tSrc, tPrev;
        uniform float kRise, kFall;
        varying vec2 vUv;
        void main() {
          ivec2 c = ivec2(gl_FragCoord.xy);
          vec3 s = texelFetch(tSrc, c, 0).rgb;
          vec3 p = texelFetch(tPrev, c, 0).rgb;
          vec3 k = mix(vec3(kFall), vec3(kRise), step(p, s));
          vec3 o = p + (s - p) * k;
          o = mix(o, s, step(abs(s - o), vec3(0.6 / 255.0)));
          gl_FragColor = vec4(o, 1.0);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.quad = new FullScreenQuad(this.feed);
    const T = SCREEN;
    this.material = new ShaderMaterial({
      uniforms: {
        tCells: { value: null as Texture | null },
        cells: { value: new Vector2(320, 200) },
        rect: { value: new Vector4(dims.WX - dims.AW / 2, dims.WY - dims.AH / 2, dims.AW, dims.AH) },
        backlight: { value: 1 },
        gain: { value: T.gain },
        black: { value: T.black },
        gaps: { value: new Vector3(T.stripeGap, T.colGap, T.rowGap) },
        stripeFade: { value: T.stripeFade.clone() },
        gridFade: { value: T.gridFade.clone() },
        pixelFade: { value: T.pixelFade },
        shade: { value: new Vector4(T.uneven, T.vignette, T.steepLoss, T.steepDim) },
      },
      vertexShader: `
        varying vec3 vObj; varying vec3 vViewPos; varying vec3 vViewN;
        void main() {
          vObj = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = mv.xyz;
          vViewN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D tCells;
        uniform vec2 cells, stripeFade, gridFade, pixelFade;
        uniform vec4 rect, shade;
        uniform vec3 black, gaps;
        uniform float backlight, gain;
        varying vec3 vObj; varying vec3 vViewPos; varying vec3 vViewN;
        ${NOISE}
        float cover(float x, float w, float a, float b) {
          float lo = x - 0.5 * w, hi = x + 0.5 * w, s = 0.0;
          for (int k = -2; k <= 2; k++) s += max(0.0, min(hi, b + float(k)) - max(lo, a + float(k)));
          return s / w;
        }
        void main() {
          vec2 uv = (vObj.xy - rect.xy) / rect.zw;
          vec2 cuv = uv * cells;
          vec2 w = max(fwidth(cuv), vec2(1e-4));
          float fw = max(w.x, w.y);
          vec2 t = cuv - 0.5;
          vec2 fl = floor(t);
          vec2 a = clamp((t - fl - 0.5) / w + 0.5, 0.0, 1.0);
          vec3 hard = textureLod(tCells, (fl + 0.5 + a) / cells, 0.0).rgb;
          vec3 soft = textureGrad(tCells, uv, dFdx(uv), dFdy(uv)).rgb;
          vec3 col = mix(hard, soft, smoothstep(pixelFade.x, pixelFade.y, fw));

          vec2 f = cuv - floor(cuv);
          float sOn = 1.0 - smoothstep(stripeFade.x, stripeFade.y, w.x);
          float gOn = 1.0 - smoothstep(gridFade.x, gridFade.y, fw);
          vec2 wf = w * 1.35;
          float third = 1.0 / 3.0, sg = gaps.x * 0.5, cg = gaps.y * 0.5;
          vec3 xs = vec3(
            cover(f.x, wf.x, cg, third - sg),
            cover(f.x, wf.x, third + sg, 2.0 * third - sg),
            cover(f.x, wf.x, 2.0 * third + sg, 1.0 - cg)) * 3.0;
          float colOpen = cover(f.x, wf.x, cg, 1.0 - cg);
          float rowOpen = cover(f.y, wf.y, gaps.z * 0.5, 1.0 - gaps.z * 0.5);
          vec3 sx = mix(vec3(colOpen), xs, sOn) / (1.0 - gaps.y * 0.9 * sOn);
          vec3 structure = mix(vec3(1.0), sx * rowOpen / (1.0 - gaps.z * 0.85), gOn);
          col *= structure;

          vec2 c = uv - vec2(0.5, 0.47);
          float bl = 1.0 - shade.y * dot(c * vec2(1.0, 1.3), c * vec2(1.0, 1.3))
            + shade.x * (0.6 * pk_noise(vec3(uv * vec2(2.2, 1.4), 3.1)) + 0.3 * pk_noise(vec3(uv * vec2(6.0, 4.0), 8.4)))
            + 0.03 * exp(-(1.0 - uv.y) * 14.0) + 0.02 * exp(-uv.x * 18.0);
          col = black + col * (1.0 - black);
          vec3 V = normalize(-vViewPos);
          float cosV = clamp(dot(normalize(vViewN), V), 0.0, 1.0);
          float steep = smoothstep(0.95, 0.35, cosV);
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(col, vec3(lum) * vec3(1.0, 0.985, 0.95) * 0.92 + black * 3.0, steep * shade.z) * (1.0 - steep * shade.w);
          vec3 e = col * bl * gain * backlight;
          vec2 inside = smoothstep(vec2(-0.5) * w / cells, vec2(0.5) * w / cells, min(uv, 1.0 - uv));
          e *= inside.x * inside.y;
          e += black * 0.2 * backlight;
          gl_FragColor = vec4(e, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  setSource(tex: Texture, cells: { x: number; y: number }) {
    this.src = tex;
    for (const rt of this.rts) rt.dispose();
    this.rts = [0, 1].map(() => {
      const rt = new WebGLRenderTarget(cells.x, cells.y, {
        type: UnsignedByteType, colorSpace: SRGBColorSpace, depthBuffer: false,
        generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      });
      rt.texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return rt;
    });
    (this.material.uniforms.cells.value as Vector2).set(cells.x, cells.y);
    this.fresh = true;
    this.changed();
    this.step(1);
  }

  changed() { this.settle = Math.max(SCREEN.rise, SCREEN.fall) * 7; }

  step(dt: number): boolean {
    if (!this.src || this.settle <= 0) return false;
    this.settle -= dt;
    const r = this.renderer;
    const prev = this.rts[this.cur], next = this.rts[1 - this.cur];
    const u = this.feed.uniforms;
    u.tSrc.value = this.src;
    u.tPrev.value = prev.texture;
    const k = (tau: number) => (this.fresh || this.settle <= 0 ? 1 : 1 - Math.exp(-Math.max(dt, 0) / tau));
    u.kRise.value = k(SCREEN.rise);
    u.kFall.value = k(SCREEN.fall);
    this.fresh = false;
    const target = r.getRenderTarget();
    r.setRenderTarget(next);
    this.quad.render(r);
    r.setRenderTarget(target);
    this.cur = 1 - this.cur;
    this.material.uniforms.tCells.value = next.texture;
    return true;
  }

  setBacklight(v: number) { this.material.uniforms.backlight.value = v; }
}
