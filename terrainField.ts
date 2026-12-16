import * as THREE from 'three';
import { patchHeight } from '../ghats/patch';
import { bridgeLift, coastEval, coastS, type CoastQ } from './coast';
import { clamp, fbm, lerp, noise2, ridged, smax, smoothstep } from './noise';
import {
  BAMBOO,
  HALF,
  PEAKS,
  RIVERS,
  ROADS,
  WATERFALLS,
  WORLD,
  type Peak,
  type RiverDef,
  type RoadDef,
  type WaterfallDef,
  FALLS_SITE,
  VILLAGE,
  SEA_LEVEL,
  BEACH_START,
  BEACH_LOCAL_Z,
  beachRel,
} from './layout';

export const GRID = 500; // cells per side, 1 m resolution
export const N = GRID + 1;
export const CELL = WORLD / GRID;

// ---------------------------------------------------------------------------------------------
// Analytic base terrain (mountains, valleys, distant ranges, bamboo hills)
// ---------------------------------------------------------------------------------------------

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax,
    dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function peakContribution(p: Peak, x: number, z: number): number {
  const d =
    p.type === 'ridge'
      ? segDist(x, z, p.x, p.z, p.x2!, p.z2!)
      : Math.hypot(x - p.x, z - p.z);
  if (d > p.r * 1.35) return 0;
  const warp = 1 + 0.24 * noise2(x * 0.011 + p.seed * 13.1, z * 0.011 - p.seed * 7.7);
  const n = d / (p.r * warp);
  if (n >= 1) return 0;
  const u = 1 - n;
  switch (p.type) {
    case 'sharp': {
      const rg = ridged(x * 0.0125 + p.seed * 5, z * 0.0125 + p.seed * 3, 5);
      const spire = ridged(x * 0.03 + 9, z * 0.03 - 4, 3);
      return p.h * (Math.pow(u, 1.28) * (0.46 + 0.95 * rg) + Math.pow(u, 3.2) * 0.32 * spire);
    }
    case 'dome': {
      const base = Math.pow(u, 1.55) * (0.86 + 0.26 * fbm(x * 0.01 + p.seed, z * 0.01, 3));
      const ledges = ridged(x * 0.022 + 4, z * 0.022 + p.seed, 4) * 0.2 * u;
      return p.h * (base + ledges);
    }
    case 'round': {
      const base = Math.pow(u, 1.45) * (0.92 + 0.16 * fbm(x * 0.012 + p.seed, z * 0.012, 3));
      return p.h * base;
    }
    case 'mesa': {
      const rim = smoothstep(0.0, 0.3, u + 0.04 * noise2(x * 0.04, z * 0.04));
      const top = 0.9 + 0.1 * u + 0.025 * noise2(x * 0.05, z * 0.05);
      const ledge = 1 + 0.07 * noise2(x * 0.03 + 3, z * 0.12);
      return p.h * rim * top * ledge;
    }
    case 'ridge': {
      const rg = ridged(x * 0.02 + p.seed * 2, z * 0.02 - p.seed, 5);
      return p.h * Math.pow(u, 1.15) * (0.5 + 0.85 * rg);
    }
  }
}

function baseline(z: number) {
  return 3 + 28 * smoothstep(260, -200, z);
}

/** terrain without waterfalls/rivers/roads */
export function base0(x: number, z: number): number {
  let m = 0;
  for (let i = 0; i < PEAKS.length; i++) {
    const c = peakContribution(PEAKS[i], x, z);
    if (c > 0) m = m === 0 ? c : smax(m, c, 16);
  }
  let h = baseline(z) + m;
  const mm = clamp(m / 80, 0, 1.6);
  h += fbm(x * 0.021, z * 0.021, 5) * (2.2 + 13 * mm);
  h += (ridged(x * 0.052 + 3, z * 0.052 + 8, 4) - 0.42) * 11 * mm;
  h += fbm(x * 0.13, z * 0.13, 3) * (0.35 + 1.1 * mm);
  // (distant white mountain ranges beyond the map edge removed)
  // rolling bamboo-forest hills
  const bd = Math.hypot(x - BAMBOO.x, z - BAMBOO.z);
  const bm = 1 - smoothstep(BAMBOO.inner, BAMBOO.outer, bd);
  if (bm > 0) {
    const bb =
      6.5 +
      fbm(x * 0.011 + 40, z * 0.011, 4) * 6 +
      fbm(x * 0.045, z * 0.045, 3) * 1.1 +
      smoothstep(0, 140, 158 - z) * 3;
    h = lerp(h, bb, bm);
  }
  return h;
}

