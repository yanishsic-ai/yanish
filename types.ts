import * as THREE from 'three';
import type { Terrain, TerrainDecals } from './terrain';
import type { Physics } from './physics';
import type { Assets } from './materials';
import type { SpatialBatches } from './batch';
import { smoothstep } from './util';
import { BEACH_LOCAL_Z } from './layout';

/** Spatial hash of footprints so vegetation / props avoid structures. */
export class Occupancy {
  private m = new Map<number, [number, number, number][]>();
  private cell = 10;
  private key(i: number, j: number) {
    return (i + 200) * 1024 + (j + 200);
  }
  add(x: number, z: number, r: number) {
    const c = this.cell;
    const it: [number, number, number] = [x, z, r];
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const k = this.key(i, j);
        let a = this.m.get(k);
        if (!a) this.m.set(k, (a = []));
        a.push(it);
      }
  }
  free(x: number, z: number, r: number): boolean {
    // nothing is planted or built on the beach (palms and houses stay on the backshore)
    if (z > BEACH_LOCAL_Z + 8) return false;
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const a = this.m.get(this.key(i, j));
        if (!a) continue;
        for (const o of a) if (Math.hypot(o[0] - x, o[1] - z) < o[2] + r) return false;
      }
    return true;
  }
}

/** Terrain painting: dirt-path masks and baked ambient-occlusion blobs under structures/trees. */
export class DecalSet implements TerrainDecals {
  private paths = new Map<number, [number, number, number][]>();
  private aos = new Map<number, [number, number, number, number][]>();
  private cell = 12;
  private key(i: number, j: number) {
    return (i + 200) * 1024 + (j + 200);
  }
  private put<T extends number[]>(m: Map<number, T[]>, it: T, x: number, z: number, r: number) {
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const k = this.key(i, j);
        let a = m.get(k);
        if (!a) m.set(k, (a = []));
        a.push(it);
      }
  }
  addPath(x: number, z: number, r: number) {
    this.put(this.paths, [x, z, r], x, z, r);
  }
  addPathLine(x0: number, z0: number, x1: number, z1: number, r: number) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(L / (r * 0.7)));
    for (let i = 0; i <= n; i++) this.addPath(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, r);
  }
  addAO(x: number, z: number, r: number, s: number) {
    this.put(this.aos, [x, z, r, s], x, z, r);
  }
  pathAt(x: number, z: number) {
    const a = this.paths.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!a) return 0;
    let m = 0;
    for (const p of a) {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < p[2]) m = Math.max(m, 1 - smoothstep(p[2] * 0.45, p[2], d));
    }
    return m;
  }
  aoAt(x: number, z: number) {
    const a = this.aos.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!a) return 0;
    let m = 0;
    for (const p of a) {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < p[2]) m = Math.max(m, p[3] * (1 - smoothstep(0, p[2], d)));
    }
    return m;
  }
}

export interface Searchable {
  id: number;
  pos: THREE.Vector3;
  radius: number;
  kind: string;
  label: string;
  treasure: boolean;
  loot: string;
  searched: boolean;
  houseId: number;
}

export interface BoatSlot {
  x: number;
  z: number;
  angle: number; // heading (radians, boat's forward = +x rotated by this about Y)
  kind: 'sampan' | 'longtail' | 'transport' | 'rowboat' | 'abandoned';
  tied: boolean;
}

export interface Ctx {
  terrain: Terrain;
  physics: Physics;
  assets: Assets;
  M: Record<string, THREE.Material>;
  occ: Occupancy;
  decals: DecalSet;
  searchables: Searchable[];
  lanterns: THREE.Vector3[];
  boatSlots: BoatSlot[];
  structures: SpatialBatches;
  props: SpatialBatches;
  vines: SpatialBatches;
  /** foliage plant hints near abandoned houses */
  overgrowth: { x: number; z: number; r: number; s: number }[];
  houseCentres: { x: number; z: number; r: number; id: number; kind: string; abandoned: boolean }[];
  nextId: () => number;
}