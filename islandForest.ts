import { ISLAND } from './coast';
import { footprints, reserved, roadDist } from './avLayout';
import { pavedAt } from './avTerrain';
import { groundY } from './terrainField';
import { InstancedLODSystem, type Placement } from './instancing';
import { fbm, mulberry32, smoothstep } from './noise';
import type { PlantVariant } from './plants';

/**
 * The Abandoned Village island's forest: the open world's own pines and firs (same models), but much taller, packed
 * close together and tinted dark, so the whole island sits in a deep gloomy forest around the village.
 * `variants` is the open world's full variant list (the pines are indices 0..5).
 */
export function buildIslandForest(variants: PlantVariant[]): InstancedLODSystem {
  const rnd = mulberry32(777);
  const P: Placement[] = [];
  const cell = 2.7;
  const R = ISLAND.r + 22;
  const inFoot = (x: number, z: number, m: number) => {
    for (const f of footprints) if (x > f.x0 - m && x < f.x1 + m && z > f.z0 - m && z < f.z1 + m) return true;
    for (const f of reserved) if (x > f.x0 - m * 0.5 && x < f.x1 + m * 0.5 && z > f.z0 - m * 0.5 && z < f.z1 + m * 0.5) return true;
    return false;
  };
  for (let gz = -R; gz < R; gz += cell)
    for (let gx = -R; gx < R; gx += cell) {
      const lx = gx + rnd() * cell,
        lz = gz + rnd() * cell;
      const r = Math.hypot(lx, lz);
      if (r > R) continue;
      if (lx > 105 && Math.abs(lz) < 24) continue; // bridge approach
      const wx = ISLAND.x + lx,
        wz = ISLAND.z + lz;
      const h = groundY(wx, wz);
      if (h < 3.6) continue; // sand and water stay clear
      // thick everywhere, a little thinner in the village middle so streets and yards stay visible
      const patch = fbm(lx * 0.035 + 5, lz * 0.035 - 3, 3) * 0.5 + 0.5;
      const core = 1 - smoothstep(60, 118, r);
      // thinned out: scattered trees with open gaps (was a solid wall of forest)
      const dens = (0.42 - 0.3 * core) * (0.35 + 0.65 * smoothstep(0.3, 0.62, patch));
      if (rnd() > dens) continue;
      if (inFoot(lx, lz, 4.5) || roadDist(lx, lz, 2) < 5.5 || pavedAt(lx, lz) > 0.1) continue;
      const q = rnd();
      const v = q < 0.3 ? 0 : q < 0.58 ? 1 : q < 0.72 ? 2 : q < 0.88 ? 4 : 3; // mostly the tall pines and narrow firs
      const sc = 1.95 * (0.8 + rnd() * 0.55);
      const dark = 0.5 + rnd() * 0.16;
      P.push({ v, x: wx, y: h - 0.2, z: wz, yaw: rnd() * Math.PI * 2, scale: sc, sy: 1.18, r: dark * 0.92, g: dark, b: dark * 1.02 });
    }
  const sys = new InstancedLODSystem('Island_Forest', variants, P);
  return sys;
}
