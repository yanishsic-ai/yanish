import * as THREE from 'three';
import { Terrain, WORLD, type ChannelQ } from './terrain';
import { BEACH_LOCAL_Z } from './layout';
import { smoothstep, nextFrame } from './util';
import { injectReflection } from './waterReflection';

const Q: ChannelQ = { e: 0, fx: 0, fz: 1, dmain: 0, dmin: 0, depth: 2, dw: 8, stream: false };

/**
 * River / stream surface. Chunked ribbons are generated only where terrain dips below the
 * waterline. The material is a PBR standard material (sun glints, shadows, IBL sky reflections)
 * extended with a flow-map ripple normal, depth tinting, algae scum and shoreline foam.
 */
export class WaterSystem {
  group = new THREE.Group();
  uniforms = { uTime: { value: 0 }, uRip: { value: null as THREE.Texture | null } };
  material: THREE.MeshStandardMaterial;

  constructor(private terrain: Terrain, rippleTex: THREE.Texture) {
    this.uniforms.uRip.value = rippleTex;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0.0, transparent: true, depthWrite: false });
    m.envMapIntensity = 1.15;
    const u = this.uniforms;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = u.uTime;
      sh.uniforms.uRip = u.uRip;
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aDepth; attribute vec2 aFlow;
          varying float vDepth; varying vec2 vFlow; varying vec3 vWPos;
          uniform float uTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float swell = (sin(position.x*0.31+uTime*1.1)*0.5 + sin(position.z*0.27+uTime*0.9)*0.5) * 0.015 * smoothstep(0.2,1.0,aDepth);
          transformed.y += swell;
          vDepth = aDepth; vFlow = aFlow; vWPos = (modelMatrix*vec4(transformed,1.0)).xyz;`
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vDepth; varying vec2 vFlow; varying vec3 vWPos;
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
          wg *= 0.45 + 0.55*smoothstep(0.0,0.5,vDepth);
          float wbody = 1.0 - exp(-max(vDepth,0.0)*0.8);
          vec3 wc = mix(vec3(0.115,0.100,0.045), vec3(0.012,0.042,0.030), wbody);
          float alg = smoothstep(0.5,0.72,sA.b) * (1.0 - smoothstep(0.2,1.1,vDepth));
          wc = mix(wc, vec3(0.07,0.12,0.03), alg*0.75);
          float foam = (1.0 - smoothstep(0.0,0.22,vDepth)) * smoothstep(0.45,0.7,sB.b);
          wc = mix(wc, vec3(0.32,0.31,0.24), foam*0.7);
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
    m.customProgramCacheKey = () => 'riverwater_village_refl';
    this.material = m;
  }

  async build() {
    const CH = 40,
      n = 32,
      S = CH / n;
    const cn = (WORLD.half * 2) / CH;
    const t = this.terrain;
    for (let cj = 0; cj < cn; cj++) {
      for (let ci = 0; ci < cn; ci++) {
        const x0 = -WORLD.half + ci * CH,
          z0 = -WORLD.half + cj * CH;
        // the open sea (sea.ts) takes over from the estuary
        if (z0 >= BEACH_LOCAL_Z + 100) continue;
        // quick reject: any coarse sample low enough?
        let any = false;
        for (let a = 0; a <= 8 && !any; a++)
          for (let b = 0; b <= 8; b++) {
            if (t.h(x0 + (a / 8) * CH, z0 + (b / 8) * CH) < 0.5) {
              any = true;
              break;
            }
          }
        if (!any) continue;
        const nv = n + 1;
        const pos = new Float32Array(nv * nv * 3);
        const dep = new Float32Array(nv * nv);
        const flow = new Float32Array(nv * nv * 2);
        for (let iz = 0; iz < nv; iz++)
          for (let ix = 0; ix < nv; ix++) {
            const x = x0 + ix * S,
              z = z0 + iz * S;
            const k = iz * nv + ix;
            pos[k * 3] = x;
            const wy = Terrain.riverSurface(z);
            pos[k * 3 + 1] = wy;
            pos[k * 3 + 2] = z;
            const d = wy - t.h(x, z);
            dep[k] = d;
            if (d > -0.5) {
              const q = t.river.query(x, z, Q);
              const sp = (q.stream ? 0.32 : 0.85) * (0.2 + 0.8 * smoothstep(0, 2.5, d));
              flow[k * 2] = q.fx * sp;
              flow[k * 2 + 1] = q.fz * sp;
            }
          }
        const idx: number[] = [];
        for (let iz = 0; iz < n; iz++)
          for (let ix = 0; ix < n; ix++) {
            const a = iz * nv + ix,
              b = a + 1,
              c = a + nv,
              d = c + 1;
            if (Math.max(dep[a], dep[b], dep[c], dep[d]) < -0.35) continue;
            idx.push(a, c, b, b, c, d);
          }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const nor = new Float32Array(nv * nv * 3);
        for (let i = 0; i < nv * nv; i++) nor[i * 3 + 1] = 1;
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('aDepth', new THREE.BufferAttribute(dep, 1));
        g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 2));
        g.setIndex(idx);
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, this.material);
        mesh.receiveShadow = true;
        mesh.renderOrder = 2;
        this.group.add(mesh);
      }
      if (cj % 4 === 0) await nextFrame();
    }
  }

  update(time: number) {
    this.uniforms.uTime.value = time;
  }
}