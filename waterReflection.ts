import * as THREE from 'three';

/**
 * Planar water reflection.
 * The scene is rendered once per frame from a camera mirrored in the water plane (with an oblique
 * near-plane so nothing below the surface leaks in) into a half-float target. The river shaders sample
 * that target with ripple-distorted coordinates, so trees, banks, houses and sky mirror in the water.
 *
 * Rivers run downhill, so a single plane can only be exact for one water height: the plane follows the
 * water surface nearest to where the camera looks, and the shaders fade the reflection out on water that
 * sits more than ~1.5 m away from it (falling back to the existing sky-only IBL reflection there).
 */

/** uniforms shared by every water material (mountain river + village river) */
export const reflUniforms = {
  uReflTex: { value: null as THREE.Texture | null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflY: { value: 0 },
  uReflOn: { value: 0 },
  uReflStrength: { value: 1 },
};

/** GLSL injected into the river MeshStandardMaterial (needs vWPos, wg, foam from the host shader). */
export function injectReflection(sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }) {
  for (const k of Object.keys(reflUniforms)) sh.uniforms[k] = (reflUniforms as Record<string, THREE.IUniform>)[k];
  sh.fragmentShader = sh.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
          uniform sampler2D uReflTex; uniform mat4 uReflMat; uniform float uReflY; uniform float uReflOn; uniform float uReflStrength;`
    )
    // the planar mirror replaces most of the sky-only IBL specular where it is valid (avoids a doubled sky)
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
          float reflValid = uReflOn * (1.0 - smoothstep(0.4, 1.7, abs(vWPos.y - uReflY)));
          reflectedLight.indirectSpecular *= 1.0 - 0.8 * reflValid;`
    )
    .replace(
      '#include <opaque_fragment>',
      `{
            vec4 rp = uReflMat * vec4(vWPos, 1.0);
            vec2 ruv = rp.xy / max(rp.w, 1e-4) + nW.xz * 0.045;
            ruv = clamp(ruv, vec2(0.002), vec2(0.998));
            vec3 rcol = texture2D(uReflTex, ruv).rgb;
            float rndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            float rF = 0.06 + 0.94 * pow(1.0 - rndv, 4.0);
            float rW = clamp(rF * 1.15, 0.0, 1.0) * reflValid * uReflStrength * (1.0 - clamp(foam, 0.0, 1.0) * 0.9) * smoothstep(0.02, 0.3, vDepth);
            outgoingLight = mix(outgoingLight, rcol * 0.92, rW);
            diffuseColor.a = clamp(diffuseColor.a + rW * 0.5, 0.0, 1.0);
          }
          #include <opaque_fragment>`
    );
}

/** world-space water-surface anchor points the plane can snap to */
export interface WaterAnchor {
  x: number;
  z: number;
  y: number;
}

export class WaterReflection {
  target: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private planeY = 0;
  private hasPlane = false;
  private scale = 0.5;
  private frame = 0;
  private anchors: WaterAnchor[] = [];
  private villageBox: { x0: number; x1: number; z0: number; z1: number; y: number } | null = null;
  private _n = new THREE.Vector3(0, 1, 0);
  private _p = new THREE.Vector3();
  private _v = new THREE.Vector3();
  private _t = new THREE.Vector3();
  private _rot = new THREE.Matrix4();
  private _plane = new THREE.Plane();
  private _clip = new THREE.Vector4();
  private _q = new THREE.Vector4();
  private _fwd = new THREE.Vector3();
  private _look = new THREE.Vector3();
  enabled = true;
  uniforms = reflUniforms;
  /** water groups hidden while the mirror image is drawn */
  hide: THREE.Object3D[] = [];

  constructor(w = 512, h = 288) {
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 });
    this.target.texture.generateMipmaps = false;
    this.target.texture.minFilter = THREE.LinearFilter;
    this.target.texture.magFilter = THREE.LinearFilter;
    reflUniforms.uReflTex.value = this.target.texture;
  }

  setAnchors(a: WaterAnchor[]) {
    this.anchors = a;
  }
  setVillage(box: { x0: number; x1: number; z0: number; z1: number; y: number } | null) {
    this.villageBox = box;
  }
  setScale(s: number) {
    this.scale = s;
  }
  resize(w: number, h: number) {
    this.target.setSize(Math.max(64, Math.round(w * this.scale)), Math.max(64, Math.round(h * this.scale)));
  }

  /** choose the water height the mirror plane should use for this camera */
  private pickPlane(camera: THREE.PerspectiveCamera): boolean {
    camera.getWorldDirection(this._fwd);
    const cp = camera.position;
    // point on the ground-plane ~30 m in front of the camera
    const fx = cp.x + this._fwd.x * 30,
      fz = cp.z + this._fwd.z * 30;
    let best = Infinity,
      by = 0;
    for (const a of this.anchors) {
      const d = Math.hypot(a.x - fx, a.z - fz) + Math.hypot(a.x - cp.x, a.z - cp.z) * 0.35;
      if (d < best) {
        best = d;
        by = a.y;
      }
    }
    const vb = this.villageBox;
    if (vb && cp.x > vb.x0 && cp.x < vb.x1 && cp.z > vb.z0 && cp.z < vb.z1) {
      best = 0;
      by = vb.y;
    }
    if (best > 150) return false;
    // camera must be above the water for a mirror image to exist
    if (cp.y < by + 0.3) return false;
    // smooth height changes so the mirror does not pop between reaches
    if (!this.hasPlane || Math.abs(by - this.planeY) > 6) this.planeY = by;
    else this.planeY += (by - this.planeY) * 0.25;
    this.hasPlane = true;
    return true;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.frame++;
    if (!this.enabled || !this.pickPlane(camera)) {
      reflUniforms.uReflOn.value = 0;
      return;
    }
    const Y = this.planeY;
    const n = this._n;
    const planePos = this._p.set(0, Y, 0);
    const vc = this.cam;

    // --- mirrored camera
    camera.updateMatrixWorld();
    const cw = this._t.setFromMatrixPosition(camera.matrixWorld);
    this._rot.extractRotation(camera.matrixWorld);
    const view = this._v.subVectors(planePos, cw);
    view.reflect(n).negate().add(planePos);
    const look = this._look.set(0, 0, -1).applyMatrix4(this._rot).add(cw);
    const target = look.subVectors(planePos, look).reflect(n).negate().add(planePos);
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    vc.lookAt(target);
    vc.far = camera.far;
    vc.near = camera.near;
    vc.aspect = camera.aspect;
    vc.fov = camera.fov;
    vc.updateProjectionMatrix();
    vc.updateMatrixWorld();
    vc.matrixWorldInverse.copy(vc.matrixWorld).invert();

    // texture matrix: world -> reflection-target uv
    const tm = reflUniforms.uReflMat.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix);
    tm.multiply(vc.matrixWorldInverse);

    // oblique near plane: clip everything below the (slightly lowered) water plane
    this._plane.setFromNormalAndCoplanarPoint(n, planePos.set(0, Y - 0.12, 0));
    this._plane.applyMatrix4(vc.matrixWorldInverse);
    const clip = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = vc.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0 - 0.003;
    pm.elements[14] = clip.w;

    // --- render
    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    const vis = this.hide.map((o) => o.visible);
    this.hide.forEach((o) => (o.visible = false));
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, vc);
    this.hide.forEach((o, i) => (o.visible = vis[i]));
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;

    reflUniforms.uReflY.value = Y;
    reflUniforms.uReflOn.value = 1;
  }
}
