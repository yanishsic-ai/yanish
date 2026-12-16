import * as THREE from 'three';
import { TRICKLES } from './layout';
import { groundY, normalAt, riverDistAt, riverHalfWidthAt, rivers, slopeAt, waterfalls } from './terrainField';
import type { TextureSet } from './textures';
import { createRiverMaterial } from './riverWater';

export interface WaterSystem {
  group: THREE.Group;
  rivers: THREE.Group;
  falls: THREE.Group;
  uniforms: Record<string, THREE.IUniform>;
  update(t: number, cam: THREE.Vector3): void;
  fallInfo: { name: string; x: number; z: number; y: number; baseY: number }[];
}

const COMMON_VS = /* glsl */ `
attribute vec2 fl;
attribute float edge;
attribute float steep;
varying vec3 vWorld;
varying vec2 vFl;
varying float vEdge;
varying float vSteep;
#include <fog_pars_vertex>
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vFl = fl; vEdge = edge; vSteep = steep;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const NOISE = /* glsl */ `
float whash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float wnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(whash(i), whash(i+vec2(1,0)), f.x), mix(whash(i+vec2(0,1)), whash(i+vec2(1,1)), f.x), f.y);
}
float wfbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*wnoise(p); p=p*2.03+vec2(7.1,3.7); a*=0.5; } return s; }
`;

const FALL_FS = /* glsl */ `
uniform float uTime; uniform vec3 uSunColor; uniform float uOpacity;
varying vec3 vWorld; varying vec2 vFl; varying float vEdge; varying float vSteep;
#include <fog_pars_fragment>
${NOISE}
void main(){
  vec2 p = vFl;
  float speed = 3.0 + vSteep*7.0;
  float st = wfbm(vec2(p.x*1.7, p.y*0.12 - uTime*speed*0.12)) ;
  float st2 = wnoise(vec2(p.x*5.5, p.y*0.35 - uTime*speed*0.35));
  float streak = st*0.65 + st2*0.35;
  float split = 1.0 - 0.45*(1.0 - smoothstep(0.0, 0.14, abs(vEdge - 0.0))) * 0.0;
  float body = smoothstep(0.1, 0.45, streak + (1.0 - vEdge)*0.5);
  float alpha = (1.0 - smoothstep(0.55, 1.0, vEdge + (streak-0.5)*0.35)) * body;
  alpha = clamp(alpha * mix(0.45, 1.25, vSteep) * uOpacity, 0.0, 0.97);
  vec3 col = mix(vec3(0.38,0.70,0.76), vec3(0.96,1.0,1.0), clamp(streak*1.25 + vSteep*0.2, 0.0, 1.0));
  col *= 0.92 + 0.18*uSunColor;
  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
}`;

export function buildWater(tex: TextureSet): WaterSystem {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(1, 0.93, 0.8) },
    uHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
    uZenith: { value: new THREE.Color(0.2, 0.42, 0.8) },
    uMount: { value: new THREE.Color(0.1, 0.16, 0.12) },
    uOpacity: { value: 1 },
  };
  const { material: riverMat, uniforms: riverU } = createRiverMaterial();
  const fallMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, uniforms]),
    vertexShader: COMMON_VS,
    fragmentShader: FALL_FS,
    transparent: true,
    fog: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const matsToSync = [fallMat];
  const group = new THREE.Group();
  group.name = 'Water';
  const riversG = new THREE.Group();
  riversG.name = 'Rivers_Streams_Pools';
  const fallsG = new THREE.Group();
  fallsG.name = 'Waterfalls';
  group.add(riversG, fallsG);

  // ----- rivers
  for (const r of rivers) {
    const n = r.s.length;
    const pos: number[] = [],
      fl: number[] = [],
      edge: number[] = [],
      steep: number[] = [],
      idx: number[] = [],
      dep: number[] = [],
      flw: number[] = [];
    const K = 5;
    const dMax = Math.max(1.0, r.def.depth * 1.6);
    let arc = 0;
    for (let i = 0; i < n; i++) {
      const q = r.s[i];
      if (i > 0) arc += Math.hypot(q.x - r.s[i - 1].x, q.z - r.s[i - 1].z);
      const a = r.s[Math.max(0, i - 1)],
        b = r.s[Math.min(n - 1, i + 1)];
      let tx = b.x - a.x,
        tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const w = q.hw * 1.25 + 1.1;
      const st = Math.min(1, Math.max(0, (r.s[Math.max(0, i - 3)].L - r.s[Math.min(n - 1, i + 3)].L) / 6 / 0.06));
      for (let k = 0; k < K; k++) {
        const lat = (k / (K - 1) - 0.5) * 2 * w;
        pos.push(q.x - tz * lat, q.L + 0.02, q.z + tx * lat);
        fl.push(lat, arc);
        const ed = Math.abs(lat) / w;
        edge.push(ed);
        steep.push(st);
        const dd = Math.max(0, 1 - ed * ed * 1.05) * dMax * (0.55 + 0.45 * (1 - st));
        dep.push(dd);
        const sp = (0.55 + st * 1.4) * (0.2 + 0.8 * Math.min(1, dd / 2.5));
        flw.push(tx * sp, tz * sp);
      }
      if (i < n - 1)
        for (let k = 0; k < K - 1; k++) {
          const a0 = i * K + k;
          idx.push(a0, a0 + 1, a0 + K, a0 + 1, a0 + K + 1, a0 + K);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('fl', new THREE.Float32BufferAttribute(fl, 2));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.setAttribute('steep', new THREE.Float32BufferAttribute(steep, 1));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flw, 2));
    g.setAttribute('aSteep', new THREE.Float32BufferAttribute(steep, 1));
    const nor = new Float32Array(pos.length / 3 * 3);
    for (let i = 0; i < nor.length; i += 3) nor[i + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, riverMat);
    m.receiveShadow = true;
    m.name = `Water_${r.def.id}`;
    m.renderOrder = 2;
    riversG.add(m);
  }

  // ----- ribbon helper for terrain-hugging water (trickles)
  const ribbonOnTerrain = (pts: [number, number][], halfW: (i: number) => number, off: number, steepFn: (i: number) => number) => {
    const pos: number[] = [],
      fl: number[] = [],
      edge: number[] = [],
      steep: number[] = [],
      idx: number[] = [];
    let arc = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (i > 0) arc += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      const [px, pz] = pts[Math.max(0, i - 1)],
        [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
      let tx = nx - px,
        tz = nz - pz;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const hw = halfW(i);
      for (let k = 0; k < 3; k++) {
        const lat = (k - 1) * hw;
        const wx = x - tz * lat,
          wz = z + tx * lat;
        const n = normalAt(wx, wz);
        pos.push(wx + n.x * off, groundY(wx, wz) + n.y * off, wz + n.z * off);
        fl.push(lat, arc);
        edge.push(Math.abs(k - 1));
        steep.push(steepFn(i));
      }
      if (i < pts.length - 1)
        for (let k = 0; k < 2; k++) {
          const a0 = i * 3 + k;
          idx.push(a0, a0 + 1, a0 + 3, a0 + 1, a0 + 4, a0 + 3);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('fl', new THREE.Float32BufferAttribute(fl, 2));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.setAttribute('steep', new THREE.Float32BufferAttribute(steep, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  };

  // ----- big waterfalls
  const fallInfo: WaterSystem['fallInfo'] = [];
  for (const wf of waterfalls) {
    const pos: number[] = [],
      fl: number[] = [],
      edge: number[] = [],
      steep: number[] = [],
      idx: number[] = [];
    const rows: number[] = [];
    const total = wf.fw + 36;
    let s = -4;
    let lastY = 1e9;
    while (s <= total) {
      const x = wf.x + wf.ux * s,
        z = wf.z + wf.uz * s;
      const y = groundY(x, z);
      const ds = s > -1 && s < wf.fw + 3 ? 0.12 : 0.6;
      if (Math.abs(lastY - y) > 0.01 || rows.length === 0) rows.push(s);
      lastY = y;
      s += ds;
    }
    const COLS = 11;
    let arc = 0;
    let prev: THREE.Vector3[] | null = null;
    rows.forEach((rs, ri) => {
      const cur: THREE.Vector3[] = [];
      const w = wf.flowHW * (rs < 0 ? 0.55 : rs < wf.fw ? 0.75 + 0.25 * (rs / wf.fw) : 1.0 + (rs - wf.fw) / 60);
      const stp = Math.min(1, Math.max(0, slopeAt(wf.x + wf.ux * rs, wf.z + wf.uz * rs) / 1.6));
      for (let k = 0; k < COLS; k++) {
        const t = (k / (COLS - 1) - 0.5) * 2 * w;
        const x = wf.x + wf.ux * rs - wf.uz * t,
          z = wf.z + wf.uz * rs + wf.ux * t;
        const n = normalAt(x, z);
        const o = rs > -1 && rs < wf.fw + 3 ? 0.55 : 0.28;
        cur.push(new THREE.Vector3(x + n.x * o, groundY(x, z) + n.y * o, z + n.z * o));
      }
      if (prev) arc += prev[Math.floor(COLS / 2)].distanceTo(cur[Math.floor(COLS / 2)]);
      cur.forEach((v, k) => {
        pos.push(v.x, v.y, v.z);
        fl.push((k / (COLS - 1) - 0.5) * 2 * w, arc);
        edge.push(Math.abs(k / (COLS - 1) - 0.5) * 2);
        steep.push(stp);
      });
      if (ri > 0)
        for (let k = 0; k < COLS - 1; k++) {
          const a0 = (ri - 1) * COLS + k;
          idx.push(a0, a0 + 1, a0 + COLS, a0 + 1, a0 + COLS + 1, a0 + COLS);
        }
      prev = cur;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('fl', new THREE.Float32BufferAttribute(fl, 2));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.setAttribute('steep', new THREE.Float32BufferAttribute(steep, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, fallMat);
    m.visible = wf.id !== 'w1'; // Aiguille Falls is drawn by the new falls module (src/falls)
    m.name = `Waterfall_${wf.id}_${wf.name.replace(/\s+/g, '_')}`;
    m.renderOrder = 3;
    fallsG.add(m);
    const bx = wf.x + wf.ux * (wf.fw + 8),
      bz = wf.z + wf.uz * (wf.fw + 8);
    fallInfo.push({ name: wf.name, x: bx, z: bz, y: groundY(bx, bz), baseY: wf.botH });
  }

  // ----- trickles down rock faces
  for (let ti = 0; ti < TRICKLES.length; ti++) {
    let [x, z] = TRICKLES[ti];
    const pts: [number, number][] = [[x, z]];
    let dirx = 0,
      dirz = 0;
    for (let k = 0; k < 150; k++) {
      const e = 1.6;
      const gx = (groundY(x + e, z) - groundY(x - e, z)) / (2 * e),
        gz = (groundY(x, z + e) - groundY(x, z - e)) / (2 * e);
      let dx = -gx,
        dz = -gz;
      const l = Math.hypot(dx, dz);
      if (l < 0.04) break;
      dx /= l;
      dz /= l;
      dirx = dirx * 0.55 + dx * 0.45;
      dirz = dirz * 0.55 + dz * 0.45;
      const dl = Math.hypot(dirx, dirz) || 1;
      x += (dirx / dl) * 2;
      z += (dirz / dl) * 2;
      if (Math.abs(x) > 245 || Math.abs(z) > 245) break;
      const rd = riverDistAt(x, z);
      if (rd < riverHalfWidthAt(x, z) * 1.3 + 1) break;
      pts.push([x, z]);
    }
    if (pts.length < 8) continue;
    const g = ribbonOnTerrain(
      pts,
      (i) => 0.55 + Math.min(1, i / 30) * 0.5,
      0.22,
      (i) => Math.min(1, slopeAt(pts[i][0], pts[i][1]) / 1.2)
    );
    const m = new THREE.Mesh(g, fallMat);
    m.name = `Trickle_${ti}`;
    m.renderOrder = 3;
    fallsG.add(m);
  }

  // ----- mist at waterfall bases
  const mistGeo = new THREE.BufferGeometry();
  const mist: { x: number; y: number; z: number; vy: number; life: number; cx: number; cz: number; cy: number; r: number }[] = [];
  waterfalls.forEach((wf, wi) => {
    const info = fallInfo[wi];
    const count = wi === 0 ? 0 : wi === 1 ? 18 : 10;
    for (let i = 0; i < count; i++)
      mist.push({
        x: 0,
        y: 0,
        z: 0,
        vy: 0.6 + Math.random() * 1.4,
        life: Math.random(),
        cx: wf.x + wf.ux * (wf.fw + 4),
        cz: wf.z + wf.uz * (wf.fw + 4),
        cy: info.y,
        r: wf.flowHW * 1.5 + 4 + wf.drop * 0.08,
      });
  });
  const mpos = new Float32Array(mist.length * 3);
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mpos, 3));
  const mistMat = new THREE.PointsMaterial({
    map: tex.fog,
    size: 16,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    color: 0xe4f3f5,
    sizeAttenuation: true,
  });
  // cap sprite size and fade near the camera so close-up mist cannot white-out / overdraw the screen
  mistMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvNear = smoothstep(6.0, 40.0, -mvPosition.z);\ngl_PointSize = min(gl_PointSize, 140.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vNear;')
      .replace('#include <alphatest_fragment>', 'diffuseColor.a *= vNear;\n#include <alphatest_fragment>');
  };
  const mistPts = new THREE.Points(mistGeo, mistMat);
  mistPts.name = 'Waterfall_Mist';
  mistPts.frustumCulled = false;
  fallsG.add(mistPts);
  const seedR = (i: number, k: number) => {
    const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const updateMist = (dt: number) => {
    mist.forEach((m, i) => {
      m.life += dt * 0.08 * m.vy;
      if (m.life > 1) m.life -= 1;
      const a = seedR(i, 1) * Math.PI * 2 + m.life * 0.6;
      const rr = m.r * (0.3 + seedR(i, 2) * 0.9);
      mpos[i * 3] = m.cx + Math.cos(a) * rr;
      mpos[i * 3 + 2] = m.cz + Math.sin(a) * rr;
      mpos[i * 3 + 1] = m.cy + 1 + m.life * (10 + seedR(i, 3) * 22);
    });
    (mistGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  };
  updateMist(0);

  let last = 0;
  const update = (t: number, _cam: THREE.Vector3) => {
    uniforms.uTime.value = t;
    riverU.uTime.value = t;
    for (const m of matsToSync) {
      (m.uniforms.uTime as THREE.IUniform).value = t;
      for (const k of Object.keys(uniforms)) if (m.uniforms[k]) m.uniforms[k].value = uniforms[k].value;
    }
    const dt = Math.min(0.1, t - last);
    last = t;
    updateMist(dt);
  };

  return { group, rivers: riversG, falls: fallsG, uniforms, update, fallInfo };
}
