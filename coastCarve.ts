import { BRIDGE, ISLAND, setCarveField } from './coast';
import { forestDensity } from './ecology';
import { groundY, slopeAt } from './terrainField';
import { HALF, VILLAGE } from './layout';

/**
 * Makes the shore follow the forest: every bit of land that carries no trees is turned into sea, the water comes right up to the
 * edge of the wooded land and a natural sand beach lies between the last trees and the water.
 *
 * It is a distance field (metres from the land that keeps trees), sampled by coast.ts. The "land that keeps trees" is
 * - the mountain region and the strip around it where the pine forest grows (the same density test the forest uses),
 * - the River Village's wooded area, - the Abandoned Village island's forest disc, - the landing of the island bridge.
 * Heights inside that land are never touched, so no tree moves. Must run after VILLAGE.ox is known and before any terrain is built.
 */
export function buildCoastCarve() {
  setCarveField(null); // measure with the plain coast
  const cell = 6;
  const x0 = -1250,
    z0 = -520,
    x1 = 850,
    z1 = 1620;
  const W = Math.ceil((x1 - x0) / cell),
    H = Math.ceil((z1 - z0) / cell);
  const d = new Float32Array(W * H);
  const INF = 1e6;
  const vx0 = VILLAGE.ox - (VILLAGE.half - 10),
    vx1 = VILLAGE.ox + (VILLAGE.half - 10),
    vz1 = VILLAGE.oz + (VILLAGE.half - 10);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = x0 + (i + 0.5) * cell,
        z = z0 + (j + 0.5) * cell;
      let keep = false;
      if (Math.abs(x) <= HALF && Math.abs(z) <= HALF) keep = true;
      else if (x >= vx0 && x <= vx1 && z >= HALF - 30 && z <= vz1) keep = true;
      else if (Math.hypot(x - ISLAND.x, z - ISLAND.z) <= ISLAND.r + 22) keep = true;
      else if (Math.hypot(x - (BRIDGE.xM + 12), z - BRIDGE.z) <= 60) keep = true; // where the bridge meets the mainland
      else if (Math.abs(x) <= 345 && Math.abs(z) <= 345) {
        // the pine forest that grows past the map edge (same rule as vegetation.ts: height, slope, density)
        const h = groundY(x, z);
        if (h >= 1.5 && h <= 140 && slopeAt(x, z) <= 1.0 && forestDensity(x, z, h, slopeAt(x, z)) >= 0.08) keep = true;
      }
      d[j * W + i] = keep ? 0 : INF;
    }
  // chamfer distance transform (two passes)
  const D1 = cell,
    D2 = cell * 1.4142;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + D1);
      if (j > 0) {
        v = Math.min(v, d[k - W] + D1);
        if (i > 0) v = Math.min(v, d[k - W - 1] + D2);
        if (i < W - 1) v = Math.min(v, d[k - W + 1] + D2);
      }
      d[k] = v;
    }
  for (let j = H - 1; j >= 0; j--)
    for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i;
      let v = d[k];
      if (i < W - 1) v = Math.min(v, d[k + 1] + D1);
      if (j < H - 1) {
        v = Math.min(v, d[k + W] + D1);
        if (i < W - 1) v = Math.min(v, d[k + W + 1] + D2);
        if (i > 0) v = Math.min(v, d[k + W - 1] + D2);
      }
      d[k] = Math.min(v, 2000);
    }
  setCarveField({ x0, z0, cell, W, H, d });
}