interface WF extends WaterfallDef {
  ux: number;
  uz: number;
  lipH: number;
  fw: number;
  botH: number;
}
export const waterfalls: WF[] = WATERFALLS.map((w) => {
  const l = Math.hypot(w.dx, w.dz);
  const ux = w.dx / l,
    uz = w.dz / l;
  const lipH = base0(w.x, w.z) - 1.5;
  return { ...w, ux, uz, lipH, fw: w.drop * 0.1, botH: lipH - w.drop };
});

export function waterfallFaceS(wf: WF) {
  return { s0: 0, s1: wf.fw };
}

export function baseHeight(x: number, z: number): number {
  let h = base0(x, z);
  for (let i = 0; i < waterfalls.length; i++) {
    const wf = waterfalls[i];
    const dx = x - wf.x,
      dz = z - wf.z;
    const s = dx * wf.ux + dz * wf.uz;
    const t = -dx * wf.uz + dz * wf.ux;
    const at = Math.abs(t);
    if (at > wf.maskHW * 2.5 || s < -115 || s > wf.fw + 85) continue;
    const ss = s + noise2(x * 0.09 + i * 3, z * 0.09) * 3.2 + noise2(x * 0.3, z * 0.3) * 0.7;
    let P: number;
    if (ss < 0) P = wf.lipH + -ss * 0.42;
    else {
      P = wf.lipH - wf.drop * 0.8 * smoothstep(0, wf.fw, ss);
      if (ss > wf.fw) P = wf.botH + wf.drop * 0.2 * (1 - smoothstep(wf.fw, wf.fw + 34, ss));
    }
    P += fbm(x * 0.17, z * 0.17, 3) * 0.9;
    const mt = 1 - smoothstep(wf.maskHW, wf.maskHW * 2.5, at);
    const ms = smoothstep(-115, -40, s) * (1 - smoothstep(wf.fw + 34, wf.fw + 85, s));
    h = lerp(h, P, mt * ms);
  }
  return patchHeight(x, z, fallsSite(x, z, h));
}

/** plunge pool under Aiguille Falls (banks raised above the water, open outlet downstream) + the flat seating terrace */
function fallsSite(x: number, z: number, h: number): number {
  const wf = waterfalls[0];
  const dx = x - wf.x,
    dz = z - wf.z;
  const s = dx * wf.ux + dz * wf.uz;
  const t = -dx * wf.uz + dz * wf.ux;
  if (s < 0 || s > 85 || Math.abs(t) > 55) return h;
  const { wl, pool: P, plaza: Q } = FALLS_SITE;
  const ns = noise2(x * 0.08 + 4, z * 0.08) * 1.6;
  const a = (s - P.s + ns) / P.rs,
    b = (t - P.t + ns * 0.8) / P.rt;
  const e = a * a + b * b;
  const outlet = smoothstep(P.s + P.rs * 0.4, P.s + P.rs * 1.1, s) * (1 - smoothstep(3, 8, Math.abs(t)));
  const near = (1 - smoothstep(1.5, 3.2, e)) * (1 - outlet);
  h = lerp(h, Math.max(h, wl + 0.55), near);
  const pf = wl - 3.8 * (1 - smoothstep(0, 1, e)) + (noise2(x * 0.22, z * 0.22) * 0.5) * 0.9 * (1 - smoothstep(0.6, 1, e));
  h = lerp(pf, h, smoothstep(0.85, 1.7, e));
  const d = Math.hypot(s - Q.s, t - Q.t);
  const w = 1 - smoothstep(Q.r, Q.r + 7, d);
  if (w > 0) h = lerp(h, Q.y + noise2(x * 0.3, z * 0.3) * 0.04, w);
  return h;
}

