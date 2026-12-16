import { BAMBOO } from './layout';
import { fbm, noise2, smoothstep, clamp } from './noise';
import { riverDistAt, riverHalfWidthAt, roadDistAt } from './terrainField';

/** 0..1 — how much a point belongs to the river valley floor (near the river, low ground) */
export function valleyMask(_x: number, _z: number, h: number): number {
  // the whole map below the high rock / snow line is wooded, not only the river banks
  return 1 - smoothstep(112, 140, h);
}

/** distance (m) from the bamboo forest centre */
export const bambooDist = (x: number, z: number) => Math.hypot(x - BAMBOO.x, z - BAMBOO.z);

/** 0..1 bamboo grove density (only inside the south-west bamboo region) */
export function bambooMask(x: number, z: number): number {
  const d = bambooDist(x, z);
  const region = 1 - smoothstep(BAMBOO.inner * 1.05, BAMBOO.outer * 1.12, d);
  if (region <= 0) return 0;
  const n = fbm(x * 0.03 + 7, z * 0.03 - 2, 3) * 0.5 + 0.5;
  return region * smoothstep(0.28, 0.5, n * 0.75 + region * 0.4);
}

export const snowLevel = (x: number, z: number) => 160 + noise2(x * 0.02, z * 0.02) * 15;

/** 0..1 pine forest density (before road / river exclusion) */
export function forestDensity(x: number, z: number, h: number, slope: number): number {
  const sl = 1 - smoothstep(0.55, 0.95, slope);
  const elev = 1 - smoothstep(68 + noise2(x * 0.03, z * 0.03) * 10, 108, h);
  const clearing = smoothstep(0.34, 0.58, fbm(x * 0.017 + 50, z * 0.017 - 20, 3) * 0.5 + 0.5 + 0.0);
  const patch = 0.55 + 0.45 * (fbm(x * 0.045, z * 0.045, 3) * 0.5 + 0.5);
  const bam = bambooMask(x, z);
  const base = sl * elev * (1 - clearing * 0.92) * patch * (1 - bam * 0.8);
  // river valleys: fully wooded with dense pine / fir stands
  const valley = valleyMask(x, z, h) * (1 - smoothstep(0.55, 0.95, slope)) * (1 - bam * 0.8);
  return Math.max(base, valley * (0.9 + 0.1 * patch));
}

/** flowering alpine meadows and valley grass */
export function meadowMask(x: number, z: number, h: number, slope: number): number {
  const n = fbm(x * 0.028 - 11, z * 0.028 + 31, 4) * 0.5 + 0.5;
  const low = 1 - smoothstep(0.5, 0.8, slope);
  return clamp(smoothstep(0.38, 0.62, n), 0, 1) * low * (1 - smoothstep(95, 135, h));
}

export interface Splat {
  road: number;
  river: number;
  meadow: number;
  forest: number;
}

export function splatAt(x: number, z: number, h: number, slope: number, inMap: boolean): Splat {
  let road = 0,
    river = 0;
  if (inMap) {
    const rd = roadDistAt(x, z);
    road = 1 - smoothstep(0.4, 5.5, rd);
    const d = riverDistAt(x, z);
    const hw = riverHalfWidthAt(x, z);
    river = 1 - smoothstep(hw * 1.1, hw * 1.7 + 2.5, d);
  }
  const meadow = meadowMask(x, z, h, slope);
  const fd = forestDensity(x, z, h, slope);
  const forest = clamp(smoothstep(0.1, 0.55, fd) * 1.0 + bambooMask(x, z) * 0.55, 0, 1);
  return { road, river, meadow, forest };
}

/** CPU approximation of the terrain shader for baked vertex colours (GLB export / minimap) */
export function bakedColor(x: number, z: number, h: number, slope: number, s: Splat): [number, number, number] {
  const sl = slope / Math.sqrt(1 + slope * slope);
  const alp = smoothstep(55, 115, h);
  let r = 0.17 + 0.1 * s.meadow + alp * 0.07;
  let g = 0.34 + 0.12 * s.meadow - alp * 0.02;
  let b = 0.1 + alp * 0.0;
  r += (0.22 - r) * s.forest * 0.0;
  const fr = 0.17,
    fg = 0.2,
    fb = 0.1;
  r = r + (fr - r) * s.forest;
  g = g + (fg - g) * s.forest;
  b = b + (fb - b) * s.forest;
  r = r + (0.36 - r) * s.road * 0.9;
  g = g + (0.28 - g) * s.road * 0.9;
  b = b + (0.19 - b) * s.road * 0.9;
  r = r + (0.34 - r) * s.river * 0.8;
  g = g + (0.32 - g) * s.river * 0.8;
  b = b + (0.29 - b) * s.river * 0.8;
  const rockW = smoothstep(0.3, 0.52, sl + noise2(x * 0.02, z * 0.02) * 0.05);
  r = r + (0.4 - r) * rockW;
  g = g + (0.37 - g) * rockW;
  b = b + (0.34 - b) * rockW;
  const snowW = smoothstep(snowLevel(x, z) - 8, snowLevel(x, z) + 14, h) * (1 - smoothstep(0.45, 0.8, sl));
  r = r + (0.92 - r) * snowW;
  g = g + (0.94 - g) * snowW;
  b = b + (0.98 - b) * snowW;
  return [r, g, b];
}