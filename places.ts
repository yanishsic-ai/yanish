import { BAMBOO, PEAKS, WATERFALLS } from './layout';
import { rivers, roads } from './terrainField';

export type PlaceKind = 'peak' | 'falls' | 'forest' | 'river' | 'road' | 'village' | 'coast';
export interface Place {
  n: number; // number shown on the map
  name: string;
  kind: PlaceKind;
  x: number;
  z: number;
  radius: number; // "you are here" distance
}

let cache: Place[] | null = null;
let extra: Omit<Place, 'n'>[] = [];

/** names for the River Village region, the beach and the sea (set once the village exists) */
export function setExtraPlaces(list: Omit<Place, 'n'>[]) {
  extra = list;
  cache = null;
}

/** every named place on the map, numbered 1..N (call after the world is built) */
export function getPlaces(): Place[] {
  if (cache && cache.length) return cache;
  const list: Omit<Place, 'n'>[] = [];
  for (const p of PEAKS) {
    const x = p.x2 !== undefined ? (p.x + p.x2) / 2 : p.x;
    const z = p.z2 !== undefined ? (p.z + (p.z2 as number)) / 2 : p.z;
    list.push({ name: p.name, kind: 'peak', x, z, radius: p.type === 'ridge' ? 60 : p.r * 0.8 });
  }
  for (const w of WATERFALLS) list.push({ name: w.name, kind: 'falls', x: w.x, z: w.z, radius: 45 });
  list.push({ name: 'Bamboo Forest', kind: 'forest', x: BAMBOO.x, z: BAMBOO.z, radius: BAMBOO.inner });
  for (const r of rivers) {
    const q = r.s[Math.floor(r.s.length / 2)];
    if (q) list.push({ name: r.def.name, kind: 'river', x: q.x, z: q.z, radius: 30 });
  }
  for (const r of roads) {
    const q = r.s[Math.floor(r.s.length / 2)];
    if (q) list.push({ name: r.def.name, kind: 'road', x: q.x, z: q.z, radius: 28 });
  }
  cache = [...list, ...extra].map((p, i) => ({ ...p, n: i + 1 }));
  return cache;
}

/** the place the camera is currently inside (closest, relative to its radius) */
export function placeAt(x: number, z: number): Place | null {
  let best: Place | null = null;
  let bd = 1;
  for (const p of getPlaces()) {
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}