// ---------------------------------------------------------------------------------------------
// Rasterised grids for rivers & roads
// ---------------------------------------------------------------------------------------------

export interface RoadSample {
  x: number;
  z: number;
  h: number;
  bank: number;
  tx: number;
  tz: number;
  bridge: boolean;
}
export interface BridgeSpan {
  i0: number;
  i1: number;
}
export interface RoadBuilt {
  def: RoadDef;
  halfW: number;
  s: RoadSample[];
  bridges: BridgeSpan[];
  pts: [number, number][];
}
export interface RiverSample {
  x: number;
  z: number;
  L: number;
  hw: number;
}
export interface RiverBuilt {
  def: RiverDef;
  s: RiverSample[];
}

const idx = (ix: number, iz: number) => iz * N + ix;
const toG = (v: number) => (v + HALF) / CELL;

const rvD = new Float32Array(N * N).fill(60);
const rvL = new Float32Array(N * N);
const rvHW = new Float32Array(N * N).fill(1);
const rdD = new Float32Array(N * N).fill(60);
const rdH = new Float32Array(N * N);
/** distance (m) from the nearest road edge, bridges and end platforms included (used to keep trees off every road) */
const rdC = new Float32Array(N * N).fill(60);
const rdW = new Float32Array(N * N);

function bilin(arr: Float32Array, x: number, z: number): number {
  const gx = clamp(toG(x), 0, GRID - 0.001),
    gz = clamp(toG(z), 0, GRID - 0.001);
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  const fx = gx - ix,
    fz = gz - iz;
  const i = idx(ix, iz);
  return (
    arr[i] * (1 - fx) * (1 - fz) +
    arr[i + 1] * fx * (1 - fz) +
    arr[i + N] * (1 - fx) * fz +
    arr[i + N + 1] * fx * fz
  );
}

export const rivers: RiverBuilt[] = [];
export const roads: RoadBuilt[] = [];

function spaced(pts: [number, number][], spacing: number): { x: number; z: number; tx: number; tz: number }[] {
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal'
  );
  curve.arcLengthDivisions = Math.max(400, pts.length * 120);
  const len = curve.getLength();
  const n = Math.max(2, Math.round(len / spacing));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u);
    out.push({ x: p.x, z: p.z, tx: t.x, tz: t.z });
  }
  return out;
}

function smoothArr(a: number[], w: number, passes = 1): number[] {
  let cur = a.slice();
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let i = 0; i < cur.length; i++) {
      let s = 0,
        c = 0;
      for (let j = -w; j <= w; j++) {
        const k = clamp(i + j, 0, cur.length - 1);
        const wt = 1 - Math.abs(j) / (w + 1);
        s += cur[k] * wt;
        c += wt;
      }
      next[i] = s / c;
    }
    cur = next;
  }
  return cur;
}

