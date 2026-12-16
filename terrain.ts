import * as THREE from 'three';
import { Rng, clamp, fbm, lerp, noise2, smoothstep, nextFrame } from './util';
import { BEACH_LOCAL_Z, SEA_LEVEL, VILLAGE, beachRel } from './layout';
import { villageShoreD } from './coast';

export const WORLD = { half: 600, step: 2, n: 600, waterY: 0 };

/** Link to the mountain region that sits directly north (-Z) of the village. */
export const LINK: { enabled: boolean; edgeH: ((x: number) => number) | null; coastH: ((x: number, z: number) => number) | null; riverHW: number } = { enabled: false, edgeH: null, coastH: null, riverHW: 7 };

export interface ChannelQ {
  e: number; // signed distance to nearest channel edge (negative = inside water)
  fx: number; // flow direction
  fz: number;
  dmain: number;
  dmin: number;
  depth: number;
  dw: number; // distance over which bed reaches full depth
  stream: boolean;
}

interface Stream {
  pts: [number, number][];
  hw0: number;
  hw1: number;
  bb: [number, number, number, number];
  depth: number;
}

/** Natural meandering river: main channel x = c(z) + branching tributary streams. */
export class River {
  streams: Stream[] = [];

  constructor(seed = 5) {
    const rng = new Rng(seed);
    const specs: { z: number; side: number; len: number }[] = [
      { z: -190, side: 1, len: 24 },
      { z: -60, side: -1, len: 22 },
      { z: 110, side: 1, len: 26 },
      { z: 230, side: -1, len: 20 },
      { z: -360, side: -1, len: 18 },
      { z: 360, side: 1, len: 16 },
    ];
    for (const sp of specs) {
      const pts: [number, number][] = [];
      let x = this.cx(sp.z) + sp.side * (this.hw(sp.z) - 4);
      let z = sp.z;
      let ang = Math.atan2(0.5, sp.side); // heading: away from river, slightly downstream
      let turn = 0;
      for (let i = 0; i < sp.len; i++) {
        pts.push([x, z]);
        turn = turn * 0.7 + (rng.next() - 0.5) * 0.45;
        ang += turn;
        // keep the stream heading broadly away from the main river
        const away = sp.side > 0 ? 0.5 : Math.PI - 0.5;
        ang += Math.sin(away - ang) * 0.08;
        x += Math.cos(ang) * 14;
        z += Math.sin(ang) * 14;
      }
      let x0 = 1e9,
        x1 = -1e9,
        z0 = 1e9,
        z1 = -1e9;
      for (const p of pts) {
        x0 = Math.min(x0, p[0]);
        x1 = Math.max(x1, p[0]);
        z0 = Math.min(z0, p[1]);
        z1 = Math.max(z1, p[1]);
      }
      this.streams.push({ pts, hw0: 6.5, hw1: 3.2, bb: [x0 - 20, x1 + 20, z0 - 20, z1 + 20], depth: 0.9 + rng.next() * 0.5 });
    }
  }

  cx(z: number) {
    return Math.sin(z * 0.0085 + 0.6) * 62 + Math.sin(z * 0.021 + 2.1) * 26 + Math.sin(z * 0.0043 + 4) * 45;
  }
  slope(z: number) {
    return (this.cx(z + 1) - this.cx(z - 1)) / 2;
  }
  hw(z: number) {
    const h0 = 21 + 4 * Math.sin(z * 0.011 + 1) + 3 * Math.sin(z * 0.027 + 0.3) + 2.5 * Math.sin(z * 0.0045);
    if (!LINK.enabled) return h0;
    // narrow mountain river widens into the village river over ~220 m
    return lerp(LINK.riverHW, h0, smoothstep(-600, -380, z));
  }
  /** unit tangent (flow direction) of main river */
  tangent(z: number): [number, number] {
    const s = this.slope(z);
    const n = Math.sqrt(1 + s * s);
    return [s / n, 1 / n];
  }

