import * as THREE from 'three';
import { HALF, WORLD } from './layout';
import type { PlantVariant } from './plants';

export interface Placement {
  v: number; // variant index
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  tx?: number; // tilt around x
  tz?: number;
  sy?: number; // extra vertical stretch
  r: number;
  g: number;
  b: number;
}

const _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _e = new THREE.Euler(),
  _s = new THREE.Vector3(),
  _pos = new THREE.Vector3();

function buildChunk(arr: Placement[]): Chunk {
  const mats = new Float32Array(arr.length * 16),
    cols = new Float32Array(arr.length * 3);
  const c = new THREE.Vector3();
  let maxS = 0;
  arr.forEach((p, i) => {
    _e.set(p.tx ?? 0, p.yaw, p.tz ?? 0, 'XZY');
    _q.setFromEuler(_e);
    _s.set(p.scale, p.scale * (p.sy ?? 1), p.scale);
    _pos.set(p.x, p.y, p.z);
    _m.compose(_pos, _q, _s);
    _m.toArray(mats, i * 16);
    cols.set([p.r, p.g, p.b], i * 3);
    c.add(_pos);
    maxS = Math.max(maxS, p.scale);
  });
  c.multiplyScalar(1 / arr.length);
  let rad = 0;
  arr.forEach((p) => (rad = Math.max(rad, Math.hypot(p.x - c.x, p.z - c.z))));
  return { center: c, radius: rad + 20 * Math.max(1, maxS) * 0.6 + 4, count: arr.length, mats, cols };
}

export interface StreamLayer {
  /** metres around the camera that must be loaded */
  radius: number;
  /** generates the placements of one chunk (deterministic for a given chunk) */
  gen: (cx: number, cz: number, size: number) => Placement[];
}

const CELL = 25;
const NCELL = Math.ceil(WORLD / CELL);

interface Chunk {
  key?: string;
  center: THREE.Vector3;
  radius: number;
  count: number;
  mats: Float32Array;
  cols: Float32Array;
}

interface VariantRuntime {
  variant: PlantVariant;
  chunks: Chunk[];
  total: number;
  cap: number; // capacity of the InstancedMeshes
  meshes: (THREE.InstancedMesh | null)[];
  assign: Int8Array; // last LOD given to each chunk (-1 = not streamed in): the GPU buffers are only rewritten when this changes
}

/**
 * Chunked, LOD-aware instancing: each variant has up to 3 InstancedMeshes (one per LOD). Every frame
 * (throttled) chunks are assigned an LOD by distance and copied into the matching InstancedMesh.
 */
export class InstancedLODSystem {
  group = new THREE.Group();
  runtimes: VariantRuntime[] = [];
  placements: Placement[];
  variants: PlantVariant[];
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  private lastT = 0;
  stats = { instances: 0, drawn: 0 };
  distScale = 1;