function buildRiver(def: RiverDef) {
  const sp = spaced(def.pts, 1);
  const n = sp.length;
  const raw = sp.map((p) => baseHeight(p.x, p.z));
  let L = raw.map((_, i) => {
    let m = 1e9;
    for (let j = -12; j <= 12; j++) m = Math.min(m, raw[clamp(i + j, 0, n - 1)]);
    return m - 1.1;
  });
  L = smoothArr(L, 6, 2);
  if (def.joinTo) {
    const parent = rivers.find((r) => r.def.id === def.joinTo)!;
    const e = sp[n - 1];
    let best = 1e9,
      bl = L[n - 1];
    for (const q of parent.s) {
      const d = Math.hypot(q.x - e.x, q.z - e.z);
      if (d < best) {
        best = d;
        bl = q.L;
      }
    }
    const delta = bl - L[n - 1];
    for (let i = 0; i < n; i++) L[i] += delta * Math.exp(-(n - 1 - i) / 28);
  }
  for (let i = 1; i < n; i++) L[i] = Math.min(L[i], L[i - 1] - 0.012);
  const s: RiverSample[] = sp.map((p, i) => {
    let hw = def.hw * (1 + 0.16 * noise2(i * 0.045, def.hw * 10));
    if (def.poolStart) hw += def.poolStart * Math.exp(-Math.pow(i / 10, 2));
    for (const pl of def.pools ?? []) hw += pl.r * Math.exp(-Math.pow(((i / n - pl.t) * n) / 11, 2));
    return { x: p.x, z: p.z, L: L[i], hw };
  });
  rivers.push({ def, s });
  // raster
  for (const q of s) {
    const R = q.hw * 1.3 + 14;
    const gx0 = Math.max(0, Math.floor(toG(q.x - R))),
      gx1 = Math.min(GRID, Math.ceil(toG(q.x + R)));
    const gz0 = Math.max(0, Math.floor(toG(q.z - R))),
      gz1 = Math.min(GRID, Math.ceil(toG(q.z + R)));
    for (let iz = gz0; iz <= gz1; iz++)
      for (let ix = gx0; ix <= gx1; ix++) {
        const wx = ix * CELL - HALF,
          wz = iz * CELL - HALF;
        const d = Math.hypot(wx - q.x, wz - q.z);
        const i = idx(ix, iz);
        if (d < rvD[i]) {
          rvD[i] = d;
          rvL[i] = q.L;
          rvHW[i] = q.hw;
        }
      }
  }
}

function riverCarve(b: number, x: number, z: number): number {
  const d = bilin(rvD, x, z);
  if (d > 50) return b;
  const hw = bilin(rvHW, x, z);
  if (d > hw * 1.3 + 14) return b;
  const L = bilin(rvL, x, z);
  const core = hw * 1.25;
  const depth = 1.0 + hw * 0.1;
  const tgt = L - depth * (1 - smoothstep(0, core, d)) + Math.max(0, d - core) * 0.34;
  const w = 1 - smoothstep(core * 1.1, hw * 1.3 + 14, d);
  const v = b <= tgt ? b : lerp(b, tgt, w);
  return lerp(tgt, v, smoothstep(core * 0.9, core * 1.25, d));
}

export function riverDistAt(x: number, z: number) {
  return bilin(rvD, x, z);
}
export function riverHalfWidthAt(x: number, z: number) {
  return bilin(rvHW, x, z);
}

// --------------------------------------- roads -----------------------------------------------

function switchbackPts(sb: NonNullable<RoadDef['switchback']>): [number, number][] {
  const [sx, sz] = sb.from;
  const [tx, tz] = sb.to;
  const L = Math.hypot(tx - sx, tz - sz);
  const ux = (tx - sx) / L,
    uz = (tz - sz) / L;
  const vx = -uz * (sb.flip ? -1 : 1),
    vz = ux * (sb.flip ? -1 : 1);
  const step = L / sb.legs;
  const r = step / 2;
  const e = sb.legLen / 2;
  const P = (a: number, lat: number): [number, number] => [sx + ux * a + vx * lat, sz + uz * a + vz * lat];
  const out: [number, number][] = [P(0, 0)];
  let side = 1;
  for (let i = 0; i < sb.legs; i++) {
    const a = i * step;
    const el = side * e;
    out.push(P(a, el * 0.5));
    out.push(P(a, el));
    for (const t of [0.22, 0.5, 0.78]) {
      const ang = t * Math.PI;
      out.push(P(a + r - r * Math.cos(ang), el + side * r * 0.85 * Math.sin(ang)));
    }
    out.push(P(a + step, el));
    side = -side;
  }
  out.push(P(L, 0));
  return out;
}

const roadNodeCache: { x: number; z: number; h: number }[] = [];

function endpointHeight(x: number, z: number, fallback: number): number {
  let best = 4.5,
    h = NaN;
  for (const r of roads)
    for (const q of r.s) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < best) {
        best = d;
        h = q.h;
      }
    }
  for (const nd of roadNodeCache) {
    const d = Math.hypot(nd.x - x, nd.z - z);
    if (d < best) {
      best = d;
      h = nd.h;
    }
  }
  return Number.isNaN(h) ? fallback : h;
}

