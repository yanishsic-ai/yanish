import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geoBuilder';
import { mulberry32, noise2, smoothstep } from './noise';
import type { PlantVariant } from './plants';
import type { TextureSet } from './textures';

const V = THREE.Vector3;

function n3(x: number, y: number, z: number, f: number, seed: number) {
  return (noise2(x * f + seed, y * f) + noise2(y * f + 5.2, z * f - seed) + noise2(z * f, x * f + 3.7 + seed)) / 3;
}

function rockGeometry(seed: number, detail: number, o: { stretch: [number, number, number]; cuts: number; rough: number; moss: number; slab: number }) {
  const r = mulberry32(seed * 77 + 5);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const planes: { n: THREE.Vector3; c: number }[] = [];
  for (let i = 0; i < o.cuts; i++) planes.push({ n: new V(r() - 0.5, (r() - 0.5) * 0.9 + 0.1, r() - 0.5).normalize(), c: 0.55 + r() * 0.25 });
  const disp: number[] = [];
  const v = new V();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const base = v.clone();
    let d = 1 + n3(v.x, v.y, v.z, 1.3, seed * 9) * 0.34 + n3(v.x, v.y, v.z, 3.4, seed * 3) * 0.14 * o.rough;
    // cracks / strata
    d += Math.sin((v.y + n3(v.x, v.y, v.z, 2, seed) * 0.6) * (7 + o.slab * 5)) * 0.025 * o.rough;
    v.multiplyScalar(d);
    for (const p of planes) {
      const dd = v.dot(p.n) - p.c;
      if (dd > 0) v.addScaledVector(p.n, -dd * 0.92);
    }
    v.x *= o.stretch[0];
    v.y *= o.stretch[1];
    v.z *= o.stretch[2];
    if (v.y < -0.5 * o.stretch[1]) v.y = -0.5 * o.stretch[1] + (v.y + 0.5 * o.stretch[1]) * 0.1;
    pos.setXYZ(i, v.x, v.y, v.z);
    disp.push(v.length() / Math.max(0.2, base.length()));
  }
  g.computeVertexNormals();
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const col = new Float32Array(pos.count * 3);
  const wind = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const nx = nor.getX(i),
      ny = nor.getY(i),
      nz = nor.getZ(i);
    const ax = Math.abs(nx),
      ay = Math.abs(ny),
      az = Math.abs(nz);
    const sc = 0.45;
    if (ax > ay && ax > az) uv.set([pos.getZ(i) * sc, pos.getY(i) * sc], i * 2);
    else if (ay > az) uv.set([pos.getX(i) * sc, pos.getZ(i) * sc], i * 2);
    else uv.set([pos.getX(i) * sc, pos.getY(i) * sc], i * 2);
    const m = smoothstep(0.45, 0.92, ny) * o.moss * (0.6 + 0.4 * noise2(pos.getX(i) * 3, pos.getZ(i) * 3));
    const ao = 0.78 + 0.3 * Math.min(1, disp[i]);
    col[i * 3] = ao * (1 - m * 0.5);
    col[i * 3 + 1] = ao * (1 - m * 0.12 + m * 0.02);
    col[i * 3 + 2] = ao * (1 - m * 0.6);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wind', new THREE.BufferAttribute(wind, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export function rockMaterial(tex: TextureSet) {
  const t = tex.rock.clone();
  t.needsUpdate = true;
  const n = tex.rockN.clone();
  n.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    map: t,
    normalMap: n,
    normalScale: new THREE.Vector2(1.4, 1.4),
    vertexColors: true,
    color: new THREE.Color(0.46, 0.43, 0.39),
    roughness: 0.93,
    metalness: 0,
    envMapIntensity: 0.65,
  });
}

export interface RockLibrary {
  variants: PlantVariant[];
  groups: Record<string, number[]>; // category -> variant indices
}

export function buildRockLibrary(tex: TextureSet): RockLibrary {
  const mat = rockMaterial(tex);
  const defs: { id: string; cat: string; seed: number; stretch: [number, number, number]; cuts: number; rough: number; moss: number; slab: number }[] = [
    { id: 'boulder_round_a', cat: 'boulder', seed: 1, stretch: [1.15, 0.85, 1], cuts: 2, rough: 1, moss: 0.9, slab: 0 },
    { id: 'boulder_round_b', cat: 'boulder', seed: 2, stretch: [1, 0.78, 1.2], cuts: 3, rough: 1, moss: 0.8, slab: 0 },
    { id: 'boulder_angular_a', cat: 'boulder', seed: 3, stretch: [1.2, 0.9, 0.95], cuts: 5, rough: 1.2, moss: 0.6, slab: 1 },
    { id: 'boulder_angular_b', cat: 'boulder', seed: 4, stretch: [0.95, 1.0, 1.25], cuts: 6, rough: 1.1, moss: 0.5, slab: 1 },
    { id: 'boulder_flat', cat: 'boulder', seed: 5, stretch: [1.4, 0.55, 1.1], cuts: 4, rough: 1, moss: 1, slab: 0 },
    { id: 'outcrop_slab_a', cat: 'outcrop', seed: 6, stretch: [0.85, 1.7, 1], cuts: 7, rough: 1.5, moss: 0.35, slab: 2 },
    { id: 'outcrop_slab_b', cat: 'outcrop', seed: 7, stretch: [1.1, 1.45, 0.8], cuts: 8, rough: 1.5, moss: 0.3, slab: 2 },
    { id: 'outcrop_tower', cat: 'outcrop', seed: 8, stretch: [0.7, 2.1, 0.75], cuts: 8, rough: 1.4, moss: 0.25, slab: 3 },
    { id: 'outcrop_block', cat: 'outcrop', seed: 9, stretch: [1.2, 1.1, 1.15], cuts: 9, rough: 1.6, moss: 0.4, slab: 2 },
    { id: 'stone_a', cat: 'stone', seed: 10, stretch: [1.1, 0.7, 1], cuts: 3, rough: 0.8, moss: 0.5, slab: 0 },
    { id: 'stone_b', cat: 'stone', seed: 11, stretch: [1, 0.6, 1.3], cuts: 4, rough: 0.8, moss: 0.4, slab: 0 },
    { id: 'shard_a', cat: 'shard', seed: 12, stretch: [1.3, 0.5, 0.8], cuts: 6, rough: 0.9, moss: 0.1, slab: 1 },
    { id: 'shard_b', cat: 'shard', seed: 13, stretch: [1.0, 0.45, 1.2], cuts: 7, rough: 0.9, moss: 0.1, slab: 1 },
  ];
  const variants: PlantVariant[] = [];
  const groups: Record<string, number[]> = {};
  defs.forEach((d, i) => {
    const o = { stretch: d.stretch, cuts: d.cuts, rough: d.rough, moss: d.moss, slab: d.slab };
    const big = d.cat === 'outcrop' || d.cat === 'boulder';
    variants.push({
      id: d.id,
      group: 'Rocks',
      geoms: [rockGeometry(d.seed, big ? 6 : 4, o), rockGeometry(d.seed, big ? 3 : 2, o), big ? rockGeometry(d.seed, 1, o) : null],
      mats: [mat],
      ranges: d.cat === 'outcrop' ? [140, 420, 1800] : d.cat === 'boulder' ? [90, 260, 900] : [45, 110, 0],
      cast: [true, true, false],
    });
    (groups[d.cat] ??= []).push(i);
  });
  void GeoBuilder;
  return { variants, groups };
}
