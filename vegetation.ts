import * as THREE from 'three';
import { inGhatsPatch } from '../ghats/patch';
import { FALLS_SITE, HALF } from './layout';
import { bambooMask, forestDensity, meadowMask, valleyMask } from './ecology';
import { InstancedLODSystem, type Placement } from './instancing';
import { fbm, mulberry32, noise2, smoothstep } from './noise';
import {
  bambooVariants,
  broadVariants,
  logVariants,
  makePlantMaterials,
  pineVariants,
  undergrowthVariants,
  type PlantVariant,
} from './plants';
import { buildRockLibrary } from './rocks';
import { fallsToWorld, groundY, inFallsSite, normalAt, riverDistAt, riverHalfWidthAt, rivers, roadClearAt, roads, slopeAt, waterfalls } from './terrainField';
import type { TextureSet } from './textures';

export interface VegetationSystem {
  plants: InstancedLODSystem;
  rocks: InstancedLODSystem;
  counts: Record<string, number>;
  variants: PlantVariant[];
  rockVariants: PlantVariant[];
}

export function buildVegetation(tex: TextureSet): VegetationSystem {
  const mats = makePlantMaterials(tex);
  const pines = pineVariants(mats);
  const broad = broadVariants(mats);
  const bamboo = bambooVariants(mats);
  const under = undergrowthVariants(mats);
  const logs = logVariants(mats);
  const variants: PlantVariant[] = [...pines, ...broad, ...bamboo, ...under.bushes, ...under.ferns, ...under.grass, ...under.flowers, ...logs];
  const base = {
    pine: 0,
    broad: pines.length,
    bamboo: pines.length + broad.length,
    bush: pines.length + broad.length + bamboo.length,
    fern: pines.length + broad.length + bamboo.length + under.bushes.length,
    grass: pines.length + broad.length + bamboo.length + under.bushes.length + under.ferns.length,
    flower: pines.length + broad.length + bamboo.length + under.bushes.length + under.ferns.length + under.grass.length,
    log: pines.length + broad.length + bamboo.length + under.bushes.length + under.ferns.length + under.grass.length + under.flowers.length,
  };
  const rockLib = buildRockLibrary(tex);

  let rnd = mulberry32(2024);
  let P: Placement[] = [];
  const counts: Record<string, number> = {};
  const nrm = new THREE.Vector3();

  const place = (kind: string, v: number, x: number, z: number, scale: number, o: { tilt?: number; yOff?: number; col?: number; sy?: number; y?: number } = {}) => {
    if (inGhatsPatch(x, z, 3)) return; // the transplanted Ghats pass brings its own forest
    const y = (o.y ?? groundY(x, z)) + (o.yOff ?? 0);
    let tx = 0,
      tz = 0;
    if (o.tilt) {
      normalAt(x, z, nrm);
      tx = Math.atan2(nrm.z, nrm.y) * o.tilt;
      tz = -Math.atan2(nrm.x, nrm.y) * o.tilt;
    }
    const c = o.col ?? 0.14;
    const k = 1 + (rnd() - 0.5) * 2 * c;
    P.push({ v, x, y, z, yaw: rnd() * Math.PI * 2, scale, tx, tz, sy: o.sy, r: k * (0.95 + rnd() * 0.1), g: k * (0.97 + rnd() * 0.08), b: k * (0.9 + rnd() * 0.18) });
    counts[kind] = (counts[kind] ?? 0) + 1;
  };

  const clear = (x: number, z: number, roadPad: number, riverPad: number) => {
    if (inFallsSite(x, z)) return false; // plunge pool, terrace and cliff foot of Aiguille Falls stay open
    if (roadClearAt(x, z) < roadPad) return false; // exact road test, also on the roads that run out past the map edge
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) return true;
    const rd = riverDistAt(x, z);
    if (rd < 50 && rd < riverHalfWidthAt(x, z) * 1.35 + riverPad) return false;
    return true;
  };

  // ---------------- pines & firs (extends past the map edge to hide the boundary)
  // natural forest glades: every so often a patch of open meadow with no trees (grass and flowers still grow there)
  const glade = (x: number, z: number) => noise2(x / 85 + 40, z / 85 - 17) * 0.65 + noise2(x / 37 - 9, z / 37 + 23) * 0.35 > 0.52;
  // ---------------- shore mix: along the beach side the cover breaks up into tree clumps, open gaps between them,
  // and bare (grass-less) ground patches, instead of one even wall of trees
  const shoreZone = (h: number) => 1 - smoothstep(7, 20, h); // 1 right by the sand, 0 inland
  const shoreN = (x: number, z: number) => noise2(x / 34 + 11, z / 34 - 6) * 0.62 + noise2(x / 13 - 4, z / 13 + 9) * 0.38;
  /** 0..1 how much a tree may stand here: clumps with clear gaps between them, thinner the closer to the sand */
  const shoreTrees = (x: number, z: number, h: number) => {
    const k = shoreZone(h);
    if (k < 0.02) return 1;
    const n = shoreN(x, z);
    const thr = 0.02 + 0.3 * k; // nearer the sea: fewer, smaller clumps
    return 1 - k + k * smoothstep(thr, thr + 0.18, n);
  };
  /** true where the ground stays bare: no grass, ferns, bushes or flowers */
  const shoreBare = (x: number, z: number, h: number) => {
    const k = shoreZone(h);
    if (k < 0.05) return false;
    const n = noise2(x / 22 - 30, z / 22 + 14) * 0.6 + noise2(x / 9 + 5, z / 9 - 2) * 0.4;
    return n > 0.5 - 0.42 * k; // up to roughly half the strip by the sand, none inland
  };

  const genPines = (X0: number, Z0: number, X1: number, Z1: number) => {
    const EXT = 335; // the land runs on past the map edge down to the new coast
    const cell = 3.0;
    for (let gz = Math.max(Z0, -EXT); gz < Math.min(Z1, EXT); gz += cell)
      for (let gx = Math.max(X0, -EXT); gx < Math.min(X1, EXT); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 140 || h < 1.5) continue;
        if (glade(x, z)) continue;
        if (rnd() > shoreTrees(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 1.0) continue;
        const dens = forestDensity(x, z, h, sl);
        if (dens < 0.08 || rnd() > Math.pow(dens, 0.95) * 0.98) continue;
        if (!clear(x, z, 5.5, 3.5)) continue;
        const bm = bambooMask(x, z);
        if (bm > 0.5 && rnd() < bm) continue;
        const hi = smoothstep(35, 100, h);
        const r = rnd();
        let v: number;
        if (hi > 0.55) v = r < 0.38 ? 4 : r < 0.75 ? 5 : r < 0.9 ? 3 : 0;
        else if (hi > 0.2) v = r < 0.2 ? 0 : r < 0.32 ? 1 : r < 0.46 ? 2 : r < 0.7 ? 3 : r < 0.88 ? 4 : 5;
        else v = r < 0.24 ? 0 : r < 0.42 ? 1 : r < 0.62 ? 2 : r < 0.78 ? 3 : r < 0.9 ? 4 : 5;
        if (valleyMask(x, z, h) > 0.5) { const r2 = rnd(); v = r2 < 0.3 ? 0 : r2 < 0.5 ? 1 : r2 < 0.7 ? 2 : r2 < 0.85 ? 3 : r2 < 0.93 ? 4 : 5; }
        // coastal woodland: low land near the shore carries the same tall pines as the hills (never short scrub)
        const coastal = 1 - smoothstep(4, 14, h);
        if (coastal > 0.2 && v > 2 && v !== 4) v = rnd() < 0.5 ? 0 : 1;
        const sc = 1.45 * (0.72 + rnd() * 0.62) * (1 - 0.35 * smoothstep(70, 108, h)) * (0.85 + 0.25 * dens) * (1 + 0.3 * coastal);
        place('Pines & firs', base.pine + v, x, z, sc, { tilt: 0.35, yOff: -0.2 });
      }
  };

  // ---------------- tropical / broadleaf in lower valleys
  const genBroad = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 5;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 34 || h < 3.4) continue;
        if (glade(x, z)) continue;
        if (rnd() > shoreTrees(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.6) continue;
        const patch = fbm(x * 0.03 + 3, z * 0.03 - 8, 3) * 0.5 + 0.5;
        const south = 0.12 + 0.88 * smoothstep(-120, 70, z);
        const dens = (1 - smoothstep(20, 36, h)) * south * smoothstep(0.35, 0.65, patch) * (1 - bambooMask(x, z) * 0.55) * (1 - 0.97 * valleyMask(x, z, h));
        if (rnd() > dens * 0.75) continue;
        if (!clear(x, z, 6.5, 3)) continue;
        const r = rnd();
        const v = r < 0.38 ? 0 : r < 0.68 ? 1 : 2;
        const sc = 0.75 + rnd() * 0.6;
        place('Broadleaf / tropical trees', base.broad + v, x, z, sc, { tilt: 0.2, yOff: -0.15 });
      }
  };

  // ---------------- bamboo groves (existing forest region + spill-over)
  const genBamboo = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 3.7;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        let bm = bambooMask(x, z);
        // scattered riverside bamboo further up the valley
        const rd = riverDistAt(x, z);
        if (rd < 50 && rd > 8 && rd < 28 && z > -40) bm = Math.max(bm, 0.28 * (1 - rd / 28));
        if (bm < 0.08 || rnd() > Math.pow(bm, 0.7) * 0.92) continue;
        const h = groundY(x, z);
        if (h > 50 || slopeAt(x, z) > 0.75) continue;
        if (!clear(x, z, 3.2, 2.2)) continue;
        const v = rnd() < 0.4 ? 0 : rnd() < 0.7 ? 1 : 2;
        place('Bamboo clumps', base.bamboo + v, x, z, 0.85 + rnd() * 0.45, { tilt: 0.15, yOff: -0.1, col: 0.12 });
      }
  };

  // ---------------- bushes
  const genBushes = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 3.0;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 130) continue;
        if (shoreBare(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.8) continue;
        const fd = forestDensity(x, z, h, sl);
        const md = meadowMask(x, z, h, sl);
        const p = (0.3 + 0.45 * fd + 0.2 * md) * (1 - smoothstep(90, 130, h));
        if (rnd() > p) continue;
        if (!clear(x, z, 1.6, 1.2)) continue;
        place('Bushes', base.bush + ((rnd() * 3) | 0), x, z, 0.7 + rnd() * 0.8, { tilt: 0.3, yOff: -0.1, col: 0.18 });
      }
  };

  // ---------------- ferns
  const genFerns = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 2.6;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 100) continue;
        if (shoreBare(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.85) continue;
        const fd = forestDensity(x, z, h, sl);
        const rd = riverDistAt(x, z);
        const moist = rd < 50 ? 1 - smoothstep(6, 32, rd) : 0;
        const p = Math.min(0.95, 0.3 + fd * 0.6 + moist * 0.6 + bambooMask(x, z) * 0.35);
        if (rnd() > p * 0.85) continue;
        if (!clear(x, z, 1.4, 0.9)) continue;
        place('Ferns', base.fern + (rnd() < 0.5 ? 0 : 1), x, z, 0.7 + rnd() * 0.8, { tilt: 0.4, yOff: -0.05, col: 0.18 });
      }
  };

  // ---------------- grass tufts
  const genGrass = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 1.9;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 132) continue;
        if (shoreBare(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.95) continue;
        const fd = forestDensity(x, z, h, sl);
        const md = meadowMask(x, z, h, sl);
        const rd = riverDistAt(x, z);
        const wet = rd < 50 ? 1 - smoothstep(5, 24, rd) : 0;
        const p = (0.5 + md * 0.5 + wet * 0.3 - fd * 0.1) * (1 - smoothstep(95, 132, h)) * (1 - smoothstep(0.7, 0.95, sl));
        if (rnd() > p) continue;
        if (!clear(x, z, 0.6, 0.4)) continue;
        const tall = rnd() < 0.18 + wet * 0.4 + md * 0.12 ? 1 : 0;
        place('Grass tufts', base.grass + tall, x, z, 0.75 + rnd() * 0.7, { tilt: 0.2, yOff: -0.02, col: 0.2 });
      }
  };

  // ---------------- riparian belt: trees, shrubs, ferns & reeds-like tall grass along every river / stream bank
  {
    for (const r of rivers) {
      const isMain = r.def.id === 'river';
      for (let i = 0; i < r.s.length; i++) {
        const q = r.s[i];
        const a = r.s[Math.max(0, i - 1)],
          b = r.s[Math.min(r.s.length - 1, i + 1)];
        let tx = b.x - a.x,
          tz = b.z - a.z;
        const l = Math.hypot(tx, tz) || 1;
        tx /= l;
        tz /= l;
        const edge = q.hw * 1.3 + 0.7; // first dry-land offset from the centre line
        const at = (side: number, off: number, jitter = 0) => {
          const lat = side * (edge + off);
          return [q.x - tz * lat + (rnd() - 0.5) * jitter, q.z + tx * lat + (rnd() - 0.5) * jitter] as const;
        };
        // valid dry bank ground? (above the water surface, inside the map, off roads, not a cliff)
        const dry = (x: number, z: number, minAbove: number, maxSlope: number, roadPad: number) => {
          if (Math.abs(x) > HALF - 2 || Math.abs(z) > HALF - 2) return false;
          if (groundY(x, z) < q.L + minAbove) return false;
          if (roadClearAt(x, z) < roadPad) return false;
          return slopeAt(x, z) <= maxSlope;
        };
        for (const side of [-1, 1]) {
          // trees: a loose gallery forest, thinning away from the water, leaning slightly over it
          if (rnd() < (isMain ? 0.34 : 0.2)) {
            const off = Math.pow(rnd(), 1.4) * 16 + 0.8;
            const [x, z] = at(side, off, 2);
            if (dry(x, z, 0.5, 1.0, 5.5)) {
              const h = groundY(x, z);
              const rr = rnd();
              let v: number;
              const kind = 'Riverside trees';
              if (h < 40 && rr < 0.08) v = base.broad + (rnd() < 0.4 ? 0 : rnd() < 0.7 ? 1 : 2);
              else if (h < 75) v = base.pine + [0, 1, 2, 3, 4, 5][(rnd() * 6) | 0];
              else v = base.pine + 3 + ((rnd() * 3) | 0);
              const sc = (0.8 + rnd() * 0.6) * (1 - 0.3 * smoothstep(60, 108, h));
              place(kind, v, x, z, sc, { tilt: 0.25, yOff: -0.2 });
            }
          }
          // shrubs & willow-like bushes right at the water's edge
          if (rnd() < 0.55) {
            const off = rnd() * 7;
            const [x, z] = at(side, off, 1.5);
            if (dry(x, z, 0.12, 0.95, 1.8)) place('Riverside bushes', base.bush + ((rnd() * 3) | 0), x, z, 0.75 + rnd() * 0.9, { tilt: 0.3, yOff: -0.1, col: 0.18 });
          }
          // ferns
          if (rnd() < 0.6) {
            const off = rnd() * 9;
            const [x, z] = at(side, off, 2);
            if (dry(x, z, 0.1, 1.0, 1.4)) place('Riverside ferns', base.fern + (rnd() < 0.5 ? 0 : 1), x, z, 0.8 + rnd() * 0.9, { tilt: 0.4, yOff: -0.05, col: 0.18 });
          }
          // tall reedy grass hugging the waterline, plus tufts further out
          for (let k = 0; k < 2; k++) {
            if (rnd() > 0.8) continue;
            const off = k === 0 ? -0.5 + rnd() * 2.2 : rnd() * 8;
            const [x, z] = at(side, off, 1.2);
            if (dry(x, z, 0.04, 1.0, 0.8)) place('Riverside reeds & grass', base.grass + (k === 0 || rnd() < 0.5 ? 1 : 0), x, z, 0.85 + rnd() * 0.8, { tilt: 0.2, yOff: -0.03, col: 0.2 });
          }
          // wildflowers dotted among the grass
          if (rnd() < 0.12) {
            const [x, z] = at(side, rnd() * 10, 2);
            if (dry(x, z, 0.2, 0.7, 1.2)) place('Riverside flowers', base.flower + ((rnd() * 4) | 0), x, z, 0.8 + rnd() * 0.7, { tilt: 0.2, yOff: -0.02, col: 0.12 });
          }
        }
      }
    }
  }

  // ---------------- wildflowers (patchy colour fields like the reference)
  const genFlowers = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 2.0;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 125) continue;
        if (shoreBare(x, z, h)) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.7) continue;
        const md = meadowMask(x, z, h, sl);
        if (md < 0.3 || rnd() > Math.pow(md, 1.4) * 0.8) continue;
        if (!clear(x, z, 1.1, 1.0)) continue;
        const patch = noise2(x * 0.06 + 20, z * 0.06 - 4) * 0.5 + 0.5;
        let c = Math.min(3, Math.floor(patch * 4));
        if (rnd() < 0.28) c = (rnd() * 4) | 0;
        place('Wildflower patches', base.flower + c, x, z, 0.8 + rnd() * 0.7, { tilt: 0.2, yOff: -0.02, col: 0.12 });
      }
  };

  // ---------------- fallen trunks & stumps
  const genLogs = (X0: number, Z0: number, X1: number, Z1: number) => {
    const cell = 13;
    for (let gz = Math.max(Z0, -HALF); gz < Math.min(Z1, HALF); gz += cell)
      for (let gx = Math.max(X0, -HALF); gx < Math.min(X1, HALF); gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        const sl = slopeAt(x, z);
        const fd = forestDensity(x, z, h, sl);
        if (fd < 0.35 || rnd() > 0.28 || sl > 0.55) continue;
        if (!clear(x, z, 3.5, 3)) continue;
        const k = (rnd() * 4) | 0;
        place('Fallen logs & stumps', base.log + k, x, z, 0.8 + rnd() * 0.5, { tilt: 0.7, yOff: -0.05 });
      }
  };

  // ---------------- on-the-fly generation (GTA-style streaming): the grid layers above are NOT built up front. Each 50 m chunk is
  // generated with its own seeded RNG when the player comes near, and dropped again when far. Same chunk => same trees, every time.
  const runChunk = (layer: number, cx: number, cz: number, size: number, gens: ((x0: number, z0: number, x1: number, z1: number) => void)[]) => {
    const saveR = rnd,
      saveP = P;
    rnd = mulberry32((((cx * 73856093) ^ (cz * 19349663) ^ (layer * 83492791) ^ 2024) >>> 0) || 1);
    P = [];
    const x0 = cx * size,
      z0 = cz * size;
    for (const g of gens) g(x0, z0, x0 + size, z0 + size);
    const out = P;
    rnd = saveR;
    P = saveP;
    return out;
  };
  const plants = new InstancedLODSystem('Vegetation_Instanced', variants, P);
  plants.setStreamer({
    size: 50,
    extent: 340,
    layers: [
      // ground cover is only ever drawn within ~120 m (grass 72, ferns 90, bushes 120, logs 200): never generated further out
      { radius: 215, gen: (cx, cz, size) => runChunk(0, cx, cz, size, [genBushes, genFerns, genGrass, genFlowers, genLogs]) },
      // trees (and their far billboards) fill the whole map, nearest first, a few chunks per frame
      { radius: 480, gen: (cx, cz, size) => runChunk(1, cx, cz, size, [genPines, genBroad, genBamboo]) },
    ],
  });

  // ====================================== ROCKS ===========================================
  const R: Placement[] = [];
  const rcount: Record<string, number> = {};
  const rplace = (kind: string, v: number, x: number, z: number, scale: number, o: { sink?: number; tilt?: number; y?: number; sy?: number } = {}) => {
    if (inGhatsPatch(x, z, 3)) return;
    const y = (o.y ?? groundY(x, z)) - scale * (o.sink ?? 0.22);
    let tx = 0,
      tz = 0;
    if (o.tilt !== undefined) {
      normalAt(x, z, nrm);
      tx = Math.atan2(nrm.z, nrm.y) * o.tilt;
      tz = -Math.atan2(nrm.x, nrm.y) * o.tilt;
    }
    const k = 0.85 + rnd() * 0.25;
    R.push({ v: v, x, y, z, yaw: rnd() * 6.28, scale, tx, tz, sy: o.sy, r: k * (1 + (rnd() - 0.5) * 0.1), g: k * 0.98, b: k * (0.94 + rnd() * 0.1) });
    rcount[kind] = (rcount[kind] ?? 0) + 1;
  };
  const pick = (cat: string) => rockLib.groups[cat][(rnd() * rockLib.groups[cat].length) | 0];

  // large exposed rock faces / outcrops on steep slopes
  {
    const cell = 12;
    for (let gz = -HALF; gz < HALF; gz += cell)
      for (let gx = -HALF; gx < HALF; gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const sl = slopeAt(x, z);
        const h = groundY(x, z);
        if (sl < 0.5 || rnd() > 0.5) continue;
        if (!clear(x, z, 3, 2)) continue;
        const size = (2.6 + rnd() * 6) * (0.7 + 0.5 * smoothstep(0.5, 1.2, sl)) * (h > 90 ? 1.25 : 1);
        rplace('Rock outcrops & cliffs', pick('outcrop'), x, z, size, { sink: 0.42, tilt: 0.6, sy: 0.8 + rnd() * 0.5 });
      }
  }
  // talus & broken rock fragments below cliffs
  {
    const cell = 3.1;
    for (let gz = -HALF; gz < HALF; gz += cell)
      for (let gx = -HALF; gx < HALF; gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const sl = slopeAt(x, z);
        if (sl < 0.3 || sl > 1.2) continue;
        const p = smoothstep(0.3, 0.75, sl) * 0.32;
        if (rnd() > p) continue;
        if (!clear(x, z, 2, 1)) continue;
        const r = rnd();
        if (r < 0.2) rplace('Boulders', pick('boulder'), x, z, 0.5 + rnd() * 1.3, { tilt: 0.7 });
        else if (r < 0.55) rplace('Broken fragments', pick('shard'), x, z, 0.35 + rnd() * 0.8, { tilt: 0.8, sink: 0.15 });
        else rplace('Scattered stones', pick('stone'), x, z, 0.2 + rnd() * 0.5, { tilt: 0.9, sink: 0.1 });
      }
  }
  // meadow & forest stones, moss boulders
  {
    const cell = 7;
    for (let gz = -HALF; gz < HALF; gz += cell)
      for (let gx = -HALF; gx < HALF; gx += cell) {
        const x = gx + rnd() * cell,
          z = gz + rnd() * cell;
        const h = groundY(x, z);
        if (h > 135) continue;
        const sl = slopeAt(x, z);
        const fd = forestDensity(x, z, h, sl);
        if (rnd() > 0.22 + fd * 0.3) continue;
        if (!clear(x, z, 2.2, 1.5)) continue;
        if (rnd() < 0.35) rplace('Moss boulders', pick('boulder'), x, z, 0.6 + rnd() * 1.6, { tilt: 0.6 });
        else rplace('Scattered stones', pick('stone'), x, z, 0.2 + rnd() * 0.5, { tilt: 0.8, sink: 0.1 });
      }
  }
  // river banks: moss-covered stones in and beside the water
  for (const r of rivers) {
    for (let i = 0; i < r.s.length; i += 2) {
      const q = r.s[i];
      const a = r.s[Math.max(0, i - 1)],
        b = r.s[Math.min(r.s.length - 1, i + 1)];
      let tx = b.x - a.x,
        tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      for (let k = 0; k < 2; k++) {
        if (rnd() > 0.55) continue;
        const side = rnd() < 0.5 ? -1 : 1;
        const lat = side * (q.hw * (0.2 + rnd() * 2.2) + 0.5);
        const x = q.x - tz * lat,
          z = q.z + tx * lat;
        if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3) continue;
        const inWater = Math.abs(lat) < q.hw * 1.25;
        const size = inWater ? 0.35 + rnd() * 0.9 : 0.4 + rnd() * 1.6;
        const gy = groundY(x, z);
        if (roadClearAt(x, z) < 1.5) continue;
        rplace('River stones & boulders', rnd() < 0.55 ? pick('boulder') : pick('stone'), x, z, size, { sink: inWater ? 0.4 : 0.25, y: gy });
      }
    }
  }
  // roadside rock formations and cut-slope blocks
  for (const rd of roads) {
    for (let i = 3; i < rd.s.length - 3; i += 4) {
      const q = rd.s[i];
      if (q.bridge) continue;
      for (const sd of [-1, 1]) {
        const rx = -q.tz * sd,
          rz = q.tx * sd;
        const L = rd.halfW + 1.6 + rnd() * 3.2;
        const x = q.x + rx * L,
          z = q.z + rz * L;
        const up = groundY(q.x + rx * (L + 4), q.z + rz * (L + 4)) - q.h;
        const p = up > 2 ? 0.5 : 0.1;
        if (rnd() > p) continue;
        if (rd.def.kind === 'trail' && rnd() < 0.6) continue;
        const gy = groundY(x, z);
        if (up > 6 && rnd() < 0.5)
          rplace('Roadside rock formations', pick('outcrop'), x + rx * 1.5, z + rz * 1.5, 2.8 + rnd() * 3.8, { sink: 0.3, tilt: 0.5, y: gy });
        else rplace('Roadside rocks', pick('boulder'), x, z, 0.6 + rnd() * 1.6, { sink: 0.25, y: gy });
      }
    }
  }
  // waterfall plunge-pool boulders
  // Aiguille Falls: a natural ring of boulders and mossy stones around the new plunge pool
  {
    const { pool: PL, plaza: QZ } = FALLS_SITE;
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2;
      const k = 1.12 + rnd() * 0.55;
      const s = PL.s + Math.cos(a) * PL.rs * k,
        t = PL.t + Math.sin(a) * PL.rt * k;
      if (Math.hypot(s - QZ.s, t - QZ.t) < QZ.r + 1.5) continue; // keep the terrace clear
      if (s > PL.s + PL.rs * 0.4 && Math.abs(t) < 6) continue; // keep the outlet creek open
      const [x, z] = fallsToWorld(s, t);
      rplace('Waterfall boulders', pick('boulder'), x, z, 0.7 + rnd() * rnd() * 2.4, { sink: 0.3, tilt: 0.5 });
    }
    for (let i = 0; i < 12; i++) {
      const s = 4 + rnd() * 12,
        t = (rnd() - 0.5) * 22;
      if (Math.abs(t) < 5.5) continue; // not in front of the water sheet
      const [x, z] = fallsToWorld(s, t);
      rplace('Waterfall boulders', pick('boulder'), x, z, 1.0 + rnd() * 2.2, { sink: 0.35, tilt: 0.5 });
    }
  }
  for (const wf of waterfalls.slice(1)) {
    const cx = wf.x + wf.ux * (wf.fw + 10),
      cz = wf.z + wf.uz * (wf.fw + 10);
    const n = 16 + Math.round(wf.drop / 4);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28,
        rr = wf.flowHW * 0.6 + rnd() * (wf.flowHW * 1.8 + 10);
      const x = cx + Math.cos(a) * rr,
        z = cz + Math.sin(a) * rr;
      if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3) continue;
      rplace('Waterfall boulders', pick('boulder'), x, z, 0.9 + rnd() * 2.8 * (wf.drop / 60 + 0.4), { sink: 0.3, tilt: 0.5 });
    }
  }

  const rocks = new InstancedLODSystem('Rocks_Instanced', rockLib.variants, R);
  Object.assign(counts, rcount);

  return { plants, rocks, counts, variants, rockVariants: rockLib.variants };
}