  query(x: number, z: number, o: ChannelQ): ChannelQ {
    const s = this.slope(z);
    const n = Math.sqrt(1 + s * s);
    const dist = (x - this.cx(z)) / n;
    const hw = this.hw(z);
    const bn = (noise2(z * 0.045, 3.1) - 0.5) * 5 + (noise2(x * 0.12, z * 0.12) - 0.5) * 1.6;
    o.dmain = Math.abs(dist);
    o.e = Math.abs(dist) - hw + bn;
    o.fx = s / n;
    o.fz = 1 / n;
    o.depth = 1.7 + 1.5 * noise2(z * 0.02 + 9, 1.7);
    o.dw = 8;
    o.stream = false;
    o.dmin = o.dmain;
    for (const st of this.streams) {
      if (x < st.bb[0] || x > st.bb[1] || z < st.bb[2] || z > st.bb[3]) continue;
      let best = 1e9,
        bi = 0,
        bt = 0;
      for (let i = 0; i < st.pts.length - 1; i++) {
        const a = st.pts[i],
          b = st.pts[i + 1];
        const abx = b[0] - a[0],
          abz = b[1] - a[1];
        const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz), 0, 1);
        const px = a[0] + abx * t - x,
          pz = a[1] + abz * t - z;
        const d = px * px + pz * pz;
        if (d < best) {
          best = d;
          bi = i;
          bt = t;
        }
      }
      const d = Math.sqrt(best);
      const f = (bi + bt) / (st.pts.length - 1);
      const tail = smoothstep(0.82, 1, f); // pond at the end of each stream
      const hws = lerp(st.hw0, st.hw1, f) + tail * 5;
      const es = d - hws + bn * 0.6;
      o.dmin = Math.min(o.dmin, d);
      if (es < o.e) {
        o.e = es;
        const a = st.pts[bi],
          b = st.pts[bi + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        o.fx = (b[0] - a[0]) / l;
        o.fz = (b[1] - a[1]) / l;
        o.stream = true;
        o.depth = st.depth;
        o.dw = 4;
      }
    }
    return o;
  }
}

const Q: ChannelQ = { e: 0, fx: 0, fz: 1, dmain: 0, dmin: 0, depth: 2, dw: 8, stream: false };

export interface TerrainDecals {
  pathAt(x: number, z: number): number;
  aoAt(x: number, z: number): number;
}

const C_GRASS_A = new THREE.Color(0x35502a);
const C_GRASS_B = new THREE.Color(0x5b7a36);
const C_LITTER = new THREE.Color(0x3b5a24); // leaf litter reads as dark green, never brown
const C_MUD_WET = new THREE.Color(0x2b4220);
const C_MUD = new THREE.Color(0x3a5527);
const C_BED = new THREE.Color(0x4a3f2c);
const C_BED_SAND = new THREE.Color(0x7d6f4e);
const C_PATH = new THREE.Color(0x8e7149);
const C_ROCK = new THREE.Color(0x6f6b60);
// beach colours are set in linear RGB and pre-brightened because the terrain's detail texture (x2.7 * noise) darkens them again
const C_SAND = new THREE.Color().setRGB(1.18, 1.0, 0.72);
const C_SAND_WET = new THREE.Color().setRGB(0.74, 0.62, 0.42);
const C_SAND_SEA = new THREE.Color().setRGB(0.62, 0.78, 0.64);
const C_SAND_DEEP = new THREE.Color().setRGB(0.2, 0.44, 0.42);
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _b = new THREE.Color();

export class Terrain {
  river: River;
  grid!: Float32Array;
  N = WORLD.n;
  chunks: { lod: THREE.Mesh[]; cx: number; cz: number }[] = [];
  group = new THREE.Group();
  material!: THREE.MeshStandardMaterial;

  constructor(river: River) {
    this.river = river;
  }

  /** Analytic terrain height. */
  heightRaw(x: number, z: number): number {
    return this.heightLand(x, z);
  }

  /** village-local height of the sea surface (the village sits VILLAGE.oy above the world's zero) */
  static seaLocal(): number {
    return SEA_LEVEL - VILLAGE.oy;
  }

  /** surface height of the river: level inland, easing down to sea level through the estuary */
  static riverSurface(z: number): number {
    return lerp(WORLD.waterY, Terrain.seaLocal(), smoothstep(380, BEACH_LOCAL_Z + 60, z));
  }

