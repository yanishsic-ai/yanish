import * as THREE from 'three';
import { GeoBuilder } from './geoBuilder';
import { mulberry32 } from './noise';
import type { TextureSet } from './textures';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);

export const windUniforms = {
  uTime: { value: 0 },
  uWind: { value: 1 },
};

export interface PlantVariant {
  id: string;
  group: string; // e.g. Pines, Broadleaf, Bamboo...
  geoms: (THREE.BufferGeometry | null)[];
  mats: THREE.Material[];
  mats2?: THREE.Material[];
  ranges: [number, number, number]; // max distance for LOD0, LOD1, LOD2
  cast: [boolean, boolean, boolean];
}

// ---------------------------------------------------------------------------------------------
// materials with wind
// ---------------------------------------------------------------------------------------------
function addWind(mat: THREE.MeshStandardMaterial, flutter: number, noNormalFlip: boolean) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float wind;\nuniform float uTime;\nuniform float uWind;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec4 wpw = modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
  #else
  vec4 wpw = modelMatrix * vec4(0.0,0.0,0.0,1.0);
  #endif
  float ph = wpw.x*0.071 + wpw.z*0.093;
  float gust = 0.6*sin(uTime*1.25 + ph) + 0.4*sin(uTime*2.3 + ph*1.9) + 0.25*sin(uTime*0.37 + ph*0.3);
  float w2 = wind*wind;
  transformed.x += (gust*0.33 + 0.12) * w2 * uWind;
  transformed.z += cos(uTime*1.05 + ph*1.3) * 0.2 * w2 * uWind;
  float fl = ${flutter.toFixed(3)} * wind;
  transformed += vec3(sin(uTime*7.3 + position.x*5.1 + position.z*3.7), sin(uTime*6.1 + position.y*4.3), cos(uTime*8.1 + position.x*4.0))*fl*uWind;
}`
      );
    if (noNormalFlip) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')
      );
    }
  };
  mat.customProgramCacheKey = () => `wind-${flutter}-${noNormalFlip}`;
}

export interface PlantMaterials {
  bark: THREE.MeshStandardMaterial;
  barkThin: THREE.MeshStandardMaterial;
  culm: THREE.MeshStandardMaterial;
  pine: THREE.MeshStandardMaterial;
  fir: THREE.MeshStandardMaterial;
  pineBB: THREE.MeshStandardMaterial;
  broad: THREE.MeshStandardMaterial;
  broadBB: THREE.MeshStandardMaterial;
  bamboo: THREE.MeshStandardMaterial;
  bambooBB: THREE.MeshStandardMaterial;
  bush: THREE.MeshStandardMaterial;
  fern: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  flowers: THREE.MeshStandardMaterial[];
}

function foliage(map: THREE.Texture, opts: { flutter?: number; alpha?: number; env?: number; rough?: number } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map,
    alphaTest: opts.alpha ?? 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: opts.rough ?? 0.85,
    metalness: 0,
    envMapIntensity: opts.env ?? 0.7,
  });
  addWind(m, opts.flutter ?? 0.05, true);
  return m;
}

export function makePlantMaterials(tex: TextureSet): PlantMaterials {
  const bark = new THREE.MeshStandardMaterial({
    map: tex.bark,
    normalMap: tex.barkN,
    normalScale: new THREE.Vector2(1.1, 1.1),
    vertexColors: true,
    roughness: 0.95,
    envMapIntensity: 0.5,
  });
  addWind(bark, 0, false);
  const barkThin = bark.clone();
  addWind(barkThin, 0, false);
  const culm = new THREE.MeshStandardMaterial({ map: tex.culm, vertexColors: true, roughness: 0.55, envMapIntensity: 0.9 });
  addWind(culm, 0, false);
  return {
    bark,
    barkThin,
    culm,
    pine: foliage(tex.pineSpray, { flutter: 0.035 }),
    fir: foliage(tex.firSpray, { flutter: 0.03 }),
    pineBB: foliage(tex.pineBillboard, { flutter: 0, alpha: 0.5 }),
    broad: foliage(tex.broadleaf, { flutter: 0.09, rough: 0.7 }),
    broadBB: foliage(tex.broadleafBillboard, { flutter: 0, alpha: 0.5 }),
    bamboo: foliage(tex.bambooLeaf, { flutter: 0.1, rough: 0.7 }),
    bambooBB: foliage(tex.bambooBillboard, { flutter: 0, alpha: 0.5 }),
    bush: foliage(tex.bushLeaf, { flutter: 0.06 }),
    fern: foliage(tex.fern, { flutter: 0.03 }),
    grass: foliage(tex.grassBlade, { flutter: 0.0, alpha: 0.35, env: 0.5 }),
    flowers: tex.flowers.map((t) => foliage(t, { flutter: 0.0, alpha: 0.4, env: 0.5 })),
  };
}

// ---------------------------------------------------------------------------------------------
// primitives
// ---------------------------------------------------------------------------------------------
function frameFor(t: THREE.Vector3, ref: THREE.Vector3) {
  const a = new V().crossVectors(t, ref).normalize();
  if (a.lengthSq() < 1e-6) a.set(1, 0, 0);
  const b = new V().crossVectors(t, a).normalize();
  return { a, b };
}

function tube(
  b: GeoBuilder,
  pts: THREE.Vector3[],
  radii: number[],
  sides: number,
  tint: [number, number, number],
  windAt: (t: number) => number,
  vPerMeter: number,
  closeTop = true,
  tintTopDark = 0
) {
  const rings: number[][] = [];
  let ref = Math.abs(pts[1].clone().sub(pts[0]).normalize().y) > 0.9 ? new V(1, 0, 0) : new V(0, 1, 0);
  let len = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const t = (pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)])).normalize();
    const { a, b: bb } = frameFor(t, ref);
    ref = a;
    if (i > 0) len += p.distanceTo(pts[i - 1]);
    const row: number[] = [];
    for (let k = 0; k <= sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const c = Math.cos(ang),
        s = Math.sin(ang);
      const nx = a.x * c + bb.x * s,
        ny = a.y * c + bb.y * s,
        nz = a.z * c + bb.z * s;
      const r = radii[i];
      const d = 1 - tintTopDark * (i / (pts.length - 1));
      row.push(
        b.vert(p.x + nx * r, p.y + ny * r, p.z + nz * r, nx, ny, nz, k / sides, len * vPerMeter, tint[0] * d, tint[1] * d, tint[2] * d, windAt(i / (pts.length - 1)))
      );
    }
    rings.push(row);
  }
  for (let i = 0; i < rings.length - 1; i++)
    for (let k = 0; k < sides; k++) {
      b.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]);
    }
  if (closeTop) {
    const p = pts[pts.length - 1];
    const top = b.vert(p.x, p.y, p.z, 0, 1, 0, 0.5, len * vPerMeter, tint[0], tint[1], tint[2], windAt(1));
    const row = rings[rings.length - 1];
    for (let k = 0; k < sides; k++) b.tri(row[k], row[k + 1], top);
  }
}

/** sprig card: twig runs along u (0=base..1=tip) centred on v=0.5 */
function sprayCard(
  b: GeoBuilder,
  start: THREE.Vector3,
  dir: THREE.Vector3,
  side: THREE.Vector3,
  W: number,
  H: number,
  tint: [number, number, number],
  w0: number,
  w1: number,
  n: THREE.Vector3
) {
  const q = (u: number, v: number) => start.clone().addScaledVector(dir, u * W).addScaledVector(side, (v - 0.5) * H);
  const ids = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([u, v]) => {
    const p = q(u, v);
    const shade = 0.75 + 0.25 * u; // darker near trunk
    return b.vert(p.x, p.y, p.z, n.x, n.y, n.z, u, v, tint[0] * shade, tint[1] * shade, tint[2] * shade, w0 + (w1 - w0) * u);
  });
  b.quad(ids[0], ids[1], ids[2], ids[3]);
}

/** card standing on `base`, bottom-centre anchored (v=0 at the base) */
function standCard(
  b: GeoBuilder,
  base: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  W: number,
  H: number,
  tint: [number, number, number],
  windTop: number,
  n: THREE.Vector3
) {
  const ids = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([u, v]) => {
    const p = base.clone().addScaledVector(right, (u - 0.5) * W).addScaledVector(up, v * H);
    const sh = 0.7 + 0.3 * v;
    return b.vert(p.x, p.y, p.z, n.x, n.y, n.z, u, v, tint[0] * sh, tint[1] * sh, tint[2] * sh, windTop * v);
  });
  b.quad(ids[0], ids[1], ids[2], ids[3]);
}

/** card centred on c (leaf clusters) */
function centreCard(
  b: GeoBuilder,
  c: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  W: number,
  tint: [number, number, number],
  wind: number,
  n: THREE.Vector3
) {
  const ids = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([u, v]) => {
    const p = c.clone().addScaledVector(right, (u - 0.5) * W).addScaledVector(up, (v - 0.5) * W);
    return b.vert(p.x, p.y, p.z, n.x, n.y, n.z, u, v, tint[0], tint[1], tint[2], wind);
  });
  b.quad(ids[0], ids[1], ids[2], ids[3]);
}

function merge(builders: GeoBuilder[]): THREE.BufferGeometry {
  const all = new GeoBuilder();
  const groups: [number, number][] = [];
  for (const bd of builders) {
    const start = all.idx.length;
    all.append(bd);
    groups.push([start, bd.idx.length]);
  }
  const g = all.build({ color: true, wind: true });
  groups.forEach(([s, c], i) => g.addGroup(s, c, i));
  return g;
}

const randDir = (r: () => number) => new V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();

// ---------------------------------------------------------------------------------------------
// conifers
// ---------------------------------------------------------------------------------------------
interface PineParams {
  id: string;
  H: number;
  cs: number; // crown start (fraction)
  R0: number;
  levels: number;
  blen: number;
  droop: number;
  fir: boolean;
  seed: number;
  lean: number;
  tint: [number, number, number];
}

function pineGeometries(p: PineParams, m: PlantMaterials): PlantVariant {
  const mk = (lod: number) => {
    const r = mulberry32(p.seed * 101 + lod * 7 + 3);
    const trunk = new GeoBuilder();
    const leaf = new GeoBuilder();
    const H = p.H;
    const leanX = (r() - 0.5) * p.lean,
      leanZ = (r() - 0.5) * p.lean;
    const trunkAt = (t: number) =>
      new V(leanX * Math.sin(t * 2.4) * H * 0.05 + Math.sin(t * 9 + p.seed) * 0.05, t * H * 0.985, leanZ * Math.sin(t * 2.4) * H * 0.05 + Math.cos(t * 7 + p.seed) * 0.05);
    const radiusAt = (t: number) => p.R0 * Math.pow(1 - t, 0.92) * (1 - 0.25 * t) + 0.02;
    const segs = lod === 0 ? 11 : lod === 1 ? 6 : 3;
    const pts: THREE.Vector3[] = [],
      radii: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pts.push(trunkAt(t));
      radii.push(radiusAt(t) * (t < 0.07 ? 1 + (0.07 - t) * 5 : 1));
    }
    const sides = lod === 0 ? 9 : 5;
    const tintB: [number, number, number] = [0.85 + r() * 0.3, 0.85 + r() * 0.25, 0.85 + r() * 0.2];
    tube(trunk, pts, radii, sides, tintB, (t) => t * 0.25, 0.35 / Math.max(0.15, p.R0 * 2), false);
    if (lod === 0) {
      // root flare
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + r() * 0.6;
        const d = new V(Math.cos(a), 0, Math.sin(a));
        const rp = [
          d.clone().multiplyScalar(p.R0 * 0.6).add(new V(0, 0.75, 0)),
          d.clone().multiplyScalar(p.R0 * 1.5).add(new V(0, 0.28, 0)),
          d.clone().multiplyScalar(p.R0 * 2.8 + 0.3).add(new V(0, -0.12, 0)),
        ];
        tube(trunk, rp, [p.R0 * 0.55, p.R0 * 0.34, p.R0 * 0.1], 5, tintB, () => 0, 0.4, true);
      }
    }
    const crownMid = new V(0, H * (p.cs + (1 - p.cs) * 0.42), 0);
    const nOut = (pt: THREE.Vector3) => pt.clone().sub(crownMid).setY(pt.y - crownMid.y).multiplyScalar(1).normalize().lerp(UP, 0.32).normalize();
    const levels = lod === 0 ? p.levels : lod === 1 ? Math.round(p.levels * 0.75) : 0;
    let ang0 = r() * 6;
    // dead stubs on the lower trunk
    if (lod === 0 && p.cs > 0.25)
      for (let k = 0; k < 7; k++) {
        const t = 0.1 + r() * (p.cs - 0.1);
        const a = r() * 6.28;
        const s = trunkAt(t);
        const d = new V(Math.cos(a), 0.12, Math.sin(a)).normalize();
        tube(trunk, [s, s.clone().addScaledVector(d, 0.4 + r() * 0.6)], [radiusAt(t) * 0.22, 0.012], 4, tintB, () => 0.1, 1, true);
      }
    for (let li = 0; li < levels; li++) {
      const u = li / Math.max(1, levels - 1);
      const t = p.cs + (0.985 - p.cs) * u;
      const nb = Math.max(3, Math.round((p.fir ? 7 : 6) * (1 - 0.45 * u)));
      ang0 += 2.4 + r();
      for (let k = 0; k < nb; k++) {
        const a = ang0 + (k / nb) * Math.PI * 2 + (r() - 0.5) * 0.7;
        const d = new V(Math.cos(a), 0, Math.sin(a));
        // the upper crown keeps real foliage up to the tip (a floor on the branch length), so no tree ends in a bare spike
        const prof = p.fir ? Math.max(0.2, Math.pow(1 - u, 0.88) * 0.95 + 0.07) : Math.max(0.32, (1 - Math.pow(u, 0.9)) * 0.85 + 0.12);
        const len = Math.max(1.0, H * p.blen * prof * (0.7 + r() * 0.5));
        const s = trunkAt(t + (r() - 0.5) * 0.015);
        s.x += d.x * radiusAt(t) * 0.6;
        s.z += d.z * radiusAt(t) * 0.6;
        const dr = p.droop;
        const c1 = s.clone().addScaledVector(d, len * 0.45).addScaledVector(UP, len * (0.1 - dr * 0.1));
        const c2 = s.clone().addScaledVector(d, len * 0.9).addScaledVector(UP, len * (0.06 - dr * 0.3));
        const c3 = s.clone().addScaledVector(d, len).addScaledVector(UP, len * (0.05 - dr * 0.44));
        // branches may reach the ground but never dip into it
        c1.y = Math.max(c1.y, 0.3);
        c2.y = Math.max(c2.y, 0.3);
        c3.y = Math.max(c3.y, 0.3);
        const curve = new THREE.CatmullRomCurve3([s, c1, c2, c3]);
        const side = new V(-d.z, 0, d.x);
        if (lod === 0) {
          const br0 = Math.max(0.02, radiusAt(t) * 0.32);
          tube(trunk, curve.getPoints(3), [br0, br0 * 0.62, br0 * 0.36, 0.01], 4, tintB, (tt) => 0.25 + tt * 0.5, 1.2, true);
          const cnt = Math.max(2, Math.round(len / 1.5));
          const tintL: [number, number, number] = [p.tint[0] * (0.85 + r() * 0.3), p.tint[1] * (0.85 + r() * 0.3), p.tint[2] * (0.85 + r() * 0.3)];
          for (let i = 0; i < cnt; i++) {
            const tp = (i + 0.2) / cnt;
            const st = curve.getPoint(tp);
            const dir = curve.getTangent(Math.min(1, tp + 0.02)).clone();
            const W = (len / cnt) * 2.3 + 0.3;
            const Hh = W * (p.fir ? 0.8 : 0.95);
            const sd = new V().crossVectors(dir, UP).normalize();
            const nn = nOut(st.clone().addScaledVector(dir, W * 0.5));
            const wBase = 0.45 + 0.4 * (st.y / H);
            sprayCard(leaf, st, dir, sd, W, Hh, tintL, wBase, wBase + 0.25, nn);
            const tilt = sd.clone().multiplyScalar(0.55).addScaledVector(UP, 0.83).normalize();
            sprayCard(leaf, st, dir, tilt, W * 0.95, Hh, tintL, wBase, wBase + 0.25, nn);
          }
        } else {
          const tintL: [number, number, number] = [p.tint[0] * (0.85 + r() * 0.3), p.tint[1] * (0.85 + r() * 0.3), p.tint[2] * (0.85 + r() * 0.3)];
          const W = len * 1.3 + 0.5;
          const tip = curve.getPoint(1);
          const dir = new V().subVectors(tip, s).normalize();
          const nn = nOut(tip);
          sprayCard(leaf, s, dir, side, W, W * 0.9, tintL, 0.5 + 0.4 * t, 0.8 + 0.2 * t, nn);
          if (k % 2 === 0) {
            const tilt = side.clone().multiplyScalar(0.5).addScaledVector(UP, 0.86).normalize();
            sprayCard(leaf, s, dir, tilt, W * 0.9, W * 0.8, tintL, 0.5 + 0.4 * t, 0.8 + 0.2 * t, nn);
          }
        }
      }
    }
    if (lod < 2) {
      // leader tip
      const top = trunkAt(0.985);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI;
        const dir = new V(Math.cos(a) * 0.12, 1, Math.sin(a) * 0.12).normalize();
        sprayCard(leaf, top.clone().addScaledVector(UP, -H * 0.16), dir, new V(Math.cos(a + 1.57), 0, Math.sin(a + 1.57)), H * 0.2, H * 0.2, p.tint, 0.85, 1, UP);
      }
    }
    if (lod === 2) {
      const crownH = H * (1 - p.cs * 0.88);
      const cw = p.fir ? H * 0.44 : H * 0.38;
      const v0 = p.cs > 0.25 ? 0.12 : 0;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI;
        const right = new V(Math.cos(a), 0, Math.sin(a));
        const base = new V(0, H - crownH, 0);
        const ids = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ].map(([u, v]) => {
          const pp = base.clone().addScaledVector(right, (u - 0.5) * cw).addScaledVector(UP, v * crownH);
          const sh = 0.85 + 0.15 * v;
          return leaf.vert(pp.x, pp.y, pp.z, 0, 1, 0, u, v0 + v * (1 - v0), p.tint[0] * sh, p.tint[1] * sh, p.tint[2] * sh, 0.5 * v);
        });
        leaf.quad(ids[0], ids[1], ids[2], ids[3]);
      }
      // trunk stick for tall pines
      tube(trunk, [new V(0, 0, 0), new V(0, H * (1 - crownH / H) + 0.5, 0)], [p.R0 * 0.8, p.R0 * 0.35], 3, tintB, () => 0, 0.5, false);
    }
    return merge([trunk, leaf]);
  };
  return {
    id: p.id,
    group: 'Pines',
    geoms: [mk(0), mk(1), mk(2)],
    mats: [m.bark, p.fir ? m.fir : m.pine],
    mats2: [m.bark, m.pineBB],
    ranges: [58, 190, 1500],
    cast: [true, true, false],
  };
}

// LOD2 uses the billboard texture: swap material for LOD2 in variant manager
export function pineVariants(m: PlantMaterials): PlantVariant[] {
  const defs: PineParams[] = [
    { id: 'pine_tall_a', H: 24, cs: 0.42, R0: 0.42, levels: 20, blen: 0.17, droop: 0.4, fir: false, seed: 1, lean: 0.8, tint: [1, 1, 0.95] },
    { id: 'pine_tall_b', H: 28, cs: 0.55, R0: 0.4, levels: 20, blen: 0.14, droop: 0.2, fir: false, seed: 2, lean: 1.4, tint: [0.95, 1.02, 0.95] },
    { id: 'pine_scots', H: 19, cs: 0.35, R0: 0.34, levels: 18, blen: 0.2, droop: 0.55, fir: false, seed: 3, lean: 1.2, tint: [1.05, 1.0, 0.9] },
    { id: 'fir_conical', H: 20, cs: 0.3, R0: 0.34, levels: 24, blen: 0.24, droop: 0.15, fir: true, seed: 4, lean: 0.4, tint: [0.85, 0.98, 0.95] },
    { id: 'fir_narrow', H: 25, cs: 0.38, R0: 0.34, levels: 26, blen: 0.16, droop: 0.05, fir: true, seed: 5, lean: 0.3, tint: [0.8, 0.95, 0.95] },
    { id: 'spruce_young', H: 11, cs: 0.2, R0: 0.2, levels: 16, blen: 0.3, droop: 0.3, fir: true, seed: 6, lean: 0.4, tint: [0.95, 1.05, 0.9] },
  ];
  return defs.map((d) => {
    const v = pineGeometries(d, m);
    return v;
  });
}

// ---------------------------------------------------------------------------------------------
// broadleaf / tropical
// ---------------------------------------------------------------------------------------------
function broadVariant(id: string, m: PlantMaterials, o: { H: number; crown: number; R0: number; limbs: number; seed: number; flat: number; tint: [number, number, number] }): PlantVariant {
  const mk = (lod: number) => {
    const r = mulberry32(o.seed * 55 + lod);
    const trunk = new GeoBuilder();
    const leaf = new GeoBuilder();
    const H = o.H;
    const tintB: [number, number, number] = [0.75 + r() * 0.2, 0.72 + r() * 0.2, 0.68 + r() * 0.2];
    const sides = lod === 0 ? 9 : 5;
    const trunkH = H * 0.52;
    const trunkAt = (t: number) => new V(Math.sin(t * 3 + o.seed) * 0.28, t * trunkH, Math.cos(t * 2.5 + o.seed) * 0.28);
    const pts: THREE.Vector3[] = [],
      radii: number[] = [];
    const segs = lod === 0 ? 8 : 4;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pts.push(trunkAt(t));
      radii.push(o.R0 * (1 - 0.35 * t) * (t < 0.1 ? 1 + (0.1 - t) * 4 : 1));
    }
    tube(trunk, pts, radii, sides, tintB, (t) => t * 0.1, 0.35 / (o.R0 * 2), true);
    if (lod === 0)
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + r();
        const d = new V(Math.cos(a), 0, Math.sin(a));
        tube(
          trunk,
          [d.clone().multiplyScalar(o.R0 * 0.5).add(new V(0, 1.6, 0)), d.clone().multiplyScalar(o.R0 * 1.4).add(new V(0, 0.5, 0)), d.clone().multiplyScalar(o.R0 * 2.8 + 0.4).add(new V(0, -0.15, 0))],
          [o.R0 * 0.5, o.R0 * 0.35, o.R0 * 0.1],
          5,
          tintB,
          () => 0,
          0.4,
          true
        );
      }
    const top = trunkAt(1);
    const crownC = top.clone().add(new V(0, H * 0.18, 0));
    const clusters: THREE.Vector3[] = [];
    for (let l = 0; l < o.limbs; l++) {
      const a = (l / o.limbs) * Math.PI * 2 + r() * 0.8;
      const elev = 0.35 + r() * 0.5 - o.flat * 0.15;
      const d = new V(Math.cos(a) * Math.cos(elev), Math.sin(elev), Math.sin(a) * Math.cos(elev));
      const Ll = o.crown * (0.75 + r() * 0.35);
      const s = trunkAt(0.85 + r() * 0.15);
      const mid = s.clone().addScaledVector(d, Ll * 0.5).add(new V(0, Ll * 0.08, 0));
      const end = s.clone().addScaledVector(d, Ll).add(new V(0, Ll * 0.1 * (1 - o.flat), 0));
      const curve = new THREE.CatmullRomCurve3([s, mid, end]);
      const rp = o.R0 * 0.55;
      if (lod < 2) tube(trunk, curve.getPoints(lod === 0 ? 5 : 2), lod === 0 ? [rp, rp * 0.85, rp * 0.7, rp * 0.5, rp * 0.34, rp * 0.2] : [rp, rp * 0.5, rp * 0.2], lod === 0 ? 6 : 4, tintB, (t) => 0.1 + t * 0.4, 0.5, true);
      clusters.push(end.clone());
      clusters.push(curve.getPoint(0.7));
      if (lod === 0) {
        for (const sg of [-1, 1]) {
          const sub = curve.getPoint(0.55);
          const d2 = d.clone().applyAxisAngle(UP, sg * 0.8).normalize();
          const e2 = sub.clone().addScaledVector(d2, Ll * 0.45).add(new V(0, Ll * 0.06, 0));
          tube(trunk, [sub, sub.clone().lerp(e2, 0.5).add(new V(0, 0.15, 0)), e2], [rp * 0.4, rp * 0.28, rp * 0.1], 4, tintB, (t) => 0.3 + t * 0.4, 0.8, true);
          clusters.push(e2);
        }
      }
    }
    // lower limbs: branches and leaves come down close to the ground instead of a bare trunk
    const lowN = 0; // crowns stay high: the ground level under the trees is open and the road can be seen through the trunks
    for (let l = 0; l < lowN; l++) {
      const a = (l / lowN) * Math.PI * 2 + r() * 0.8;
      const d = new V(Math.cos(a), 0.2 + r() * 0.15, Math.sin(a)).normalize();
      const Ll = o.crown * (0.55 + r() * 0.25);
      const s0 = trunkAt(0.14 + l * 0.09 + r() * 0.04);
      const end = s0.clone().addScaledVector(d, Ll);
      end.y = Math.max(end.y - Ll * 0.15, 0.7);
      const mid = s0.clone().lerp(end, 0.5).add(new V(0, Ll * 0.08, 0));
      const curve = new THREE.CatmullRomCurve3([s0, mid, end]);
      const rp = o.R0 * 0.4;
      tube(trunk, curve.getPoints(lod === 0 ? 4 : 2), lod === 0 ? [rp, rp * 0.8, rp * 0.6, rp * 0.4, rp * 0.2] : [rp, rp * 0.55, rp * 0.2], lod === 0 ? 5 : 4, tintB, (t) => 0.1 + t * 0.4, 0.5, true);
      clusters.push(end.clone().add(new V(0, 0.5, 0)), curve.getPoint(0.6));
    }
    clusters.push(top.clone().add(new V(0, H * 0.3, 0)));
    const perCluster = lod === 0 ? 8 : lod === 1 ? 4 : 0;
    const csize = o.crown * (lod === 0 ? 0.62 : 0.8);
    for (const c of clusters) {
      for (let k = 0; k < perCluster; k++) {
        const off = randDir(r).multiplyScalar(csize * 0.5 * r());
        off.y *= 0.6;
        const cc = c.clone().add(off);
        const n = cc.clone().sub(crownC).normalize().lerp(UP, 0.25).normalize();
        const right = randDir(r);
        const up = new V().crossVectors(right, randDir(r)).normalize();
        const sh = 0.7 + 0.4 * ((cc.y - top.y) / (H * 0.6) + 0.3);
        centreCard(leaf, cc, right, up.lengthSq() < 0.1 ? UP : up, csize * (0.8 + r() * 0.5), [o.tint[0] * sh, o.tint[1] * sh, o.tint[2] * sh], 0.55 + r() * 0.4, n);
      }
    }
    if (lod === 2) {
      const cw = o.crown * 2.3,
        chh = H * 1.06;
      for (let k = 0; k < 2; k++) {
        const a = (k / 2) * Math.PI * 0.5 + 0.3;
        const right = new V(Math.cos(a), 0, Math.sin(a));
        const ids = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ].map(([u, v]) => {
          const pp = right.clone().multiplyScalar((u - 0.5) * cw).add(new V(0, v * chh, 0));
          return leaf.vert(pp.x, pp.y, pp.z, 0, 1, 0, u, v, o.tint[0], o.tint[1], o.tint[2], 0.5 * v);
        });
        leaf.quad(ids[0], ids[1], ids[2], ids[3]);
      }
      tube(trunk, [new V(0, 0, 0), new V(0, trunkH, 0)], [o.R0, o.R0 * 0.6], 4, tintB, () => 0, 0.4, false);
    }
    return merge([trunk, leaf]);
  };
  return { id, group: 'Broadleaf', geoms: [mk(0), mk(1), mk(2)], mats: [m.bark, m.broad], mats2: [m.bark, m.broadBB], ranges: [60, 190, 1400], cast: [true, true, false] };
}

export function broadVariants(m: PlantMaterials): PlantVariant[] {
  return [
    broadVariant('rain_tree', m, { H: 14, crown: 7.5, R0: 0.48, limbs: 5, seed: 1, flat: 0.9, tint: [0.95, 1.0, 0.85] }),
    broadVariant('emergent_tropical', m, { H: 22, crown: 6, R0: 0.62, limbs: 5, seed: 2, flat: 0.2, tint: [0.85, 1.0, 0.85] }),
    broadVariant('understory_tree', m, { H: 9, crown: 4.6, R0: 0.3, limbs: 4, seed: 3, flat: 0.5, tint: [1.05, 1.05, 0.85] }),
  ];
}

// ---------------------------------------------------------------------------------------------
// bamboo
// ---------------------------------------------------------------------------------------------
export function bambooVariants(m: PlantMaterials): PlantVariant[] {
  const mkClump = (seed: number, culmsN: number, Hbase: number): PlantVariant => {
    const mk = (lod: number) => {
      const r = mulberry32(seed * 91 + lod);
      const culm = new GeoBuilder();
      const leaf = new GeoBuilder();
      const n = lod === 0 ? culmsN : lod === 1 ? Math.round(culmsN * 0.7) : 0;
      for (let c = 0; c < n; c++) {
        const a = r() * Math.PI * 2;
        const rad = Math.sqrt(r()) * 1.5;
        const base = new V(Math.cos(a) * rad, -0.15, Math.sin(a) * rad);
        const H = Hbase * (0.7 + r() * 0.5);
        const lean = new V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.05 + r() * 0.12);
        const bend = new V(Math.cos(a + (r() - 0.5)), 0, Math.sin(a + (r() - 0.5)));
        const r0 = 0.04 + r() * 0.03;
        const nodeL = lod === 0 ? 0.85 : 2.4;
        const nodes = Math.max(3, Math.round(H / nodeL));
        const pts: THREE.Vector3[] = [],
          radii: number[] = [];
        const at = (t: number) => base.clone().addScaledVector(lean, t * H).addScaledVector(bend, Math.pow(t, 2.6) * H * 0.2).add(new V(0, t * H, 0));
        for (let i = 0; i <= nodes; i++) {
          const t = i / nodes;
          const rr = r0 * (1 - 0.55 * t);
          if (lod === 0 && i > 0) {
            pts.push(at(t - 0.06 / nodes));
            radii.push(rr * 0.92);
          }
          pts.push(at(t));
          radii.push(rr * (lod === 0 ? 1.18 : 1));
          if (lod === 0 && i < nodes) {
            pts.push(at(t + 0.06 / nodes));
            radii.push(rr * 0.92);
          }
        }
        const sh = 0.85 + r() * 0.3;
        // v maps one internode to one texture repeat
        tube(culm, pts, radii, lod === 0 ? 5 : 4, [sh, sh, sh * 0.9], (t) => t * 0.8, 1 / nodeL, true);
        // leaves
        const leafStart = lod === 0 ? Math.floor(nodes * 0.55) : Math.floor(nodes * 0.4);
        for (let i = leafStart; i <= nodes; i++) {
          const t = i / nodes;
          const p = at(t);
          const k = lod === 0 ? 2 : 1;
          for (let q = 0; q < k; q++) {
            const aa = r() * Math.PI * 2;
            const out = new V(Math.cos(aa), 0, Math.sin(aa));
            const dir = out.clone().multiplyScalar(0.8).add(new V(0, 0.55 + r() * 0.4, 0)).normalize();
            const right = new V().crossVectors(dir, UP).normalize();
            const size = (lod === 0 ? 1.55 : 2.4) * (0.8 + r() * 0.5) * (1.2 - 0.5 * t * 0.0);
            const g = 0.8 + r() * 0.35;
            standCard(leaf, p, right, dir, size, size, [g, g, g * 0.9], 0.85 + 0.15 * t, dir.clone().lerp(UP, 0.5).normalize());
          }
        }
      }
      if (lod === 2) {
        const cw = 4.4;
        const chh = Hbase * 1.0;
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI;
          const right = new V(Math.cos(a), 0, Math.sin(a));
          const ids = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ].map(([u, v]) => {
            const pp = right.clone().multiplyScalar((u - 0.5) * cw).add(new V(0, v * chh, 0));
            const sh = 0.8 + 0.25 * v;
            return leaf.vert(pp.x, pp.y, pp.z, 0, 1, 0, u, v, sh, sh, sh * 0.9, 0.7 * v);
          });
          leaf.quad(ids[0], ids[1], ids[2], ids[3]);
        }
      }
      return merge([culm, leaf]);
    };
    return { id: `bamboo_clump_${seed}`, group: 'Bamboo', geoms: [mk(0), mk(1), mk(2)], mats: [m.culm, m.bamboo], mats2: [m.culm, m.bambooBB], ranges: [34, 130, 1100], cast: [true, false, false] };
  };
  return [mkClump(1, 11, 12), mkClump(2, 13, 9.5), mkClump(3, 9, 14.5)];
}

// ---------------------------------------------------------------------------------------------
// undergrowth: bushes, ferns, grass, flowers
// ---------------------------------------------------------------------------------------------
export function undergrowthVariants(m: PlantMaterials) {
  const bush = (id: string, seed: number, size: number, tint: [number, number, number], mat: THREE.Material): PlantVariant => {
    const mk = (lod: number) => {
      const r = mulberry32(seed * 17 + lod);
      const stems = new GeoBuilder();
      const leaf = new GeoBuilder();
      const n = lod === 0 ? 16 : lod === 1 ? 7 : 3;
      const c0 = new V(0, size * 0.5, 0);
      for (let i = 0; i < n; i++) {
        const off = randDir(r).multiplyScalar(size * 0.55 * Math.cbrt(r()));
        off.y = Math.abs(off.y) * 0.8;
        const c = c0.clone().add(off).setY(Math.max(size * 0.18, c0.y + off.y - size * 0.15));
        const nn = c.clone().sub(c0).normalize().lerp(UP, 0.3).normalize();
        const right = randDir(r);
        const up = randDir(r);
        const sh = 0.75 + r() * 0.35 + (c.y / size) * 0.15;
        centreCard(leaf, c, right, new V().crossVectors(right, up).normalize(), size * (0.85 + r() * 0.4), [tint[0] * sh, tint[1] * sh, tint[2] * sh], 0.5 + r() * 0.5, nn);
      }
      if (lod === 0)
        for (let i = 0; i < 4; i++) {
          const a = r() * 6.28;
          tube(stems, [new V(0, 0, 0), new V(Math.cos(a) * size * 0.2, size * 0.3, Math.sin(a) * size * 0.2), new V(Math.cos(a) * size * 0.35, size * 0.55, Math.sin(a) * size * 0.35)], [0.03, 0.022, 0.012], 4, [0.5, 0.4, 0.3], () => 0.2, 2, true);
        }
      return merge([stems, leaf]);
    };
    return { id, group: 'Bushes', geoms: [mk(0), mk(1), mk(2)], mats: [m.barkThin, mat], ranges: [42, 120, 0], cast: [false, false, false] };
  };
  const fern = (id: string, seed: number, L: number): PlantVariant => {
    const mk = (lod: number) => {
      const r = mulberry32(seed * 23 + lod);
      const empty = new GeoBuilder();
      const leaf = new GeoBuilder();
      const n = lod === 0 ? 9 : 5;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.4;
        const d = new V(Math.cos(a), 0, Math.sin(a));
        const right = new V(-d.z, 0, d.x);
        const len = L * (0.75 + r() * 0.5);
        const W = len * 0.9;
        const rows = lod === 0 ? 4 : 2;
        const ids: number[][] = [];
        for (let j = 0; j <= rows; j++) {
          const v = j / rows;
          const out = v * len * 0.85;
          const hgt = len * (0.85 * v - 0.7 * v * v * (0.4 + r() * 0.0)) * (0.8 + 0.3 * (1 - v)) + 0.05;
          const row: number[] = [];
          for (const u of [0, 1]) {
            const p = d.clone().multiplyScalar(out).addScaledVector(right, (u - 0.5) * W * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.1))));
            p.y = hgt;
            const sh = 0.8 + 0.25 * v;
            row.push(leaf.vert(p.x, p.y, p.z, 0, 1, 0, u, v, sh, sh, sh, 0.3 + v * 0.7));
          }
          ids.push(row);
        }
        for (let j = 0; j < rows; j++) leaf.quad(ids[j][0], ids[j][1], ids[j + 1][1], ids[j + 1][0]);
      }
      return merge([empty, leaf]);
    };
    return { id, group: 'Ferns', geoms: [mk(0), mk(1), null], mats: [m.barkThin, m.fern], ranges: [38, 90, 0], cast: [false, false, false] };
  };
  const tuft = (id: string, seed: number, W: number, H: number, mat: THREE.Material, group: string): PlantVariant => {
    const mk = (cards: number) => {
      const r = mulberry32(seed * 7 + cards);
      const empty = new GeoBuilder();
      const leaf = new GeoBuilder();
      for (let i = 0; i < cards; i++) {
        const a = (i / cards) * Math.PI + r() * 0.3;
        const right = new V(Math.cos(a), 0, Math.sin(a));
        standCard(leaf, new V((r() - 0.5) * 0.15, -0.03, (r() - 0.5) * 0.15), right, UP, W * (0.85 + r() * 0.3), H * (0.85 + r() * 0.3), [1, 1, 1], 1.0, UP);
      }
      return merge([empty, leaf]);
    };
    return { id, group, geoms: [mk(3), mk(2), null], mats: [m.barkThin, mat], ranges: [34, 72, 0], cast: [false, false, false] };
  };
  const bushes = [
    bush('shrub_a', 1, 1.5, [0.95, 1.0, 0.85], m.bush),
    bush('shrub_b', 2, 2.0, [0.85, 1.0, 0.8], m.bush),
    bush('shrub_c', 3, 1.1, [1.05, 1.02, 0.8], m.bush),
  ];
  const ferns = [fern('fern_a', 1, 1.2), fern('fern_b', 2, 0.9)];
  const grass = [tuft('grass_a', 1, 1.0, 0.8, m.grass, 'Grass'), tuft('grass_tall', 2, 1.1, 1.3, m.grass, 'Grass')];
  const flowers = m.flowers.map((fm, i) => tuft(`flowers_${i}`, 10 + i, 0.75, 0.62, fm, 'Flowers'));
  return { bushes, ferns, grass, flowers };
}

// ---------------------------------------------------------------------------------------------
// fallen logs and stumps
// ---------------------------------------------------------------------------------------------
export function logVariants(m: PlantMaterials): PlantVariant[] {
  const mkLog = (seed: number, L: number, R: number, stump: boolean): PlantVariant => {
    const mk = (lod: number) => {
      const r = mulberry32(seed * 13 + lod);
      const trunk = new GeoBuilder();
      const pts: THREE.Vector3[] = [],
        radii: number[] = [];
      const segs = lod === 0 ? 8 : 3;
      if (stump) {
        for (let i = 0; i <= 3; i++) {
          pts.push(new V((r() - 0.5) * 0.04, i * 0.3, 0));
          radii.push(R * (i === 0 ? 1.4 : 1 - i * 0.04));
        }
      } else {
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          pts.push(new V((t - 0.5) * L, R * 0.7 + Math.sin(t * 3.0) * 0.06, Math.sin(t * 5 + seed) * 0.08));
          radii.push(R * (1 - 0.3 * t));
        }
      }
      const sides = lod === 0 ? 9 : 5;
      tube(trunk, pts, radii, sides, [0.75, 0.74, 0.65], () => 0, 0.35 / R, true);
      if (!stump && lod === 0)
        for (let k = 0; k < 3; k++) {
          const t = 0.2 + r() * 0.5;
          const s = new V((t - 0.5) * L, R * 1.1, 0);
          const a = r() * 6;
          tube(trunk, [s, s.clone().add(new V(Math.cos(a) * 0.6, 0.5, Math.sin(a) * 0.6))], [R * 0.2, 0.012], 4, [0.7, 0.66, 0.55], () => 0, 1, true);
        }
      const empty = new GeoBuilder();
      return merge([trunk, empty]);
    };
    return { id: stump ? `stump_${seed}` : `fallen_log_${seed}`, group: 'FallenLogs', geoms: [mk(0), mk(1), null], mats: [m.bark, m.barkThin], ranges: [60, 200, 0], cast: [true, false, false] };
  };
  return [mkLog(1, 6.5, 0.34, false), mkLog(2, 9, 0.42, false), mkLog(3, 4.2, 0.26, false), mkLog(4, 0, 0.36, true)];
}