  constructor(name: string, variants: PlantVariant[], placements: Placement[]) {
    this.group.name = name;
    this.placements = placements;
    this.variants = variants;
    const per: Placement[][] = variants.map(() => []);
    for (const p of placements) per[p.v].push(p);
    variants.forEach((variant, vi) => {
      const list = per[vi];
      const map = new Map<number, Placement[]>();
      for (const p of list) {
        const cx = Math.min(NCELL - 1, Math.max(0, Math.floor((p.x + HALF) / CELL)));
        const cz = Math.min(NCELL - 1, Math.max(0, Math.floor((p.z + HALF) / CELL)));
        const k = cz * NCELL + cx;
        (map.get(k) ?? map.set(k, []).get(k)!).push(p);
      }
      const chunks: Chunk[] = [];
      map.forEach((arr) => chunks.push(buildChunk(arr)));
      const meshes: (THREE.InstancedMesh | null)[] = [null, null, null];
      if (list.length) {
        for (let lod = 0; lod < 3; lod++) {
          const geo = variant.geoms[lod];
          if (!geo) continue;
          const mats = lod === 2 && variant.mats2 ? variant.mats2 : variant.mats;
          const im = new THREE.InstancedMesh(geo, mats.length === 1 ? mats[0] : mats, list.length);
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3).fill(1), 3);
          im.instanceColor.setUsage(THREE.DynamicDrawUsage);
          im.count = 0;
          im.frustumCulled = false;
          im.castShadow = variant.cast[lod];
          im.receiveShadow = true;
          im.name = `${variant.id}_LOD${lod}`;
          im.userData = { variant: variant.id, lod, group: variant.group };
          this.group.add(im);
          meshes[lod] = im;
        }
      }
      this.runtimes.push({ variant, chunks, total: list.length, cap: list.length, meshes, assign: new Int8Array(chunks.length).fill(-2) });
      this.stats.instances += list.length;
    });
  }

  // ------------------------------------------------------------------------------------------------
  // GTA-style streaming: chunks are generated when the camera comes near and dropped when it is far
  // ------------------------------------------------------------------------------------------------
  private streamer: { size: number; extent: number; layers: StreamLayer[] } | null = null;
  private loaded = new Map<string, { layer: number; cx: number; cz: number }>();
  private pending: { layer: number; cx: number; cz: number; d: number; key: string }[] = [];
  private streamPos = new THREE.Vector3(1e9, 0, 0);
  private streamDirty = false;
  streamStats = { chunks: 0, pending: 0, genMs: 0 };

  setStreamer(cfg: { size: number; extent: number; layers: StreamLayer[] }) {
    this.streamer = cfg;
  }

  private ensureCapacity(rt: VariantRuntime) {
    if (rt.total <= rt.cap && rt.meshes.some((m) => m)) return;
    const cap = Math.max(256, Math.ceil(rt.total * 2));
    const v = rt.variant;
    for (let lod = 0; lod < 3; lod++) {
      const geo = v.geoms[lod];
      if (!geo) continue;
      const old = rt.meshes[lod];
      if (old) {
        this.group.remove(old);
        old.dispose();
      }
      const mats = lod === 2 && v.mats2 ? v.mats2 : v.mats;
      const im = new THREE.InstancedMesh(geo, mats.length === 1 ? mats[0] : mats, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = v.cast[lod];
      im.receiveShadow = true;
      im.name = `${v.id}_LOD${lod}`;
      im.userData = { variant: v.id, lod, group: v.group };
      this.group.add(im);
      rt.meshes[lod] = im;
    }
    rt.cap = cap;
  }

  private addStreamChunk(key: string, list: Placement[]) {
    const per = new Map<number, Placement[]>();
    for (const p of list) (per.get(p.v) ?? per.set(p.v, []).get(p.v)!).push(p);
    per.forEach((arr, vi) => {
      const rt = this.runtimes[vi];
      const ch = buildChunk(arr);
      ch.key = key;
      rt.chunks.push(ch);
      rt.total += ch.count;
      this.stats.instances += ch.count;
      this.ensureCapacity(rt);
      rt.assign = new Int8Array(rt.chunks.length).fill(-2);
    });
    this.streamDirty = true;
  }

  private dropStreamChunks(keys: Set<string>) {
    for (const rt of this.runtimes) {
      if (!rt.chunks.some((c) => c.key && keys.has(c.key))) continue;
      rt.chunks = rt.chunks.filter((c) => {
        const gone = !!c.key && keys.has(c.key);
        if (gone) {
          rt.total -= c.count;
          this.stats.instances -= c.count;
        }
        return !gone;
      });
      rt.assign = new Int8Array(rt.chunks.length).fill(-2);
    }
    this.streamDirty = true;
  }

  /** generate what the camera needs; `budgetMs` keeps every frame light, `syncRadius` is built immediately (teleports, first frame) */
  private stream(cp: THREE.Vector3, force: boolean, budgetMs: number) {
    const st = this.streamer;
    if (!st) return;
    const S = st.size,
      k = Math.max(1, this.distScale);
    if (force || cp.distanceToSquared(this.streamPos) > 100) {
      this.streamPos.copy(cp);
      // what is wanted now
      const want: typeof this.pending = [];
      const wantKeys = new Set<string>();
      st.layers.forEach((L, li) => {
        const R = L.radius * k;
        const c0 = Math.max(-st.extent, cp.x - R),
          c1 = Math.min(st.extent, cp.x + R),
          z0 = Math.max(-st.extent, cp.z - R),
          z1 = Math.min(st.extent, cp.z + R);
        for (let cz = Math.floor(z0 / S); cz <= Math.floor(z1 / S); cz++)
          for (let cx = Math.floor(c0 / S); cx <= Math.floor(c1 / S); cx++) {
            const d = Math.hypot((cx + 0.5) * S - cp.x, (cz + 0.5) * S - cp.z);
            if (d - S * 0.71 > R) continue;
            const key = li + ':' + cx + ':' + cz;
            wantKeys.add(key);
            if (!this.loaded.has(key)) want.push({ layer: li, cx, cz, d, key });
          }
      });
      want.sort((a, b) => a.d - b.d);
      this.pending = want;
      // unload what is clearly out of range (with hysteresis so walking back and forth does not thrash)
      const drop = new Set<string>();
      this.loaded.forEach((v, key) => {
        if (wantKeys.has(key)) return;
        const R = st.layers[v.layer].radius * k + 70;
        if (Math.hypot((v.cx + 0.5) * S - cp.x, (v.cz + 0.5) * S - cp.z) - S * 0.71 > R) drop.add(key);
      });
      if (drop.size) {
        drop.forEach((key) => this.loaded.delete(key));
        this.dropStreamChunks(drop);
      }
    }
    const t0 = performance.now();
    let n = 0;
    while (this.pending.length) {
      const j = this.pending.shift()!;
      if (this.loaded.has(j.key)) continue;
      const L = st.layers[j.layer];
      const g0 = performance.now();
      const list = L.gen(j.cx, j.cz, S);
      this.streamStats.genMs += performance.now() - g0;
      this.loaded.set(j.key, { layer: j.layer, cx: j.cx, cz: j.cz });
      if (list.length) this.addStreamChunk(j.key, list);
      n++;
      // a teleport / first frame builds the area around the camera at once; everything else is time-sliced
      const urgent = force && j.d < 110;
      if (!urgent && performance.now() - t0 > budgetMs) break;
    }
    this.streamStats.chunks = this.loaded.size;
    this.streamStats.pending = this.pending.length;
  }

  update(camera: THREE.Camera, time: number, force = false) {
    const cp = camera.position;
    if (this.streamer) {
      this.stream(cp, force, 3);
      if (this.streamDirty) {
        this.streamDirty = false;
        this.lastPos.set(1e9, 0, 0);
        if (time - this.lastT < 0.15 && !force) this.lastT = time - 1; // rebuild the draw lists right after new chunks arrive
      }
    }
    const dir = camera.getWorldDirection(new THREE.Vector3());
    if (!force && cp.distanceToSquared(this.lastPos) < 2.5 && dir.distanceToSquared(this.lastDir) < 0.0006 && time - this.lastT < 1) return;
    if (!force && time - this.lastT < 0.15) return;
    this.lastT = time;
    this.lastPos.copy(cp);
    this.lastDir.copy(dir);
    this.pv.multiplyMatrices((camera as THREE.PerspectiveCamera).projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const sphere = new THREE.Sphere();
    let drawn = 0;
    const k = this.distScale;
    for (const rt of this.runtimes) {
      const { variant, chunks, meshes } = rt;
      const counts = [0, 0, 0];
      const next = new Int8Array(chunks.length).fill(-1);
      const r0 = variant.ranges[0] * k,
        r1 = variant.ranges[1] * k,
        r2 = variant.ranges[2] * Math.max(1, k * 0.9);
      // ---- stream chunks in / out by distance (like GTA 3: what is far away simply is not loaded, near chunks pop in as you arrive)
      for (let ci = 0; ci < chunks.length; ci++) {
        const ch = chunks[ci];
        const d = Math.hypot(ch.center.x - cp.x, ch.center.z - cp.z, (ch.center.y - cp.y) * 0.4) - ch.radius;
        let lod = d < r0 ? 0 : d < r1 ? 1 : 2;
        if (d > r2) continue;
        if (!variant.geoms[lod]) {
          if (lod === 0 && variant.geoms[1]) lod = 1;
          else continue;
        }
        if (d > 60) {
          // generous margin: small camera turns do not change what is streamed in, so the buffers are not rewritten every frame
          sphere.set(ch.center, ch.radius + 45);
          if (!this.frustum.intersectsSphere(sphere)) continue;
        }
        if (!meshes[lod]) continue;
        next[ci] = lod;
      }
      let same = true;
      for (let ci = 0; ci < next.length; ci++)
        if (next[ci] !== rt.assign[ci]) {
          same = false;
          break;
        }
      if (same) {
        for (let lod = 0; lod < 3; lod++) if (meshes[lod]) drawn += meshes[lod]!.count;
        continue;
      }
      rt.assign = next;
      for (let ci = 0; ci < chunks.length; ci++) {
        const lod = next[ci];
        if (lod < 0) continue;
        const ch = chunks[ci];
        const mesh = meshes[lod]!;
        const o = counts[lod];
        mesh.instanceMatrix.array.set(ch.mats, o * 16);
        (mesh.instanceColor!.array as Float32Array).set(ch.cols, o * 3);
        counts[lod] += ch.count;
      }
      for (let lod = 0; lod < 3; lod++) {
        const mesh = meshes[lod];
        if (!mesh) continue;
        mesh.count = counts[lod];
        mesh.visible = counts[lod] > 0;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, Math.max(1, counts[lod] * 16));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.clearUpdateRanges();
        mesh.instanceColor!.addUpdateRange(0, Math.max(1, counts[lod] * 3));
        mesh.instanceColor!.needsUpdate = true;
        drawn += counts[lod];
      }
    }
    this.stats.drawn = drawn;
  }

  /** Build a Group of InstancedMeshes holding *every* instance (for GLB export, EXT_mesh_gpu_instancing). */
  buildExportGroup(name: string, filter: (v: PlantVariant) => boolean = () => true, lods = [0, 1, 2]) {
    const g = new THREE.Group();
    g.name = name;
    for (const rt of this.runtimes) {
      if (!rt.total || !filter(rt.variant)) continue;
      const vg = new THREE.Group();
      vg.name = rt.variant.id;
      for (const lod of lods) {
        const geo = rt.variant.geoms[lod];
        if (!geo) continue;
        const mats = lod === 2 && rt.variant.mats2 ? rt.variant.mats2 : rt.variant.mats;
        const im = new THREE.InstancedMesh(geo, mats.length === 1 ? mats[0] : mats, rt.total);
        let o = 0;
        for (const ch of rt.chunks) {
          im.instanceMatrix.array.set(ch.mats, o * 16);
          o += ch.count;
        }
        im.name = `${rt.variant.id}_LOD${lod}`;
        im.userData = { lod, maxDistance: rt.variant.ranges[lod] };
        vg.add(im);
      }
      g.add(vg);
    }
    return g;
  }
}
