import {
  Color, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix4, NoBlending, PerspectiveCamera, RGBAFormat, Scene,
  ShaderMaterial, UnsignedByteType, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { CharmMaterials } from './materials';
import type { CharmModel } from './model';
import { buildCharm, JUMP, type HangFrame } from './view';

const YAW = 0.44, PITCH = 0.2, FOV = 14, REF = 3.05, MARGIN = 1.1;
const PAPER = new Color().setRGB(0.86, 0.66, 0.55, LinearSRGBColorSpace);

export class CharmThumbs {
  private readonly camera = new PerspectiveCamera(FOV, 1, 1, 400);
  private readonly quad = new FullScreenQuad();
  private readonly finish = new ShaderMaterial({
    uniforms: { tMap: { value: null }, paper: { value: PAPER } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      #include <tonemapping_pars_fragment>
      uniform sampler2D tMap;
      uniform vec3 paper;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tMap, vUv);
        float a = clamp(c.a, 0.0, 1.0);
        vec3 s = a > 1e-4 ? max(c.rgb - (1.0 - a) * paper, 0.0) / a : vec3(0.0);
        s = NeutralToneMapping(s);
        vec4 o = sRGBTransferOETF(vec4(clamp(s, 0.0, 1.0), 1.0));
        gl_FragColor = vec4(o.rgb, a);
      }`,
    depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
  });

  private readonly fill = new ShaderMaterial({
    uniforms: { paper: { value: PAPER } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 paper; void main() { gl_FragColor = vec4(paper, 0.0); }',
    depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
  });

  constructor(private readonly renderer: WebGLRenderer, private readonly mats: CharmMaterials) {}

  async render(model: CharmModel, frame: HangFrame, px: number): Promise<Blob> {
    px = Math.max(16, Math.min(1024, Math.round(px)));
    const r = this.renderer;
    const scene = new Scene();
    const view = buildCharm(model, this.mats, frame);
    view.group.matrix.identity();
    view.group.updateMatrixWorld(true);
    scene.add(view.group);

    const dir = new Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH));
    const right = new Vector3(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(right).normalize();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const v = new Vector3();
    const toHang = new Matrix4().copy(frame.toHang);
    for (const p of model.parts) {
      const pos = p.geometry.getAttribute('position');
      const step = Math.max(1, Math.floor(pos.count / 1500));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toHang);
        const a = v.dot(right), b = v.dot(up);
        x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
      }
    }
    const top = frame.hangLen + 2 * JUMP.R;
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      v.set(0, frame.hangLen + JUMP.R - JUMP.wire + Math.sin(t) * (JUMP.R + JUMP.wire), Math.cos(t) * (JUMP.R + JUMP.wire));
      const a = v.dot(right), b = v.dot(up);
      x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
    }
    void top;
    const size = Math.max(REF, (x1 - x0) * MARGIN, (y1 - y0) * MARGIN);
    const centre = right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    const dist = size / 2 / Math.tan((FOV * Math.PI) / 360);
    const cam = this.camera;
    cam.position.copy(centre).addScaledVector(dir, dist);
    cam.up.copy(up);
    cam.lookAt(centre);
    cam.near = dist * 0.5; cam.far = dist * 2;
    cam.updateProjectionMatrix();

    const S = Math.min(2048, px * 2);
    const hdr = new WebGLRenderTarget(S, S, { type: HalfFloatType, samples: 4, depthBuffer: true, minFilter: LinearFilter, magFilter: LinearFilter });
    const ldr = new WebGLRenderTarget(px, px, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false });
    const prevTarget = r.getRenderTarget();
    const prevFace = r.getActiveCubeFace(), prevMip = r.getActiveMipmapLevel();
    const prevColor = r.getClearColor(new Color()), prevAlpha = r.getClearAlpha();
    const prevAuto = r.autoClear, prevScissor = r.getScissorTest();
    const pixels = new Uint8Array(px * px * 4);
    try {
      r.setScissorTest(false);
      r.setClearColor(0x000000, 0);
      r.setRenderTarget(hdr);
      r.clear(true, true, true);
      this.quad.material = this.fill;
      this.quad.render(r);
      r.autoClear = false;
      r.render(scene, cam);
      r.autoClear = true;
      this.finish.uniforms.tMap.value = hdr.texture;
      this.quad.material = this.finish;
      r.setRenderTarget(ldr);
      this.quad.render(r);
      r.readRenderTargetPixels(ldr, 0, 0, px, px, pixels);
    } finally {
      r.setRenderTarget(prevTarget, prevFace, prevMip);
      r.setClearColor(prevColor, prevAlpha);
      r.autoClear = prevAuto;
      r.setScissorTest(prevScissor);
      hdr.dispose();
      ldr.dispose();
      scene.remove(view.group);
      view.dispose();
    }
    const img = new ImageData(px, px);
    for (let y = 0; y < px; y++) img.data.set(pixels.subarray((px - 1 - y) * px * 4, (px - y) * px * 4), y * px * 4);
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(px, px);
      c.getContext('2d')!.putImageData(img, 0, 0);
      return c.convertToBlob({ type: 'image/png' });
    }
    const c = document.createElement('canvas');
    c.width = px; c.height = px;
    c.getContext('2d')!.putImageData(img, 0, 0);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
  }

  dispose() {
    this.finish.dispose();
    this.fill.dispose();
    this.quad.dispose();
  }
}
