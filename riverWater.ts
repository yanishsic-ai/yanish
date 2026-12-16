import * as THREE from 'three';
import { injectReflection } from './waterReflection';

/* Water look ported from the "tropical river village" project:
   PBR standard material (sun glints, shadows, sky reflections) + flow-map ripple normals,
   depth tinting, algae scum and shoreline / rapids foam. */

function hash(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function tileNoise(x: number, y: number, p: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  const m = (n: number) => ((n % p) + p) % p;
  const a = hash(m(ix), m(iy)),
    b = hash(m(ix + 1), m(iy)),
    c = hash(m(ix), m(iy + 1)),
    d = hash(m(ix + 1), m(iy + 1));
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Tileable ripple normal/height data used by the water shader. */
export function makeWaterNormal(): THREE.DataTexture {
  const S = 256;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      h[y * S + x] =
        tileNoise((x / S) * 4, (y / S) * 4, 4) * 0.5 +
        tileNoise((x / S) * 8, (y / S) * 8, 8) * 0.3 +
        tileNoise((x / S) * 16, (y / S) * 16, 16) * 0.2 +
        tileNoise((x / S) * 32, (y / S) * 32, 32) * 0.12 +
        tileNoise((x / S) * 64, (y / S) * 64, 64) * 0.06;
    }
  const data = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 9;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 9;
      const i = (y * S + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + dx * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + dy * 127));
      data[i + 2] = Math.max(0, Math.min(255, h[y * S + x] * 255));
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Mesh needs attributes: aDepth (float, metres of water), aFlow (vec2, world-space flow), aSteep (float 0..1). */
export function createRiverMaterial() {
  const uniforms = { uTime: { value: 0 }, uRip: { value: makeWaterNormal() as THREE.Texture } };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0.0, transparent: true, depthWrite: false });
  m.envMapIntensity = 1.15;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -1;
  const u = uniforms;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime;
    sh.uniforms.uRip = u.uRip;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
          attribute float aDepth; attribute vec2 aFlow; attribute float aSteep;
          varying float vDepth; varying vec2 vFlow; varying vec3 vWPos; varying float vSteep;
          uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
          float swell = (sin(position.x*0.31+uTime*1.1)*0.5 + sin(position.z*0.27+uTime*0.9)*0.5) * 0.015 * smoothstep(0.2,1.0,aDepth);
          transformed.y += swell;
          vDepth = aDepth; vFlow = aFlow; vSteep = aSteep; vWPos = (modelMatrix*vec4(transformed,1.0)).xyz;`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
          varying float vDepth; varying vec2 vFlow; varying vec3 vWPos; varying float vSteep;
          uniform float uTime; uniform sampler2D uRip;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
          vec2 wp2 = vWPos.xz;
          float ph0 = fract(uTime*0.09), ph1 = fract(uTime*0.09+0.5);
          float wgt = abs(1.0-2.0*ph0);
          vec2 fl = vFlow * 2.2;
          vec4 s0 = texture2D(uRip, wp2*0.085 - fl*ph0);
          vec4 s1 = texture2D(uRip, wp2*0.085 - fl*ph1 + 0.37);
          vec4 sA = mix(s0, s1, wgt);
          vec4 t0 = texture2D(uRip, wp2*0.31 - fl*ph0*1.7 + 0.11);
          vec4 t1 = texture2D(uRip, wp2*0.31 - fl*ph1*1.7 + 0.53);
          vec4 sB = mix(t0, t1, wgt);
          vec4 sC = texture2D(uRip, wp2*0.9 + vec2(uTime*0.05, uTime*0.037));
          vec2 wg = (sA.rg-0.5)*1.0 + (sB.rg-0.5)*0.7 + (sC.rg-0.5)*0.35;
          wg *= (0.45 + 0.55*smoothstep(0.0,0.5,vDepth)) * (1.0 + vSteep*1.6);
          float wbody = 1.0 - exp(-max(vDepth,0.0)*0.8);
          vec3 wc = mix(vec3(0.115,0.100,0.045), vec3(0.012,0.042,0.030), wbody);
          float alg = smoothstep(0.5,0.72,sA.b) * (1.0 - smoothstep(0.2,1.1,vDepth));
          wc = mix(wc, vec3(0.07,0.12,0.03), alg*0.75);
          float foam = ((1.0 - smoothstep(0.0,0.22,vDepth)) + vSteep*0.9) * smoothstep(0.45,0.7,sB.b);
          wc = mix(wc, vec3(0.32,0.31,0.24), clamp(foam,0.0,1.0)*0.7);
          float wal = smoothstep(-0.02,0.12,vDepth) * (0.62 + 0.38*smoothstep(0.1,1.5,vDepth));
          diffuseColor = vec4(wc, wal);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
          vec3 nW = normalize(vec3(-wg.x*5.5, 1.0, -wg.y*5.5));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
          totalEmissiveRadiance += wc * 0.35;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float wfr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
          diffuseColor.a = clamp(diffuseColor.a + wfr*0.55*step(0.02, vDepth), 0.0, 1.0);
          #include <opaque_fragment>`
      );
    injectReflection(sh);
  };
  m.customProgramCacheKey = () => 'riverwater_refl';
  return { material: m, uniforms };
}