function avgBase(x: number, z: number) {
  let s = baseHeight(x, z),
    c = 1;
  for (let a = 0; a < 8; a++) {
    s += baseHeight(x + Math.cos(a * 0.785) * 7, z + Math.sin(a * 0.785) * 7);
    c++;
  }
  return s / c;
}

function buildRoad(def: RoadDef) {
  const pts = def.switchback ? switchbackPts(def.switchback) : def.pts;
  const sp = spaced(pts, 1);
  const n = sp.length;
  const raw = sp.map((p) => baseHeight(p.x, p.z));
  let h = smoothArr(raw, def.kind === 'trail' ? 5 : 11, 2);
  if (def.switchback) {
    const heavy = smoothArr(raw, 45, 3);
    h = heavy.map((v, i) => lerp(v, lerp(heavy[0], heavy[n - 1], i / (n - 1)), 0.7));
  }
  const h0 = endpointHeight(sp[0].x, sp[0].z, avgBase(sp[0].x, sp[0].z));
  const h1 = endpointHeight(sp[n - 1].x, sp[n - 1].z, avgBase(sp[n - 1].x, sp[n - 1].z));
  const d0 = h0 - h[0],
    d1 = h1 - h[n - 1];
  for (let i = 0; i < n; i++) h[i] += d0 * Math.exp(-i / 34) + d1 * Math.exp(-(n - 1 - i) / 34);
  const maxG = def.kind === 'asphalt' ? (def.switchback ? 0.115 : 0.095) : def.kind === 'dirt' ? 0.13 : 0.2;
  for (let it = 0; it < 5; it++) {
    for (let i = 1; i < n; i++) h[i] = clamp(h[i], h[i - 1] - maxG, h[i - 1] + maxG);
    for (let i = n - 2; i >= 0; i--) h[i] = clamp(h[i], h[i + 1] - maxG, h[i + 1] + maxG);
  }
  h = smoothArr(h, 4, 1);
  roadNodeCache.push({ x: sp[0].x, z: sp[0].z, h: h[0] }, { x: sp[n - 1].x, z: sp[n - 1].z, h: h[n - 1] });
  // curvature -> banking
  const theta = sp.map((p) => Math.atan2(p.tz, p.tx));
  for (let i = 1; i < n; i++) {
    let d = theta[i] - theta[i - 1];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    theta[i] = theta[i - 1] + d;
  }
  const kap = smoothArr(
    theta.map((_, i) => (i === 0 ? 0 : theta[i] - theta[i - 1])),
    5,
    2
  );
  const maxBank = def.kind === 'asphalt' ? 0.075 : 0.04;
  const halfW = def.width / 2;
  const s: RoadSample[] = sp.map((p, i) => ({
    x: p.x,
    z: p.z,
    h: h[i],
    bank: -clamp(kap[i] * 11, -maxBank, maxBank),
    tx: p.tx,
    tz: p.tz,
    bridge: false,
  }));
  // bridges where we cross water
  const near = s.map((q) => riverDistAt(q.x, q.z) < riverHalfWidthAt(q.x, q.z) * 1.3 + 2.6);
  const bridges: BridgeSpan[] = [];
  let i = 0;
  while (i < n) {
    if (near[i]) {
      let j = i;
      while (j + 1 < n && near[j + 1]) j++;
      const a = Math.max(0, i - 4),
        b = Math.min(n - 1, j + 4);
      if (j - i < 60 && a > 0 && b < n - 1) bridges.push({ i0: a, i1: b });
      i = j + 1;
    } else i++;
  }
  for (const br of bridges) {
    const ha = s[br.i0].h,
      hb = s[br.i1].h;
    for (let k = br.i0; k <= br.i1; k++) {
      const t = (k - br.i0) / (br.i1 - br.i0);
      s[k].h = lerp(ha, hb, t) + Math.sin(t * Math.PI) * 0.25;
      s[k].bridge = true;
      s[k].bank = 0;
    }
  }
  roads.push({ def, halfW, s, bridges, pts: sp.map((p) => [p.x, p.z]) });
}

