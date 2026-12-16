import { World } from './world';

/**
 * The Western Ghats mountain pass, transplanted onto the Whale mountain in the east of the main map (it replaces the old
 * "Whale Hairpins"). The pass is the part of the Ghats road between its two cut points (local x >= -215), scaled by K,
 * turned a quarter so its hairpin legs run north-south, and joined to the East Valley Road at the south-west corner.
 *
 *   main x = TX - K * localZ        main z = TZ + K * localX        main y = DY + K * localY
 */
export const K = 0.4;
export const TX = 204.9;
export const TZ = 147.3;
export const DY = 9.54;
/** clip rectangle in Ghats-local coordinates */
export const RECT = { x0: -215, x1: 140, z0: -128, z1: 138 };
const BLEND = 22; // metres (main units) over which the pass terrain eases into the old mountain

let world: World | null = null;
export function ghatsWorld(): World {
  if (!world) world = new World();
  return world;
}

export const toLocal = (x: number, z: number): [number, number] => [(z - TZ) / K, -(x - TX) / K];
export const toMain = (lx: number, lz: number): [number, number] => [TX - K * lz, TZ + K * lx];

/** distance (main metres) outside the clip rectangle, 0 inside */
function outside(x: number, z: number): number {
  const [lx, lz] = toLocal(x, z);
  const dx = Math.max(RECT.x0 - lx, 0, lx - RECT.x1);
  const dz = Math.max(RECT.z0 - lz, 0, lz - RECT.z1);
  return Math.hypot(dx, dz) * K;
}

/** is (x,z) inside the transplanted pass (plus `pad` metres)? */
export function inGhatsPatch(x: number, z: number, pad = 0): boolean {
  if (x < 100 || z < 30 || z > 240) return false; // quick reject
  return outside(x, z) <= pad;
}

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** terrain height of the main map with the Ghats pass blended in */
export function patchHeight(x: number, z: number, h: number): number {
  if (x < 100 || z < 30 || z > 240) return h;
  const d = outside(x, z);
  if (d >= BLEND) return h;
  const [lx, lz] = toLocal(x, z);
  const gh = DY + K * ghatsWorld().groundHeight(lx, lz) - 0.25; // a hair below the road so the surface never pokes through
  const m = 1 - sm(0, BLEND, d);
  return h + (gh - h) * m;
}