  /** the shared beach cross-section (layout.ts) in village-local height */
  private coastH(x: number, z: number): number {
    const s = z - BEACH_LOCAL_Z;
    let h = Terrain.seaLocal() + beachRel(s);
    // low rolling backshore and soft dunes on the dry sand only (never at the waterline)
    const dry = 1 - smoothstep(24, 50, s);
    h += (fbm(x * 0.03 + 9, z * 0.03 - 4, 3) - 0.5) * 1.1 * dry;
    h += (noise2(x * 0.045 + 3.7, z * 0.045 - 1.9) - 0.5) * 0.84 * smoothstep(0, 10, s) * dry;
    return h;
  }

  private heightLand(x: number, z: number): number {
    const c = this.river.query(x, z, Q);
    const far = smoothstep(55, 340, c.dmin);
    const mounds = (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 1.3;
    const hills = far * (10 + 62 * Math.pow(fbm(x * 0.0045 + 10, z * 0.0045, 4), 1.4));
    let L = 1.3 + mounds + hills + (fbm(x * 0.2, z * 0.2, 2) - 0.5) * 0.18;
    if (LINK.enabled && LINK.edgeH) {
      // blend into the mountain region's southern edge so there is no seam
      const sb = smoothstep(-598, -400, z);
      if (sb < 1) L = lerp(LINK.edgeH(x), L, sb);
    }
    // the plains around the mountain region are open sea now: along the east, west and north edges the hills sink to a low,
    // winding coast with real bays (coast.ts) and then run down into the sea, exactly like the far terrain beyond
    if (LINK.coastH) {
      const ti = -villageShoreD(x + VILLAGE.ox, z + VILLAGE.oz);
      if (ti < 170) L = lerp(LINK.coastH(x, z), L, smoothstep(0, 170, ti));
    }
    // coastal plain: hills fade into the dune line, then the shared beach profile runs down into the sea
    const cf = smoothstep(300, BEACH_LOCAL_Z, z);
    if (cf > 0) L = lerp(L, this.coastH(x, z), cf);
    // river banks drop with the river surface through the estuary
    const bank = lerp(-0.28, Terrain.seaLocal() - 0.2, smoothstep(380, BEACH_LOCAL_Z + 60, z));
    const e = c.e;
    if (e >= 0) {
      const slopeW = 1.8 + 7 * noise2(x * 0.04 + 3, z * 0.04);
      const tb = smoothstep(0, slopeW, e);
      return lerp(bank, L, tb);
    }
    // river bed
    const dist = Math.abs(e);
    let D = c.depth;
    // riffles / shallow stretches
    const rz = Math.exp(-Math.pow((z + 390) / 45, 2)) + Math.exp(-Math.pow((z - 300) / 40, 2));
    D *= lerp(1, 0.3, Math.min(1, rz));
    // gravel bars toward the sides
    const bar = smoothstep(0.62, 0.8, noise2(x * 0.03, z * 0.03 + 20)) * smoothstep(3, 8, dist) * 0 + smoothstep(0.66, 0.85, noise2(x * 0.035 + 5, z * 0.035 + 20)) * (1 - smoothstep(5, 11, dist));
    D *= 1 - 0.6 * bar;
    // the channel fades out across the beach so the river spreads into the sea
    D *= 1 - 0.9 * smoothstep(BEACH_LOCAL_Z + 20, BEACH_LOCAL_Z + 110, z);
    const bed = bank - D * smoothstep(0, c.dw, dist) + (fbm(x * 0.15, z * 0.15, 3) - 0.5) * 0.28;
    return Math.min(bed, L);
  }

  async build(onProgress?: (f: number) => void) {
    const N = this.N;
    this.grid = new Float32Array((N + 1) * (N + 1));
    const rowsPerSlice = 60;
    for (let r0 = 0; r0 <= N; r0 += rowsPerSlice) {
      for (let r = r0; r < Math.min(N + 1, r0 + rowsPerSlice); r++) {
        const z = -WORLD.half + r * WORLD.step;
        for (let i = 0; i <= N; i++) {
          this.grid[r * (N + 1) + i] = this.heightRaw(-WORLD.half + i * WORLD.step, z);
        }
      }
      onProgress?.(r0 / N);
      await nextFrame();
    }
  }

  /** Bilinear height from the baked grid (matches the rendered mesh). */
  h(x: number, z: number): number {
    const N = this.N;
    const gx = clamp((x + WORLD.half) / WORLD.step, 0, N - 0.001);
    const gz = clamp((z + WORLD.half) / WORLD.step, 0, N - 0.001);
    const ix = Math.floor(gx),
      iz = Math.floor(gz);
    const fx = gx - ix,
      fz = gz - iz;
    const g = this.grid,
      W = N + 1;
    const a = g[iz * W + ix],
      b = g[iz * W + ix + 1],
      c = g[(iz + 1) * W + ix],
      d = g[(iz + 1) * W + ix + 1];
    // match the (a,c,b),(b,c,d) triangulation
    if (fx + fz < 1) return a + (b - a) * fx + (c - a) * fz;
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  slopeAt(x: number, z: number) {
    const e = 1.5;
    const dx = this.h(x + e, z) - this.h(x - e, z);
    const dz = this.h(x, z + e) - this.h(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  /** Signed distance to water edge (negative inside channel). */
  edge(x: number, z: number): number {
    return this.river.query(x, z, Q).e;
  }
  /** Water depth at a point (positive = under water) */
  depthAt(x: number, z: number) {
    return WORLD.waterY - this.h(x, z);
  }

  private colorAt(x: number, z: number, y: number, slope: number, e: number, decals: TerrainDecals, out: number[]) {
    const n1 = fbm(x * 0.07, z * 0.07, 3);
    _c.copy(C_GRASS_A).lerp(C_GRASS_B, smoothstep(0.35, 0.75, n1));
    const lit = smoothstep(0.55, 0.7, fbm(x * 0.17 + 40, z * 0.17, 3));
    _c.lerp(C_LITTER, lit * 0.8);
    // damp green bank near the water line (inland only; the beach has its own colours below)
    const inland = 1 - smoothstep(BEACH_LOCAL_Z - 30, BEACH_LOCAL_Z, z);
    _c.lerp(C_MUD, smoothstep(5.5, 0.8, e) * 0.9 * inland);
    _c.lerp(C_MUD_WET, smoothstep(2.0, -0.3, e) * 0.9 * inland);
    if (y < 0.05 && inland > 0) {
      _c.lerp(_c2.copy(C_BED).lerp(C_BED_SAND, smoothstep(0.4, 0.7, noise2(x * 0.1, z * 0.1))), inland);
    }
    // sandy beach: dry sand on the backshore, darker wet sand around the waterline, pale green-grey sand under the shallows
    const sea = Terrain.seaLocal();
    const beach = smoothstep(BEACH_LOCAL_Z - 40, BEACH_LOCAL_Z + 6, z);
    if (beach > 0) {
      const above = y - sea; // metres above the sea surface
      const grain = noise2(x * 0.35, z * 0.35) * 0.06;
      _b.copy(C_SAND).multiplyScalar(0.94 + grain + noise2(x * 0.02, z * 0.02) * 0.06);
      _b.lerp(C_SAND_WET, (1 - smoothstep(0.1, 0.65, above)) * 0.9);
      _b.lerp(C_SAND_SEA, 1 - smoothstep(-0.35, 0.05, above));
      _b.lerp(C_SAND_DEEP, smoothstep(-0.8, -4.5, above));
      const edgeZ = BEACH_LOCAL_Z - 10 + noise2(x * 0.05 + 11, z * 0.05) * 22; // ragged line where grass gives way to sand
      _c.lerp(_b, beach * (1 - smoothstep(1.7, 2.6, above) * (1 - smoothstep(edgeZ, edgeZ + 14, z))));
    }
    _c.lerp(C_ROCK, smoothstep(0.55, 1.0, slope) * 0.75);
    const p = decals.pathAt(x, z);
    if (p > 0.01 && y > 0.4) _c.lerp(C_PATH, p * 0.85);
    const ao = 1 - decals.aoAt(x, z) * 0.6;
    out.push(_c.r * ao, _c.g * ao, _c.b * ao);
  }

  private chunkGeo(ci: number, cj: number, stride: number, C: number, decals: TerrainDecals): THREE.BufferGeometry {
    const N = this.N,
      W = N + 1,
      g = this.grid;
    const nv = C / stride + 1;
    const pos: number[] = [],
      nor: number[] = [],
      uv: number[] = [],
      col: number[] = [];
    const ev: number[] = [];
    for (let iy = 0; iy < nv; iy++)
      for (let ix = 0; ix < nv; ix++) {
        const gx = ci * C + ix * stride,
          gz = cj * C + iy * stride;
        const x = -WORLD.half + gx * WORLD.step,
          z = -WORLD.half + gz * WORLD.step;
        const y = g[gz * W + gx];
        const xl = g[gz * W + Math.max(0, gx - 1)],
          xr = g[gz * W + Math.min(N, gx + 1)];
        const zl = g[Math.max(0, gz - 1) * W + gx],
          zr = g[Math.min(N, gz + 1) * W + gx];
        const nx = xl - xr,
          nz = zl - zr,
          ny = 2 * WORLD.step;
        const nl = Math.hypot(nx, ny, nz);
        pos.push(x, y, z);
        nor.push(nx / nl, ny / nl, nz / nl);
        uv.push(x / 6, z / 6);
        const slope = Math.hypot(nx, nz) / ny;
        const e = this.river.query(x, z, Q).e;
        ev.push(e);
        this.colorAt(x, z, y, slope, e, decals, col);
      }
    const idx: number[] = [];
    for (let iy = 0; iy < nv - 1; iy++)
      for (let ix = 0; ix < nv - 1; ix++) {
        const a = iy * nv + ix,
          b = a + 1,
          c = a + nv,
          d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    // skirts hide cracks between LOD levels
    const skirt = (ids: number[]) => {
      const base = pos.length / 3;
      for (const i of ids) {
        pos.push(pos[i * 3], pos[i * 3 + 1] - 5, pos[i * 3 + 2]);
        nor.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
        uv.push(uv[i * 2], uv[i * 2 + 1]);
        col.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
      }
      for (let k = 0; k < ids.length - 1; k++) {
        idx.push(ids[k], base + k, ids[k + 1], ids[k + 1], base + k, base + k + 1);
      }
    };
    const top: number[] = [],
      bot: number[] = [],
      left: number[] = [],
      right: number[] = [];
    for (let k = 0; k < nv; k++) {
      top.push(k);
      bot.push((nv - 1) * nv + k);
      left.push(k * nv);
      right.push(k * nv + nv - 1);
    }
    skirt(top);
    skirt(bot);
    skirt(left);
    skirt(right);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  async buildMeshes(detail: THREE.Texture, decals: TerrainDecals, onProgress?: (f: number) => void) {
    const mat = new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `vec4 d1 = texture2D(map, vMapUv);
         vec4 d2 = texture2D(map, vMapUv * 0.173 + vec2(0.37, 0.61));
         vec4 d3 = texture2D(map, vMapUv * 4.7);
         diffuseColor.rgb *= d1.rgb * d2.rgb * 2.7 * (0.7 + 0.6 * d3.r);`
      );
    };
    this.material = mat;
    const C = 40;
    const cn = this.N / C;
    let k = 0;
    for (let cj = 0; cj < cn; cj++) {
      for (let ci = 0; ci < cn; ci++) {
        const m0 = new THREE.Mesh(this.chunkGeo(ci, cj, 1, C, decals), mat);
        const m1 = new THREE.Mesh(this.chunkGeo(ci, cj, 4, C, decals), mat);
        m0.receiveShadow = m1.receiveShadow = true;
        m0.castShadow = true;
        m1.visible = false;
        this.group.add(m0, m1);
        const cx = -WORLD.half + (ci + 0.5) * C * WORLD.step;
        const cz = -WORLD.half + (cj + 0.5) * C * WORLD.step;
        this.chunks.push({ lod: [m0, m1], cx, cz });
      }
      k++;
      if (k % 3 === 0) {
        onProgress?.(cj / cn);
        await nextFrame();
      }
    }
  }

  update(cam: THREE.Vector3) {
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z);
      const l0 = d < 230;
      c.lod[0].visible = l0;
      c.lod[1].visible = !l0 && d < 760;
    }
  }
}