function splatRoadPoint(
  x: number,
  z: number,
  h: number,
  nx: number,
  nz: number,
  bank: number,
  halfW: number,
  fall: number
) {
  const R = halfW + 0.5 + fall;
  const gx0 = Math.max(0, Math.floor(toG(x - R))),
    gx1 = Math.min(GRID, Math.ceil(toG(x + R)));
  const gz0 = Math.max(0, Math.floor(toG(z - R))),
    gz1 = Math.min(GRID, Math.ceil(toG(z + R)));
  for (let iz = gz0; iz <= gz1; iz++)
    for (let ix = gx0; ix <= gx1; ix++) {
      const wx = ix * CELL - HALF,
        wz = iz * CELL - HALF;
      const dx = wx - x,
        dz = wz - z;
      const d = Math.hypot(dx, dz);
      if (d > R) continue;
      const i = idx(ix, iz);
      // distance measured relative to road edge so wide platforms/roads compare fairly
      const eff = d - halfW;
      if (eff < rdD[i]) {
        rdD[i] = eff;
        const lat = clamp(dx * nx + dz * nz, -halfW, halfW);
        rdH[i] = h + bank * lat;
        rdW[i] = 1 - smoothstep(0.5, 0.5 + fall, eff);
      }
    }
}

function splatClear(x: number, z: number, halfW: number) {
  const R = halfW + 16;
  const gx0 = Math.max(0, Math.floor(toG(x - R))),
    gx1 = Math.min(GRID, Math.ceil(toG(x + R)));
  const gz0 = Math.max(0, Math.floor(toG(z - R))),
    gz1 = Math.min(GRID, Math.ceil(toG(z + R)));
  for (let iz = gz0; iz <= gz1; iz++)
    for (let ix = gx0; ix <= gx1; ix++) {
      const eff = Math.hypot(ix * CELL - HALF - x, iz * CELL - HALF - z) - halfW;
      const i = idx(ix, iz);
      if (eff < rdC[i]) rdC[i] = eff;
    }
}

function rasteriseRoads() {
  for (const r of roads) {
    const fall = r.def.fall;
    for (const q of r.s) {
      splatClear(q.x, q.z, r.halfW);
      if (q.bridge) continue;
      splatRoadPoint(q.x, q.z, q.h, -q.tz, q.tx, q.bank, r.halfW, fall);
    }
    if (r.def.platformEnd) {
      const e = r.s[r.s.length - 1];
      const R = 8.5;
      splatClear(e.x, e.z, R);
      for (let a = 0; a <= R; a += 0.9) {
        const steps = Math.max(1, Math.round((2 * Math.PI * a) / 0.9));
        for (let k = 0; k < steps; k++) {
          const ang = (k / steps) * Math.PI * 2;
          splatRoadPoint(e.x + Math.cos(ang) * a, e.z + Math.sin(ang) * a, e.h, 0, 1, 0, 1.2, 5);
        }
      }
    }
  }
}

function roadBlend(b: number, x: number, z: number): number {
  const gx = clamp(toG(x), 0, GRID - 0.001),
    gz = clamp(toG(z), 0, GRID - 0.001);
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  const fx = gx - ix,
    fz = gz - iz;
  const i = idx(ix, iz);
  const w00 = rdW[i] * (1 - fx) * (1 - fz),
    w10 = rdW[i + 1] * fx * (1 - fz),
    w01 = rdW[i + N] * (1 - fx) * fz,
    w11 = rdW[i + N + 1] * fx * fz;
  const W = w00 + w10 + w01 + w11;
  if (W < 1e-4) return b;
  const H = (w00 * rdH[i] + w10 * rdH[i + 1] + w01 * rdH[i + N] + w11 * rdH[i + N + 1]) / W;
  return lerp(b, H, W);
}

