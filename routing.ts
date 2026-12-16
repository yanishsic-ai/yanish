import { roads } from './terrainField';

/** Vehicle routing over the road network (asphalt preferred, dirt allowed, trails only as a last resort). */

export interface RouteResult {
  /** polyline in world coordinates [x, z] */
  pts: [number, number][];
  /** metres driven on roads */
  roadLen: number;
  /** metres of straight "off-road" connectors at either end */
  offLen: number;
  /** true if the destination could not be reached by road at all */
  unreachable: boolean;
}

interface Graph {
  xs: number[];
  zs: number[];
  adj: { to: number; w: number }[][];
  grid: Map<number, number[]>;
}

const CELL = 24;
const JOIN = 14; // roads closer than this (m) are treated as connected (junctions, T-junctions)
const COST = { asphalt: 1, dirt: 1.5, trail: 6 } as const;

const key = (cx: number, cz: number) => cx * 100003 + cz;

let graph: Graph | null = null;

function build(): Graph {
  const xs: number[] = [];
  const zs: number[] = [];
  const kind: number[] = [];
  const roadOf: number[] = [];
  const adj: { to: number; w: number }[][] = [];
  const grid = new Map<number, number[]>();

  roads.forEach((r, ri) => {
    const mult = COST[r.def.kind] ?? 3;
    let prev = -1;
    r.s.forEach((q, i) => {
      if (i % 3 !== 0 && i !== r.s.length - 1) return;
      const id = xs.length;
      xs.push(q.x);
      zs.push(q.z);
      kind.push(mult);
      roadOf.push(ri);
      adj.push([]);
      const k = key(Math.floor(q.x / CELL), Math.floor(q.z / CELL));
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(id);
      if (prev >= 0) {
        const d = Math.hypot(q.x - xs[prev], q.z - zs[prev]);
        adj[prev].push({ to: id, w: d * mult });
        adj[id].push({ to: prev, w: d * mult });
      }
      prev = id;
    });
  });

  // junctions: join nodes of different roads that are close together
  for (let a = 0; a < xs.length; a++) {
    const cx = Math.floor(xs[a] / CELL);
    const cz = Math.floor(zs[a] / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const list = grid.get(key(cx + dx, cz + dz));
        if (!list) continue;
        for (const b of list) {
          if (b <= a || roadOf[a] === roadOf[b]) continue;
          const d = Math.hypot(xs[a] - xs[b], zs[a] - zs[b]);
          if (d > JOIN) continue;
          const w = d * Math.max(kind[a], kind[b]) + 2;
          adj[a].push({ to: b, w });
          adj[b].push({ to: a, w });
        }
      }
  }
  return { xs, zs, adj, grid };
}

function nearestNode(g: Graph, x: number, z: number): number {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < g.xs.length; i++) {
    const d = (g.xs[i] - x) ** 2 + (g.zs[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

class Heap {
  private a: [number, number][] = [];
  get size() {
    return this.a.length;
  }
  push(item: [number, number]) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Shortest drivable route between two world points. */
export function findRoute(ax: number, az: number, bx: number, bz: number): RouteResult {
  if (!graph) graph = build();
  const g = graph;
  const direct = (): RouteResult => ({
    pts: [
      [ax, az],
      [bx, bz],
    ],
    roadLen: 0,
    offLen: Math.hypot(bx - ax, bz - az),
    unreachable: true,
  });
  if (!g.xs.length) return direct();
  const s = nearestNode(g, ax, az);
  const t = nearestNode(g, bx, bz);

  const dist = new Float64Array(g.xs.length).fill(Infinity);
  const prev = new Int32Array(g.xs.length).fill(-1);
  const heap = new Heap();
  dist[s] = 0;
  heap.push([0, s]);
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > dist[u]) continue;
    if (u === t) break;
    for (const e of g.adj[u]) {
      const nd = d + e.w;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        prev[e.to] = u;
        heap.push([nd, e.to]);
      }
    }
  }
  if (!isFinite(dist[t])) return direct();

  const path: number[] = [];
  for (let v = t; v !== -1; v = prev[v]) path.push(v);
  path.reverse();
  const pts: [number, number][] = [[ax, az]];
  let roadLen = 0;
  for (let i = 0; i < path.length; i++) {
    pts.push([g.xs[path[i]], g.zs[path[i]]]);
    if (i) roadLen += Math.hypot(g.xs[path[i]] - g.xs[path[i - 1]], g.zs[path[i]] - g.zs[path[i - 1]]);
  }
  pts.push([bx, bz]);
  const offLen = Math.hypot(g.xs[s] - ax, g.zs[s] - az) + Math.hypot(g.xs[t] - bx, g.zs[t] - bz);
  return { pts, roadLen, offLen, unreachable: false };
}