/** conservative distance (m) to the nearest road edge incl. bridges (negative = on the road); the worst of the 4 surrounding cells */
const SEG_CELL = 16;
let segGrid: Map<number, number[][]> | null = null;
function buildSegGrid() {
  segGrid = new Map();
  const key = (cx: number, cz: number) => (cx + 200) * 1000 + (cz + 200);
  for (const r of roads)
    for (let i = 0; i < r.s.length - 1; i++) {
      const a = r.s[i],
        b = r.s[i + 1];
      const seg = [a.x, a.z, b.x, b.z, r.halfW];
      const x0 = Math.floor((Math.min(a.x, b.x) - 1) / SEG_CELL),
        x1 = Math.floor((Math.max(a.x, b.x) + 1) / SEG_CELL);
      const z0 = Math.floor((Math.min(a.z, b.z) - 1) / SEG_CELL),
        z1 = Math.floor((Math.max(a.z, b.z) + 1) / SEG_CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const k = key(cx, cz);
          const l = segGrid.get(k);
          if (l) l.push(seg);
          else segGrid.set(k, [seg]);
        }
    }
}

/** exact distance to the nearest road edge from the segment list (also valid outside the baked map, where roads run on to the edge) */
function roadClearExact(x: number, z: number) {
  if (!segGrid) buildSegGrid();
  const cx = Math.floor(x / SEG_CELL),
    cz = Math.floor(z / SEG_CELL);
  let best = 60;
  for (let ix = cx - 1; ix <= cx + 1; ix++)
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const l = segGrid!.get((ix + 200) * 1000 + (iz + 200));
      if (!l) continue;
      for (const s of l) {
        const dx = s[2] - s[0],
          dz = s[3] - s[1];
        const len = dx * dx + dz * dz;
        let t = len ? ((x - s[0]) * dx + (z - s[1]) * dz) / len : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - (s[0] + t * dx), z - (s[1] + t * dz)) - s[4];
        if (d < best) best = d;
      }
    }
  return best;
}

export function roadClearAt(x: number, z: number) {
  if (Math.abs(x) > HALF - 20 || Math.abs(z) > HALF - 20) return roadClearExact(x, z) - 0.5;
  const gx = clamp(toG(x), 0, GRID - 0.001),
    gz = clamp(toG(z), 0, GRID - 0.001);
  const i = idx(Math.floor(gx), Math.floor(gz));
  return Math.min(rdC[i], rdC[i + 1], rdC[i + N], rdC[i + N + 1]) - 0.5;
}

export function roadDistAt(x: number, z: number) {
  return bilin(rdD, x, z);
}

/** Final analytic height (terrain + rivers + roads) */
export function finalHeight(x: number, z: number): number {
  let h = baseHeight(x, z);
  if (Math.abs(x) <= HALF && Math.abs(z) <= HALF) {
    h = riverCarve(h, x, z);
    h = roadBlend(h, x, z);
  }
  return h;
}

// ---------------------------------------------------------------------------------------------
// Baked final height grid
// ---------------------------------------------------------------------------------------------
export const HG = new Float32Array(N * N);
let built = false;

export function buildField() {
  if (built) return;
  built = true;
  for (const r of RIVERS) buildRiver(r);
  for (const r of ROADS) buildRoad(r);
  rasteriseRoads();
  for (let iz = 0; iz < N; iz++)
    for (let ix = 0; ix < N; ix++) HG[idx(ix, iz)] = finalHeight(ix * CELL - HALF, iz * CELL - HALF);
}

/** fast ground height (bilinear on baked grid), falls back to analytic outside map */
export const ext: { ground: ((x: number, z: number) => number | null) | null } = { ground: null };

/** open sea lies beyond the village's southern shore (the mountain region's other sides stay open for future maps) */
export const SEA_Y = SEA_LEVEL;
export const COAST_Z = VILLAGE.oz + VILLAGE.half;

/** Bounding box of everything that has real terrain: the mountain region plus the River Village. The island's shores lie around it. */
export function coreBox() {
  return {
    x0: Math.min(-HALF, VILLAGE.ox - VILLAGE.half),
    x1: Math.max(HALF, VILLAGE.ox + VILLAGE.half),
    zN: -HALF,
  };
}

/** world z where the southern dunes begin */
export const BEACH_Z0 = VILLAGE.oz + BEACH_LOCAL_Z;

/** shore profile coordinate of a point (see coast.ts): < 0 land, 0 at the dune line, > 0 seaward. Kept under the old name for older callers. */
export function shoreDist(x: number, z: number): number {
  return coastS(x, z) + BEACH_START;
}

/** shore profile (metres from the core box): kept for older callers */
export const SHORE = { plain0: 100, plain1: BEACH_START };

const CQ: CoastQ = { S: 0, nx: 0, nz: 0, hLand: 0 };

/** terrain beyond the map edge: the landscape eases down to a small beach and open sea on every side (coast.ts decides where) */
export function outsideHeight(x: number, z: number): number {
  coastEval(x, z, baseHeight(x, z), CQ);
  const s = CQ.S;
  if (s > 0) {
    // soft dune undulation on the dry sand only (never at the waterline)
    const dune = noise2(x * 0.045 + 3.7, z * 0.045 - 1.9) * 0.42 * smoothstep(0, 10, s) * (1 - smoothstep(24, 50, s));
    return SEA_Y + beachRel(s) + dune + bridgeLift(x, z) * (1 - smoothstep(0, 30, s));
  }
  return CQ.hLand + bridgeLift(x, z);
}

export function groundY(x: number, z: number): number {
  if (x < -HALF || x > HALF || z < -HALF || z > HALF) {
    if (ext.ground) {
      const v = ext.ground(x, z);
      if (v !== null) return v;
    }
    return outsideHeight(x, z);
  }
  const gx = clamp(toG(x), 0, GRID - 0.001),
    gz = clamp(toG(z), 0, GRID - 0.001);
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  const fx = gx - ix,
    fz = gz - iz;
  const i = idx(ix, iz);
  // triangle-consistent interpolation (matches mesh triangulation)
  const a = HG[i],
    b = HG[i + 1],
    c = HG[i + N],
    d = HG[i + N + 1];
  if (fx + fz < 1) return a + (b - a) * fx + (c - a) * fz;
  return d + (b - d) * (1 - fz) + (c - d) * (1 - fx);
}

export function gradAt(x: number, z: number): [number, number] {
  const e = 1.2;
  return [(groundY(x + e, z) - groundY(x - e, z)) / (2 * e), (groundY(x, z + e) - groundY(x, z - e)) / (2 * e)];
}
/** rise over run */
export function slopeAt(x: number, z: number): number {
  const [gx, gz] = gradAt(x, z);
  return Math.hypot(gx, gz);
}
export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const [gx, gz] = gradAt(x, z);
  return out.set(-gx, 1, -gz).normalize();
}

export function waterLevelNear(x: number, z: number): number | null {
  const d = riverDistAt(x, z);
  if (d > 50) return null;
  return bilin(rvL, x, z);
}
/** the Aiguille Falls site (fall corridor, plunge pool, terrace): no trees or undergrowth are planted here */
export function inFallsSite(x: number, z: number): boolean {
  const wf = waterfalls[0];
  const dx = x - wf.x,
    dz = z - wf.z;
  const s = dx * wf.ux + dz * wf.uz;
  const t = -dx * wf.uz + dz * wf.ux;
  if (s < -6 || s > 52 || Math.abs(t) > 36) return false;
  const { pool: P, plaza: Q } = FALLS_SITE;
  const a = (s - P.s) / (P.rs + 6),
    b = (t - P.t) / (P.rt + 6);
  if (a * a + b * b < 1.9) return true;
  if (Math.hypot(s - Q.s, t - Q.t) < Q.r + 4.5) return true;
  return s < P.s && Math.abs(t) < 13; // the cliff face and its foot
}

/** world position of a point in the Aiguille Falls frame (s along the flow, t across it) */
export function fallsToWorld(s: number, t: number): [number, number] {
  const wf = waterfalls[0];
  return [wf.x + wf.ux * s - wf.uz * t, wf.z + wf.uz * s + wf.ux * t];
}
