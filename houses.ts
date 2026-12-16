import * as THREE from 'three';
import { GeoBatch } from './batch';
import type { Ctx } from './types';
import { Rng, clamp, fbm, smoothstep } from './util';
import { platform, stairs } from './structures';
import { addBarrel, addBasket, addBambooFence, addCloth, addCrate, addJar, addLantern, addLaundry, addNet, addWoodpile } from './props';
import { ATLAS } from './villageTextures';
import { card } from './villageVegetation';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export type HouseKind = 'long' | 'hut' | 'stilt' | 'balcony' | 'veranda' | 'bamboo' | 'ruin' | 'boathouse';
export type RoofType = 'gable' | 'hip' | 'sweep';

export interface HouseSpec {
  id: number;
  kind: HouseKind;
  w: number;
  d: number;
  fy: number;
  wallH: number;
  roofType: RoofType;
  roofMat: string;
  rise: number;
  ov: number;
  curl: number;
  pw: number;
  ridgeAlongX: boolean;
  wallMat: string;
  wallMat2?: string;
  vertical: boolean;
  veranda: number;
  fullRails: boolean;
  sidePlatform: boolean;
  tier: boolean;
  decay: number;
  overgrown: number;
  rooms: number;
  windows: number;
  stairSide: number; // 0 = front, ±1 = side
  boatUnder: boolean;
  horns: boolean;
  seed: number;
  bambooPosts: boolean;
}

export interface HouseResult {
  group: THREE.Group;
  detail: THREE.Group;
  full: THREE.Group;
  proxy: THREE.Group;
  x: number;
  z: number;
  radius: number;
  doorOut: [number, number];
  doorFront: [number, number];
  doorInside: [number, number];
  stairTop: [number, number];
  py: number;
  id: number;
  kind: HouseKind;
  abandoned: boolean;
}

export function makeSpec(id: number, kind: HouseKind, rng: Rng): HouseSpec {
  const thatch = () => rng.pick(['thatch', 'thatch_dark', 'thatch_grey', 'thatch', 'thatch_dark']);
  const s: HouseSpec = {
    id, kind, w: 7, d: 5, fy: 1.8, wallH: 2.7, roofType: 'gable', roofMat: thatch(), rise: 2.2, ov: 1.0, curl: 0, pw: 1.2,
    ridgeAlongX: true, wallMat: rng.pick(['wood_dark', 'wood_mid', 'wood_gray']), vertical: rng.chance(0.55), veranda: 0,
    fullRails: false, sidePlatform: false, tier: false, decay: rng.range(0.05, 0.35), overgrown: rng.range(0.1, 0.4), rooms: 1,
    windows: 2, stairSide: 0, boatUnder: false, horns: false, seed: id * 7919 + 13, bambooPosts: rng.chance(0.3),
  };
  switch (kind) {
    case 'long':
      s.w = rng.range(10, 14); s.d = rng.range(6.5, 8.5); s.fy = rng.range(1.9, 2.6); s.wallH = rng.range(2.7, 3.2);
      s.roofType = rng.pick(['sweep', 'sweep', 'gable']); s.rise = rng.range(2.6, 3.4); s.curl = rng.range(0.3, 0.6); s.pw = rng.range(1.25, 1.5);
      s.veranda = rng.range(2.0, 2.8); s.tier = true; s.rooms = rng.int(2, 3); s.windows = 3; s.horns = true; s.ov = 1.2; s.sidePlatform = rng.chance(0.4);
      s.stairSide = rng.chance(0.3) ? rng.sign() : 0; s.fullRails = rng.chance(0.6);
      break;
    case 'hut':
      s.w = rng.range(3.6, 5); s.d = rng.range(3.4, 4.4); s.fy = rng.range(0.45, 0.85); s.wallH = rng.range(2.2, 2.45);
      s.roofType = rng.pick(['hip', 'gable', 'hip']); s.rise = rng.range(1.5, 2.1); s.ov = 0.75; s.veranda = rng.chance(0.4) ? 1.1 : 0;
      s.wallMat = rng.pick(['bamboo_mat', 'wood_gray', 'wood_dark', 'bamboo_mat']); s.windows = 1; s.rooms = 1; s.pw = 1.1;
      break;
    case 'stilt':
      s.w = rng.range(5.5, 8); s.d = rng.range(4.5, 6); s.fy = rng.range(2.2, 3.4); s.wallH = rng.range(2.5, 2.8);
      s.rise = rng.range(1.9, 2.6); s.veranda = rng.range(1.6, 2.2); s.rooms = rng.int(1, 2); s.windows = 2; s.curl = rng.range(0, 0.35);
      s.roofType = rng.pick(['gable', 'sweep']); s.roofMat = rng.chance(0.2) ? 'shingle' : s.roofMat; s.fullRails = true; s.stairSide = rng.chance(0.4) ? rng.sign() : 0;
      break;
    case 'balcony':
      s.w = rng.range(7, 10); s.d = rng.range(5.5, 7); s.fy = rng.range(2.6, 3.6); s.wallH = rng.range(2.75, 3.1);
      s.roofType = 'sweep'; s.rise = rng.range(2.4, 3.1); s.curl = rng.range(0.35, 0.7); s.pw = rng.range(1.3, 1.5); s.veranda = rng.range(2.0, 2.6);
      s.tier = true; s.fullRails = true; s.rooms = 2; s.windows = 3; s.horns = true; s.sidePlatform = true; s.roofMat = rng.chance(0.25) ? 'shingle' : s.roofMat;
      break;
    case 'veranda':
      s.w = rng.range(6, 9); s.d = rng.range(5, 6.5); s.fy = rng.range(1.2, 1.8); s.wallH = rng.range(2.6, 2.9);
      s.roofType = rng.pick(['hip', 'gable', 'sweep']); s.rise = rng.range(2.0, 2.8); s.veranda = rng.range(2.5, 3.2); s.tier = true; s.rooms = 2; s.windows = 2;
      s.fullRails = rng.chance(0.3);
      break;
    case 'bamboo':
      s.w = rng.range(4.5, 7); s.d = rng.range(4, 5.5); s.fy = rng.range(1.4, 2.2); s.wallH = rng.range(2.4, 2.6); s.wallMat = 'bamboo_mat';
      s.wallMat2 = rng.chance(0.5) ? 'wood_gray' : undefined; s.rise = rng.range(1.8, 2.4); s.veranda = rng.range(1.2, 1.8); s.windows = 2; s.bambooPosts = true;
      s.fullRails = true; s.roofType = rng.pick(['gable', 'hip']);
      break;
    case 'ruin':
      s.w = rng.range(5, 9); s.d = rng.range(4.5, 6.5); s.fy = rng.range(0.8, 2.4); s.wallH = rng.range(2.5, 2.8); s.decay = rng.range(0.8, 0.95);
      s.overgrown = rng.range(0.8, 1); s.veranda = rng.chance(0.5) ? 1.6 : 0; s.rise = rng.range(1.8, 2.6); s.roofMat = rng.pick(['thatch_dark', 'thatch_grey', 'tin']);
      s.rooms = rng.int(1, 2); s.windows = 2; s.roofType = rng.pick(['gable', 'sweep']); s.curl = 0.3; s.wallMat = rng.pick(['wood_gray', 'wood_dark']);
      break;
    case 'boathouse':
      s.w = rng.range(6, 8.5); s.d = rng.range(7, 9); s.fy = rng.range(2.5, 3.0); s.wallH = rng.range(2.6, 2.9); s.roofMat = rng.pick(['tin', 'shingle', 'thatch_dark']);
      s.rise = rng.range(1.8, 2.4); s.boatUnder = true; s.rooms = 1; s.windows = 2; s.veranda = 1.6; s.roofType = 'gable'; s.ridgeAlongX = false; s.wallMat = 'wood_gray';
      break;
  }
  if (s.roofMat === 'tin' || s.roofMat === 'shingle') {
    s.curl = 0;
    s.pw = 1;
    if (s.roofType === 'sweep') s.roofType = 'gable';
    s.horns = false;
  }
  if (kind !== 'long' && kind !== 'balcony' && kind !== 'boathouse') s.ridgeAlongX = rng.chance(0.65);
  return s;
}

/* -------------------------------- roof --------------------------------- */
function roof(H: GeoBatch, rng: Rng, o: { m: THREE.Matrix4; len: number; span: number; rise: number; thick: number; type: RoofType | 'shed'; mat: string; under: string; curl: number; pw: number; flareX: number; hipRun: number; holes: number; moss: number; noise: number; seed: number; tint?: THREE.Color }) {
  const nx = Math.max(8, Math.round(o.len / 0.7)) & ~1,
    nz = Math.max(8, Math.round(o.span / 0.6)) & ~1;
  const hx = o.len / 2,
    hz = o.span / 2;
  const hf = (x: number, z: number) => {
    let f: number;
    if (o.type === 'shed') f = clamp(1 - (z + hz) / (2 * hz), 0, 1);
    else {
      f = 1 - Math.abs(z) / hz;
      if (o.type === 'hip') f = Math.min(f, (hx - Math.abs(x)) / o.hipRun);
    }
    f = clamp(f, 0, 1);
    let y = o.rise * Math.pow(f, o.pw);
    const edge = o.type === 'shed' ? (z + hz) / (2 * hz) : Math.abs(z) / hz;
    y += o.curl * Math.pow(clamp(edge, 0, 1), 5);
    y += o.flareX * Math.pow(Math.abs(x) / hx, 6) * (0.3 + f);
    y += (fbm(x * 1.3 + o.seed, z * 1.3, 3) - 0.5) * o.noise;
    return y;
  };
  const holes = new Set<number>();
  const nh = Math.round(o.holes);
  for (let i = 0; i < nh; i++) {
    const ci = rng.int(1, nx - 2),
      cj = rng.int(1, nz - 2);
    for (let a = 0; a < rng.int(1, 3); a++) for (let b = 0; b < rng.int(1, 2); b++) holes.add((cj + b) * nx + ci + a);
  }
  const P: number[] = [],
    N: number[] = [],
    U: number[] = [],
    Cc: number[] = [];
  const P2: number[] = [],
    N2: number[] = [],
    U2: number[] = [],
    C2: number[] = [];
  const tmp = V(),
    nt = V();
  const e = 0.15;
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = -hx + (o.len * i) / nx,
        z = -hz + (o.span * j) / nz;
      const rag = (j === 0 || j === nz || i === 0 || i === nx) && o.noise > 0 ? rng.range(0, 0.12) : 0;
      const y = hf(x, z) - rag;
      const dydx = (hf(x + e, z) - hf(x - e, z)) / (2 * e),
        dydz = (hf(x, z + e) - hf(x, z - e)) / (2 * e);
      nt.set(-dydx, 1, -dydz).normalize();
      tmp.set(x, y, z).applyMatrix4(o.m);
      P.push(tmp.x, tmp.y, tmp.z);
      nt.transformDirection(o.m);
      N.push(nt.x, nt.y, nt.z);
      U.push(x, z * 1.25);
      const m = smoothstep(0.5, 0.85, fbm(x * 0.5 + o.seed * 3, z * 0.5, 3)) * o.moss;
      const sp = 0.82 + fbm(x * 3, z * 3, 2) * 0.35;
      const tn = o.tint ?? C(1, 1, 1);
      Cc.push((1 - 0.5 * m) * sp * tn.r, (1 - 0.1 * m) * sp * tn.g, (1 - 0.6 * m) * sp * tn.b);
      const th = o.thick * (0.5 + 0.5 * (1 - clamp(1 - Math.abs(z) / hz, 0, 1)));
      tmp.set(x, y - th, z).applyMatrix4(o.m);
      P2.push(tmp.x, tmp.y, tmp.z);
      nt.set(0, -1, 0).transformDirection(o.m);
      N2.push(nt.x, nt.y, nt.z);
      U2.push(x, z * 1.25);
      C2.push(0.55, 0.52, 0.48);
    }
  const I: number[] = [],
    I2: number[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (holes.has(j * nx + i)) continue;
      const a = j * (nx + 1) + i,
        b = a + 1,
        c = a + nx + 1,
        d = c + 1;
      I.push(a, c, b, b, c, d);
      I2.push(a, b, c, b, d, c);
    }
  H.addRaw(o.mat, P, N, U, Cc, I);
  // underside + thickness edges share the 'under' material
  const edgeP: number[] = [],
    edgeN: number[] = [],
    edgeU: number[] = [],
    edgeC: number[] = [],
    edgeI: number[] = [];
  const addEdge = (ids: number[]) => {
    for (let k = 0; k < ids.length - 1; k++) {
      const q = [ids[k], ids[k + 1]];
      const base = edgeP.length / 3;
      for (const id of q) for (const arr of [P, P2]) edgeP.push(arr[id * 3], arr[id * 3 + 1], arr[id * 3 + 2]);
      for (let t = 0; t < 4; t++) {
        edgeN.push(0, 1, 0);
        edgeU.push(k * 0.5 + (t >> 1) * 0.5, (t & 1) * 0.25);
        edgeC.push(0.7, 0.65, 0.55);
      }
      edgeI.push(base, base + 1, base + 3, base, base + 3, base + 2, base, base + 3, base + 1, base, base + 2, base + 3);
    }
  };
  const e0: number[] = [],
    e1: number[] = [],
    e2: number[] = [],
    e3: number[] = [];
  for (let i = 0; i <= nx; i++) {
    e0.push(i);
    e1.push(nz * (nx + 1) + i);
  }
  for (let j = 0; j <= nz; j++) {
    e2.push(j * (nx + 1));
    e3.push(j * (nx + 1) + nx);
  }
  addEdge(e0);
  addEdge(e1);
  addEdge(e2);
  addEdge(e3);
  H.addRaw(o.under, P2, N2, U2, C2, I2);
  H.addRaw(o.under, edgeP, edgeN, edgeU, edgeC, edgeI);
  return hf;
}

/* ------------------------------ wall pieces ----------------------------- */
interface Opening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function wallPieces(a: number, b: number, h: number, ops: Opening[]) {
  const out: [number, number, number, number][] = [];
  const s = [...ops].sort((p, q) => p.u0 - q.u0);
  let cur = a;
  for (const o of s) {
    if (o.u0 > cur + 0.02) out.push([cur, o.u0, 0, h]);
    if (o.v0 > 0.02) out.push([o.u0, o.u1, 0, o.v0]);
    if (o.v1 < h - 0.02) out.push([o.u0, o.u1, o.v1, h]);
    cur = o.u1;
  }
  if (b > cur + 0.02) out.push([cur, b, 0, h]);
  return out;
}

const LOOT_GOOD = ['Jade Idol', 'Pouch of Gold Coins', 'Silver Compass', 'Ancient Map Fragment', 'Pearl Necklace', 'Bronze Medallion', 'Ruby Amulet', 'Ivory Scroll Case', "Captain's Logbook", 'Emerald Ring', 'Golden Charm', 'Ceremonial Dagger'];
export const LOOT_JUNK = ['a handful of rusty nails', 'a coil of old rope', 'mouldy rice and cobwebs', 'nothing but dust', 'a few corroded copper coins', 'broken pottery shards', 'a dried fish skeleton', 'a rotten fishing net'];
export { LOOT_GOOD };

/* --------------------------------- main -------------------------------- */
export function buildHouse(ctx: Ctx, spec: HouseSpec, x: number, z: number, rotY: number): HouseResult {
  const rng = new Rng(spec.seed);
  const { w, d, wallH } = spec;
  const cR = Math.cos(rotY),
    sR = Math.sin(rotY);
  const toW = (lx: number, lz: number): [number, number] => [x + lx * cR + lz * sR, z - lx * sR + lz * cR];
  const T = ctx.terrain;
  const vd = spec.veranda;
  let gmax = -9;
  for (const lx of [-w / 2, 0, w / 2]) for (const lz of [-d / 2, 0, d / 2, d / 2 + vd]) gmax = Math.max(gmax, T.h(...toW(lx, lz)));
  const py = Math.max(gmax, 0.3) + spec.fy;
  const gy = (lx: number, lz: number) => T.h(...toW(lx, lz)) - py;
  const H = new GeoBatch(spec.seed),
    D = new GeoBatch(spec.seed + 1),
    Vn = new GeoBatch(spec.seed + 2);
  const abandoned = spec.decay > 0.55;
  const dec = spec.decay;
  const col = (lx: number, lz: number, hx: number, hz: number, y0: number, y1: number) => {
    const [wx, wz] = toW(lx, lz);
    ctx.physics.addBox(wx, wz, hx, hz, rotY, py + y0, py + y1);
  };
  const mossLow = C(0.5 + 0.2 * (1 - dec), 0.6, 0.38);
  const white = C(1, 1, 1);
  const rafterY = wallH;

  // ---- floor (individual boards) + bearers ----
  const [wcx, wcz] = toW(0, 0);
  ctx.physics.addSurface(wcx, wcz, w / 2, d / 2, rotY, py, py);
  ctx.physics.addBox(wcx, wcz, w / 2, d / 2, rotY, py - 0.45, py, 0.6);
  for (let zz = -d / 2 + 0.1; zz < d / 2 - 0.05; ) {
    const bw = rng.range(0.17, 0.24);
    if (!(abandoned && rng.chance(0.05))) {
      const g = rng.range(0.7, 1.05);
      H.addBox(rng.pick(['wood_floor', 'wood_floor', 'wood_mid']), w + 0.05, 0.05, bw, new THREE.Matrix4().makeTranslation(0, -0.025, zz + bw / 2), { c0: C(g * 0.8, g * 0.8, g * 0.75), c1: C(g, g, g * 0.95), swap: false });
    }
    zz += bw + rng.range(0.008, 0.03);
  }
  const nx = Math.max(2, Math.round(w / 2.6) + 1),
    nz = Math.max(2, Math.round(d / 2.6) + 1);
  const postRows: { lx: number; lz: number }[] = [];
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) {
      const lx = -w / 2 + 0.25 + ((w - 0.5) * i) / (nx - 1),
        lz = -d / 2 + 0.25 + ((d - 0.5) * k) / (nz - 1);
      const g = gy(lx, lz);
      if (-0.15 - g < 0.1) continue;
      if (spec.kind === 'ruin' && rng.chance(0.25)) continue;
      const r = (i === 0 || i === nx - 1) && (k === 0 || k === nz - 1) ? rng.range(0.13, 0.17) : rng.range(0.1, 0.14);
      const lean = dec * rng.range(-0.06, 0.06);
      if (spec.bambooPosts && rng.chance(0.6)) H.addPole('bamboo_pole', V(lx, g - 0.5, lz), V(lx + lean, -0.06, lz), r * 0.8, r * 0.75, 7, { c0: C(0.35, 0.45, 0.25) });
      else H.addPole('beam', V(lx, g - 0.5, lz), V(lx + lean, -0.06, lz), r * 1.1, r, 8, { c0: C(0.28, 0.34, 0.2), c1: white });
      const [wx, wz] = toW(lx, lz);
      ctx.physics.addCircle(wx, wz, r + 0.04, py + g - 0.5, py - 0.05);
      postRows.push({ lx, lz });
    }
  for (let k = 0; k < nz; k++) {
    const lz = -d / 2 + 0.25 + ((d - 0.5) * k) / (nz - 1);
    H.addBox('beam', w + 0.5, 0.16, 0.13, new THREE.Matrix4().makeTranslation(0, -0.17, lz), { c0: C(0.7, 0.7, 0.6) });
  }
  for (let i = 0; i < nx; i++) {
    const lx = -w / 2 + 0.25 + ((w - 0.5) * i) / (nx - 1);
    H.addBox('beam', 0.13, 0.15, d + 0.3, new THREE.Matrix4().makeTranslation(lx, -0.3, 0), { c0: C(0.7, 0.7, 0.6) });
  }
  // sill plates around the floor edge
  H.addBox('wood_dark', w + 0.3, 0.2, 0.1, new THREE.Matrix4().makeTranslation(0, -0.1, d / 2 + 0.02), {});
  H.addBox('wood_dark', w + 0.3, 0.2, 0.1, new THREE.Matrix4().makeTranslation(0, -0.1, -d / 2 - 0.02), {});
  H.addBox('wood_dark', 0.1, 0.2, d + 0.3, new THREE.Matrix4().makeTranslation(w / 2 + 0.02, -0.1, 0), {});
  H.addBox('wood_dark', 0.1, 0.2, d + 0.3, new THREE.Matrix4().makeTranslation(-w / 2 - 0.02, -0.1, 0), {});
  // cross bracing for tall stilts
  const g0 = Math.min(gy(-w / 2, -d / 2), gy(w / 2, -d / 2), gy(-w / 2, d / 2), gy(w / 2, d / 2));
  if (-0.2 - g0 > 1.6 && spec.kind !== 'ruin') {
    for (const lz of [-d / 2 + 0.25, d / 2 - 0.25]) {
      H.addBeam('bamboo_pole', V(-w / 2 + 0.25, gy(-w / 2, lz) + 0.4, lz), V(w / 2 - 0.25, -0.35, lz), 0.05, 0.045, {});
      H.addBeam('bamboo_pole', V(w / 2 - 0.25, gy(w / 2, lz) + 0.4, lz), V(-w / 2 + 0.25, -0.35, lz), 0.05, 0.045, {});
    }
  }

  // ---- walls ----
  const wt = 0.1;
  const matA = spec.wallMat;
  const matB = spec.wallMat2;
  const split = 1.15;
  const doorW = rng.range(0.95, 1.1),
    doorH = 2.0;
  const doorU = clamp(rng.range(-w * 0.3, w * 0.3), -w / 2 + 1.3, w / 2 - 1.3);
  const windows: { x: number; z: number; face: 'z' | 'x'; sgn: number; u: number }[] = [];

  const spread = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);
  const wallDef = (alongX: boolean, fixed: number, a: number, b: number, ops: Opening[], mat1: string, thick = wt, part = false) => {
    const pieces = wallPieces(a, b, wallH, ops);
    for (const [u0, u1, v0, v1] of pieces) {
      if (u1 - u0 < 0.03 || v1 - v0 < 0.03) continue;
      const widthU = u1 - u0;
      // damage: holes / missing planks
      if (dec > 0.3 && widthU < 1.4 && v1 - v0 > 0.3 && v0 > 0.01 && rng.chance(dec * 0.25)) continue;
      if (dec > 0.6 && !part && v1 - v0 > 1 && rng.chance((dec - 0.55) * 0.35)) continue;
      const cuts: [number, number, string][] = [];
      if (matB && v0 < split && v1 > split) cuts.push([v0, split, mat1], [split, v1, matB]);
      else cuts.push([v0, v1, matB && v0 >= split ? matB : mat1]);
      for (const [c0, c1, mk] of cuts) {
        const cu = (u0 + u1) / 2,
          cv = (c0 + c1) / 2;
        const m = new THREE.Matrix4().makeTranslation(alongX ? cu : fixed, cv, alongX ? fixed : cu);
        const sx = alongX ? widthU : thick,
          sz = alongX ? thick : widthU;
        const j = rng.range(0.85, 1.05);
        H.addBox(mk, sx, c1 - c0, sz, m, { c0: c0 < 0.01 ? C(mossLow.r * j, mossLow.g * j, mossLow.b * j) : C(j, j, j), c1: C(j, j, j * 0.97), swap: spec.vertical && mk.startsWith('wood') });
        if (v1 <= 3.5) col(alongX ? cu : fixed, alongX ? fixed : cu, sx / 2, sz / 2, c0, c1);
      }
    }
  };
  // front wall (z = +d/2) with door + windows
  const frontOps: Opening[] = [{ u0: doorU - doorW / 2, u1: doorU + doorW / 2, v0: 0, v1: doorH }];
  const winW = () => rng.range(0.8, 1.15);
  const addWin = (ops: Opening[], u: number, face: 'z' | 'x', sgn: number, fixed: number) => {
    const ww = winW();
    const v0 = rng.range(0.95, 1.1),
      v1 = v0 + rng.range(0.85, 1.0);
    ops.push({ u0: u - ww / 2, u1: u + ww / 2, v0, v1 });
    windows.push({ x: face === 'z' ? u : fixed, z: face === 'z' ? fixed : u, face, sgn, u: ww });
    return { ww, v0, v1 };
  };
  const frontWins = spread(-w / 2 + 0.6, w / 2 - 0.6, Math.max(1, spec.windows + (w > 9 ? 1 : 0)));
  const frontWinData: { u: number; ww: number; v0: number; v1: number }[] = [];
  for (const u of frontWins) if (Math.abs(u - doorU) > doorW / 2 + 1.0) frontWinData.push({ u, ...addWin(frontOps, u, 'z', 1, d / 2) });
  wallDef(true, d / 2, -w / 2, w / 2, frontOps, matA);
  // back wall
  const backOps: Opening[] = [];
  for (const u of spread(-w / 2 + 0.6, w / 2 - 0.6, Math.max(1, spec.windows - 1))) addWin(backOps, u, 'z', -1, -d / 2);
  wallDef(true, -d / 2, -w / 2, w / 2, backOps, matA);
  // side walls
  for (const sgn of [-1, 1]) {
    const ops: Opening[] = [];
    for (const u of spread(-d / 2 + 0.8, d / 2 - 0.8, Math.max(1, Math.round(d / 3.2)))) if (rng.chance(0.85)) addWin(ops, u, 'x', sgn, sgn * w / 2);
    wallDef(false, sgn * w / 2, -d / 2 + wt / 2, d / 2 - wt / 2, ops, matA);
  }
  // corner posts (timber frame)
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const px = sx * (w / 2 + 0.02),
        pz = sz * (d / 2 + 0.02);
      if (spec.bambooPosts) H.addPole('bamboo_pole', V(px, -0.1, pz), V(px, wallH + 0.15, pz), 0.07, 0.065, 7, {});
      else H.addBox('beam', 0.16, wallH + 0.15, 0.16, new THREE.Matrix4().makeTranslation(px, wallH / 2 - 0.02, pz), { c0: C(0.7, 0.75, 0.6) });
    }
  // top plate
  H.addBox('beam', w + 0.3, 0.14, 0.14, new THREE.Matrix4().makeTranslation(0, wallH + 0.05, d / 2), {});
  H.addBox('beam', w + 0.3, 0.14, 0.14, new THREE.Matrix4().makeTranslation(0, wallH + 0.05, -d / 2), {});
  H.addBox('beam', 0.14, 0.14, d + 0.3, new THREE.Matrix4().makeTranslation(w / 2, wallH + 0.05, 0), {});
  H.addBox('beam', 0.14, 0.14, d + 0.3, new THREE.Matrix4().makeTranslation(-w / 2, wallH + 0.05, 0), {});
  // mid-rail band on long walls (adds timber detail)
  if (!matB) for (const sz of [-1, 1]) H.addBox('beam', w + 0.1, 0.08, 0.04, new THREE.Matrix4().makeTranslation(0, 0.85, sz * (d / 2 + 0.06)), { c0: C(0.8, 0.8, 0.7) });

  // door leaf + frame
  const [dwx, dwz] = toW(doorU, d / 2);
  void dwx;
  void dwz;
  H.addBox('beam', 0.12, doorH + 0.1, 0.14, new THREE.Matrix4().makeTranslation(doorU - doorW / 2 - 0.05, doorH / 2, d / 2), {});
  H.addBox('beam', 0.12, doorH + 0.1, 0.14, new THREE.Matrix4().makeTranslation(doorU + doorW / 2 + 0.05, doorH / 2, d / 2), {});
  H.addBox('beam', doorW + 0.3, 0.14, 0.15, new THREE.Matrix4().makeTranslation(doorU, doorH + 0.08, d / 2), {});
  if (!(abandoned && rng.chance(0.4))) {
    const open = rng.range(0.9, 1.7) * (rng.chance(0.5) ? 1 : -1);
    const hinge = rng.chance(0.5) ? -1 : 1;
    const m = new THREE.Matrix4().makeTranslation(doorU + (hinge * doorW) / 2, 0, d / 2).multiply(new THREE.Matrix4().makeRotationY(open * hinge * (abandoned ? 1.1 : 1)));
    m.multiply(new THREE.Matrix4().makeTranslation((-hinge * doorW) / 2 + 0, doorH / 2, 0));
    H.addBox(rng.pick(['wood_dark', 'wood_mid', 'wood_gray']), doorW - 0.04, doorH - 0.05, 0.05, m, { swap: true, c0: C(0.7, 0.75, 0.6) });
  }
  // window frames, shutters, bars
  for (const wd of windows) {
    const ww = wd.u;
    const wv0 = 1.0,
      wvh = 0.95;
    const isZ = wd.face === 'z';
    const base = new THREE.Matrix4().makeTranslation(wd.x, 0, wd.z).multiply(new THREE.Matrix4().makeRotationY(isZ ? 0 : Math.PI / 2));
    const side = wd.sgn; // outward direction along local z of this frame
    const place = (lx: number, ly: number, lz: number) => base.clone().multiply(new THREE.Matrix4().makeTranslation(lx, ly, lz * side));
    H.addBox('beam', ww + 0.2, 0.07, 0.16, place(0, wv0 - 0.02, 0.02), {});
    H.addBox('beam', ww + 0.2, 0.06, 0.12, place(0, wv0 + wvh + 0.03, 0), {});
    if (rng.chance(0.55)) {
      // bamboo bars
      for (let k = 0; k < 4; k++) {
        const lx = -ww / 2 + 0.1 + (k * (ww - 0.2)) / 3;
        const a = V(lx, wv0, 0).applyMatrix4(base),
          b = V(lx, wv0 + wvh, 0).applyMatrix4(base);
        H.addPole('bamboo_pole', a, b, 0.018, 0.018, 5, {});
      }
    }
    if (rng.chance(0.7) && !(abandoned && rng.chance(0.4))) {
      for (const hs of [-1, 1]) {
        const open = rng.range(0.4, 1.6) * (abandoned ? rng.range(0.6, 1.4) : 1);
        const m = base.clone().multiply(new THREE.Matrix4().makeTranslation(hs * ww / 2, 0, 0.09 * side)).multiply(new THREE.Matrix4().makeRotationY(hs * side * open));
        m.multiply(new THREE.Matrix4().makeTranslation(-hs * ww / 4, wv0 + wvh / 2, 0));
        H.addBox('wood_mid', ww / 2 - 0.02, wvh - 0.04, 0.035, m, { swap: true, c0: C(0.7, 0.7, 0.6) });
      }
    }
  }

  // partitions between rooms
  const rooms = spec.rooms;
  const partX: number[] = [];
  for (let k = 1; k < rooms; k++) {
    let px = -w / 2 + (w * k) / rooms + rng.range(-0.3, 0.3);
    // keep the doorway clear: the partition must not sit right behind the front door
    if (Math.abs(px - doorU) < 1.9) px = doorU + (px >= doorU ? 1 : -1) * 1.9;
    px = clamp(px, -w / 2 + 1.5, w / 2 - 1.5);
    partX.push(px);
    const du = rng.range(-d / 4, d / 4);
    const ops: Opening[] = [{ u0: du - 0.55, u1: du + 0.55, v0: 0, v1: 2.0 }];
    wallDef(false, px, -d / 2 + wt, d / 2 - wt, ops, rng.pick(['wood_mid', 'bamboo_mat', 'wood_dark']), 0.07, true);
  }

  // ---- gable fill + roof ----
  const y0 = wallH - 0.25;
  const ov = spec.ov;
  const ridgeX = spec.ridgeAlongX;
  const len = (ridgeX ? w : d) + ov * 1.6;
  const span = (ridgeX ? d : w) + ov * 2;
  const thick = spec.roofMat === 'tin' ? 0.05 : spec.roofMat === 'shingle' ? 0.12 : 0.3;
  const under = spec.roofMat === 'tin' || spec.roofMat === 'shingle' ? 'wood_dark' : 'thatch_dark';
  const rm = new THREE.Matrix4().makeTranslation(0, y0, 0).multiply(new THREE.Matrix4().makeRotationY(ridgeX ? 0 : Math.PI / 2));
  const hf = roof(H, rng, {
    m: rm, len, span, rise: spec.rise, thick, type: spec.roofType === 'sweep' ? 'gable' : spec.roofType, mat: spec.roofMat, under,
    curl: spec.curl, pw: spec.pw, flareX: spec.roofType === 'sweep' ? 0.9 : 0, hipRun: Math.min(len, span) * 0.5, holes: dec > 0.5 ? dec * 7 : dec > 0.3 ? 1 : 0,
    moss: 0.4 + dec + spec.overgrown * 0.5, noise: spec.roofMat === 'tin' ? 0.02 : 0.1, seed: spec.id,
  });
  if (spec.roofType !== 'hip') {
    // triangular gable end walls following the roof profile
    const ws = (ridgeX ? d : w) / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-ws, wallH);
    shape.lineTo(ws, wallH);
    const samples = 9;
    for (let i = 0; i <= samples; i++) {
      const s = ws - (2 * ws * i) / samples;
      const roofY = y0 + hf(0, s) - thick - 0.02;
      shape.lineTo(s, Math.max(wallH + 0.04, roofY));
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
    for (const sgn of [-1, 1]) {
      const gm = new THREE.Matrix4();
      if (ridgeX) gm.makeTranslation(sgn * (w / 2 + 0.0), 0, 0).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
      else gm.makeTranslation(0, 0, sgn * (d / 2 + 0.0));
      if (ridgeX && sgn < 0) gm.multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.08));
      if (!ridgeX && sgn > 0) gm.multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.08));
      // ridge-along-X: shape-x -> local z. gable-front: shape-x -> local x
      H.addGeo(rng.chance(0.5) ? 'bamboo_mat' : matA.startsWith('wood') ? matA : 'wood_mid', geo, gm, C(0.9, 0.9, 0.85), 0.8);
    }
  }
  // ridge cap + horns
  const rY = y0 + spec.rise + (spec.roofType === 'hip' ? 0 : 0.0);
  const ridgeLen = spec.roofType === 'hip' ? Math.max(0.5, len - span * 1.0) : len;
  const ridgeDir = ridgeX ? V(1, 0, 0) : V(0, 0, 1);
  if (spec.roofType !== 'hip' || ridgeLen > 0.6) {
    const A = ridgeDir.clone().multiplyScalar(-ridgeLen / 2).setY(rY - 0.02),
      B = ridgeDir.clone().multiplyScalar(ridgeLen / 2).setY(rY - 0.02);
    if (spec.roofMat === 'tin') H.addBeam('iron', A, B, 0.1, 0.22, { c0: C(0.5, 0.35, 0.28) });
    else H.addPole(spec.roofMat === 'shingle' ? 'wood_dark' : 'thatch_dark', A, B, 0.2, 0.2, 7, { c0: C(0.85, 0.85, 0.8) });
  }
  if (spec.horns && spec.roofType !== 'hip') {
    for (const sgn of [-1, 1]) {
      const base = ridgeDir.clone().multiplyScalar((sgn * (ridgeLen + (spec.roofType === 'sweep' ? 0.2 : 0))) / 2).setY(rY + 0.1);
      for (const cross of [-1, 1]) {
        const perp = ridgeX ? V(0, 0, cross) : V(cross, 0, 0);
        const tip = base.clone().addScaledVector(ridgeDir, sgn * 0.5).addScaledVector(perp, 0.28).add(V(0, 1.15, 0));
        const mid = base.clone().addScaledVector(ridgeDir, sgn * 0.12).addScaledVector(perp, 0.08).add(V(0, 0.55, 0));
        H.addTube('wood_dark', [base, mid, tip], [0.07, 0.055, 0.025], 5, {});
      }
    }
  }
  // rafters + ridge purlin visible from inside
  const rafN = Math.max(3, Math.round((ridgeX ? w : d) / 1.1));
  for (let i = 0; i <= rafN; i++) {
    const u = -(ridgeX ? w : d) / 2 + ((ridgeX ? w : d) * i) / rafN;
    const sp = (ridgeX ? d : w) / 2;
    const top = y0 + hf(0, 0) - thick - 0.06;
    for (const sgn of [-1, 1]) {
      const a = ridgeX ? V(u, wallH + 0.02, sgn * sp) : V(sgn * sp, wallH + 0.02, u);
      const b = ridgeX ? V(u, top, 0) : V(0, top, u);
      if (dec > 0.5 && rng.chance(0.25)) continue;
      H.addBeam('beam', a, b, 0.09, 0.07, {});
    }
    // tie beam
    const tA = ridgeX ? V(u, wallH + 0.0, -sp) : V(-sp, wallH, u),
      tB = ridgeX ? V(u, wallH + 0.0, sp) : V(sp, wallH, u);
    if (i % 2 === 0 && !(dec > 0.6 && rng.chance(0.4))) H.addBeam('beam', tA, tB, 0.12, 0.1, {});
  }

  // ---- veranda, rails, columns, tier roof, stairs ----
  let doorOut: [number, number] = toW(doorU, d / 2 + 1.5);
  let stairTop: [number, number] = toW(doorU, d / 2 + 0.5);
  const addRail = (lx0: number, lz0: number, lx1: number, lz1: number, ly = 0, gapU: [number, number] | null = null) => {
    const L = Math.hypot(lx1 - lx0, lz1 - lz0);
    const nb = Math.max(1, Math.round(L / 1.6));
    const dirx = (lx1 - lx0) / L,
      dirz = (lz1 - lz0) / L;
    const gx = gapU ? gapU : [1e9, 1e9];
    for (let i = 0; i <= nb; i++) {
      const t = (i / nb) * L;
      const px = lx0 + dirx * t,
        pz = lz0 + dirz * t;
      if (px > gx[0] && px < gx[1] && gapU) continue;
      if (dec > 0.4 && rng.chance(dec * 0.2)) continue;
      H.addPole('bamboo_pole', V(px, ly - 0.2, pz), V(px, ly + 1.0, pz), 0.04, 0.035, 6, {});
    }
    for (let i = 0; i < nb; i++) {
      const t0 = (i / nb) * L,
        t1 = ((i + 1) / nb) * L;
      const mx = lx0 + dirx * (t0 + t1) / 2;
      if (gapU && mx > gx[0] && mx < gx[1]) continue;
      if (dec > 0.4 && rng.chance(dec * 0.3)) continue;
      for (const hh of [1.0, 0.55]) H.addBeam('beam', V(lx0 + dirx * t0, ly + hh, lz0 + dirz * t0), V(lx0 + dirx * t1, ly + hh, lz0 + dirz * t1), 0.05, 0.05, {});
      const cx = lx0 + dirx * (t0 + t1) / 2,
        cz = lz0 + dirz * (t0 + t1) / 2;
      col(cx, cz, Math.abs(dirx) * (t1 - t0) / 2 + 0.06, Math.abs(dirz) * (t1 - t0) / 2 + 0.06, ly, ly + 1.05);
    }
  };
  const vw = w + 0.5;
  // stair flights get longer as they get taller: solve the drop against the terrain at the real foot of the stairs
  const stairPlan = (sx: number, sz: number, dx: number, dz: number) => {
    let drop = py - Math.max(T.h(sx + dx * 1.5, sz + dz * 1.5), -0.5);
    let foot = 0;
    for (let i = 0; i < 5; i++) {
      const L = 0.27 * Math.max(2, Math.ceil(drop / 0.21));
      foot = T.h(sx + dx * L, sz + dz * L);
      drop = py - Math.max(foot, -0.5);
    }
    return { drop, foot };
  };
  if (vd > 0.5) {
    const [vcx, vcz] = toW(0, d / 2 + vd / 2);
    platform(ctx, rng, vcx, vcz, py, vw, vd, rotY - Math.PI / 2, { decay: dec, rails: 0, posts: true });
    const stairW = 1.1;
    const front = d / 2 + vd - 0.05;
    // pick the stair route (front / left / right) whose foot lands on ground a land-walker can actually reach
    let stairSide = spec.stairSide;
    {
      const order = [spec.stairSide, 0, 1, -1].filter((v, i, a) => a.indexOf(v) === i);
      let best = -99;
      for (const sd of order) {
        let foot: number;
        if (sd === 0) {
          const [wx, wz] = toW(doorU, front);
          foot = stairPlan(wx, wz, sR, cR).foot;
        } else {
          const [wx, wz] = toW(sd * (vw / 2 + 0.05), d / 2 + vd / 2);
          foot = stairPlan(wx, wz, sd * cR, -sd * sR).foot;
        }
        if (foot >= -0.45) {
          stairSide = sd;
          best = 99;
          break;
        }
        if (foot > best) {
          best = foot;
          stairSide = sd;
        }
      }
    }
    const gap: [number, number] | null = stairSide === 0 ? [doorU - stairW / 2 - 0.1, doorU + stairW / 2 + 0.1] : null;
    if (spec.fullRails || vd > 1.0) {
      addRail(-vw / 2, front, vw / 2, front, 0, gap);
      if (stairSide !== -1) addRail(-vw / 2, d / 2, -vw / 2, front, 0);
      if (stairSide !== 1) addRail(vw / 2, d / 2, vw / 2, front, 0);
    }
    // columns holding the tier roof
    if (spec.tier) {
      const tierRise = 0.55,
        lowY = wallH - 0.7;
      const tspan = vd + 0.7;
      const tm = new THREE.Matrix4().makeTranslation(0, wallH - 0.15 - tierRise, d / 2 + tspan / 2 - 0.2);
      roof(H, rng, { m: tm, len: vw + 1.2, span: tspan, rise: tierRise, thick: spec.roofMat === 'tin' ? 0.05 : 0.22, type: 'shed', mat: spec.roofMat, under, curl: 0.15, pw: 1.0, flareX: 0, hipRun: 1, holes: dec > 0.5 ? 3 : 0, moss: 0.5 + dec * 0.5, noise: spec.roofMat === 'tin' ? 0.01 : 0.08, seed: spec.id + 5 });
      const nc = Math.max(2, Math.round(vw / 3.2) + 1);
      for (let i = 0; i < nc; i++) {
        const lx = -vw / 2 + 0.15 + ((vw - 0.3) * i) / (nc - 1);
        const lz = front + 0.15;
        if (stairSide === 0 && Math.abs(lx - doorU) < 0.8) continue;
        const top = lowY + 0.08;
        if (spec.bambooPosts) H.addPole('bamboo_pole', V(lx, -0.1, lz), V(lx, top, lz), 0.075, 0.07, 8, {});
        else H.addPole('beam', V(lx, -0.1, lz), V(lx, top, lz), 0.1, 0.09, 8, { c0: C(0.75, 0.75, 0.65) });
        const [wx, wz] = toW(lx, lz);
        ctx.physics.addCircle(wx, wz, 0.12, py - 0.1, py + top);
      }
      H.addBeam('beam', V(-vw / 2 - 0.3, lowY + 0.1, front + 0.15), V(vw / 2 + 0.3, lowY + 0.1, front + 0.15), 0.14, 0.12, {});
    }
    // stairs down to the ground
    if (stairSide === 0) {
      const sx = doorU,
        sz = front;
      const [wx, wz] = toW(sx, sz);
      const drop = stairPlan(wx, wz, sR, cR).drop;
      stairTop = [wx - sR * 0.5, wz - cR * 0.5];
      if (drop > 0.35) {
        const e = stairs(ctx, rng, wx, wz, py, rotY - Math.PI / 2, drop, stairW, { decay: dec });
        doorOut = [e.x + sR * 1.2, e.z + cR * 1.2];
      } else doorOut = [wx + sR * 1.6, wz + cR * 1.6];
    } else {
      const sg = stairSide;
      const sx = sg * (vw / 2 + 0.05),
        sz = d / 2 + vd / 2;
      const [wx, wz] = toW(sx, sz);
      const dirW: [number, number] = [sg * cR, -sg * sR];
      const drop = stairPlan(wx, wz, dirW[0], dirW[1]).drop;
      stairTop = [wx - dirW[0] * 0.5, wz - dirW[1] * 0.5];
      if (drop > 0.35) {
        const e = stairs(ctx, rng, wx, wz, py, rotY + (sg > 0 ? 0 : Math.PI), drop, 1.1, { decay: dec });
        doorOut = [e.x + dirW[0] * 1.2, e.z + dirW[1] * 1.2];
      } else doorOut = [wx + dirW[0] * 1.6, wz + dirW[1] * 1.6];
    }
  } else {
    // small front stoop + steps
    const [wx, wz] = toW(doorU, d / 2 + 0.2);
    const drop = stairPlan(wx, wz, sR, cR).drop;
    stairTop = [wx - sR * 0.5, wz - cR * 0.5];
    if (drop > 0.3) {
      const e = stairs(ctx, rng, wx, wz, py, rotY - Math.PI / 2, drop, 1.0, { decay: dec, rails: drop > 1.2 });
      doorOut = [e.x + sR * 1.2, e.z + cR * 1.2];
    } else doorOut = [wx + sR * 1.6, wz + cR * 1.6];
  }
  // side platform (wraps the long side)
  if (spec.sidePlatform) {
    const sg = rng.sign();
    const [scx, scz] = toW(sg * (w / 2 + 0.9), -0.3);
    platform(ctx, rng, scx, scz, py, 1.8, d * 0.75, rotY - Math.PI / 2, { decay: dec });
    addRail(sg * (w / 2 + 1.8), -d * 0.375 - 0.3, sg * (w / 2 + 1.8), d * 0.375 - 0.3, 0);
    addRail(sg * (w / 2), -d * 0.375 - 0.3, sg * (w / 2 + 1.8), -d * 0.375 - 0.3, 0);
    addRail(sg * (w / 2), d * 0.375 - 0.3, sg * (w / 2 + 1.8), d * 0.375 - 0.3, 0);
  }

  /* ----------------------------- interior ----------------------------- */
  const searchables: { lx: number; lz: number; ly: number; kind: string; label: string; r: number }[] = [];
  const edgesX = [-w / 2, ...partX, w / 2];
  const lanternRoom = rng.int(0, rooms - 1);
  for (let ri = 0; ri < rooms; ri++) {
    const x0 = edgesX[ri] + 0.35,
      x1 = edgesX[ri + 1] - 0.35;
    const cx = (x0 + x1) / 2;
    const rw = x1 - x0;
    const kitchen = ri === rooms - 1 && rooms > 1 ? true : rooms === 1 && rng.chance(0.5);
    // sleeping mat + pillow
    if (!kitchen || rooms === 1) {
      const mz = -d / 2 + 1.0;
      D.addBox('cloth_cream', 1.8, 0.035, 0.75, new THREE.Matrix4().makeTranslation(cx - 0.2, 0.02, mz).multiply(new THREE.Matrix4().makeRotationY(rng.range(-0.1, 0.1))), { uvs: 0.7 });
      D.addBox(rng.pick(['cloth_red', 'cloth_blue']), 0.45, 0.12, 0.3, new THREE.Matrix4().makeTranslation(cx - 1.0, 0.1, mz), {});
    }
    // low table
    if (rw > 2.2 && rng.chance(0.8)) {
      const tx = cx + rng.range(-0.3, 0.3),
        tz = rng.range(-0.4, 0.8);
      D.addBox('wood_mid', 0.9, 0.05, 0.6, new THREE.Matrix4().makeTranslation(tx, 0.4, tz), {});
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) D.addBox('beam', 0.06, 0.38, 0.06, new THREE.Matrix4().makeTranslation(tx + sx * 0.4, 0.2, tz + sz * 0.25), {});
      addJar(D, tx - 0.2, 0.425, tz, 0.35, rng);
      if (rng.chance(0.5)) addBasket(D, tx + 0.2, 0.425, tz + 0.05, 0.6, rng);
    }
    // chest (searchable)
    if (rng.chance(0.65)) {
      const chx = rng.chance(0.5) ? x0 + 0.5 : x1 - 0.5,
        chz = -d / 2 + 0.55;
      const m = new THREE.Matrix4().makeTranslation(chx, 0.2, chz);
      D.addBox('wood_dark', 0.9, 0.38, 0.5, m, {});
      D.addBox('wood_dark', 0.92, 0.1, 0.52, new THREE.Matrix4().makeTranslation(chx, 0.43, chz), {});
      for (const bx of [-0.3, 0.3]) D.addBox('iron', 0.06, 0.5, 0.54, new THREE.Matrix4().makeTranslation(chx + bx, 0.25, chz), { c0: C(0.18, 0.15, 0.12) });
      searchables.push({ lx: chx, lz: chz, ly: 0.4, kind: 'chest', label: 'Old chest', r: 1.5 });
    }
    // cupboard against the back wall
    if (rng.chance(0.5) && rw > 2) {
      const cxp = cx + rng.range(-0.5, 0.5),
        czp = -d / 2 + 0.3;
      D.addBox('wood_mid', 1.0, 1.5, 0.45, new THREE.Matrix4().makeTranslation(cxp, 0.75, czp), { c0: C(0.7, 0.7, 0.6) });
      D.addBox('beam', 0.02, 1.4, 0.02, new THREE.Matrix4().makeTranslation(cxp, 0.75, czp + 0.235), {});
      D.addBox('wood_dark', 1.1, 0.06, 0.5, new THREE.Matrix4().makeTranslation(cxp, 1.53, czp), {});
      searchables.push({ lx: cxp, lz: czp + 0.4, ly: 0.8, kind: 'cupboard', label: 'Cupboard', r: 1.4 });
    }
    // loose floorboard (searchable)
    if (rng.chance(0.55)) {
      const fx = rng.range(x0 + 0.5, x1 - 0.5),
        fz = rng.range(-d / 2 + 1.5, d / 2 - 0.8);
      D.addBox('wood_gray', 0.9, 0.03, 0.22, new THREE.Matrix4().makeTranslation(fx, 0.02, fz).multiply(new THREE.Matrix4().makeRotationZ(0.07)), { c0: C(0.6, 0.6, 0.55) });
      D.addBox('wood_dark', 1.0, 0.01, 0.06, new THREE.Matrix4().makeTranslation(fx, 0.005, fz + 0.15), { c0: C(0.1, 0.1, 0.1), c1: C(0.1, 0.1, 0.1) });
      searchables.push({ lx: fx, lz: fz, ly: 0.05, kind: 'floorboard', label: 'Loose floorboard', r: 1.3 });
    }
    // shelf with jars along a side partition / back wall
    if (rng.chance(0.7)) {
      const sx = rng.range(x0 + 0.8, x1 - 0.8);
      D.addBox('wood_mid', 1.4, 0.04, 0.3, new THREE.Matrix4().makeTranslation(sx, 1.3, -d / 2 + 0.2), {});
      D.addBox('wood_mid', 1.4, 0.04, 0.3, new THREE.Matrix4().makeTranslation(sx, 0.85, -d / 2 + 0.2), {});
      for (let k = 0; k < 4; k++) addJar(D, sx - 0.5 + k * 0.33, 1.32, -d / 2 + 0.2, 0.28 + rng.next() * 0.1, rng);
      for (let k = 0; k < 3; k++) if (rng.chance(0.7)) addBasket(D, sx - 0.4 + k * 0.4, 0.87, -d / 2 + 0.2, 0.5, rng);
    }
    // hearth in the kitchen
    if (kitchen) {
      const hx = x1 - 0.8,
        hz = -d / 2 + 0.9;
      D.addBox('rock', 1.1, 0.14, 1.1, new THREE.Matrix4().makeTranslation(hx, 0.07, hz), {});
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        D.addBox('rock', 0.2, 0.2, 0.2, new THREE.Matrix4().makeTranslation(hx + Math.cos(a) * 0.32, 0.22, hz + Math.sin(a) * 0.32).multiply(new THREE.Matrix4().makeRotationY(a)), { c0: C(0.6, 0.55, 0.5) });
      }
      D.addBox('iron', 0.4, 0.22, 0.4, new THREE.Matrix4().makeTranslation(hx, 0.35, hz), { c0: C(0.12, 0.1, 0.09) });
      for (let k = 0; k < 3; k++) addBarrel(D, x0 + 0.5 + k * 0.1, 0, d / 2 - 0.6 - k * 0.7, 0.8, rng);
      searchables.push({ lx: x0 + 0.6, lz: d / 2 - 1.0, ly: 0.7, kind: 'barrel', label: 'Water barrel', r: 1.4 });
    }
    // crate stack
    if (rng.chance(0.6)) {
      const kx = rng.range(x0 + 0.5, x1 - 0.5),
        kz = d / 2 - 0.55;
      addCrate(D, kx, 0, kz, 0.6, rng.range(-0.3, 0.3), rng);
      if (rng.chance(0.5)) addCrate(D, kx, 0.6, kz, 0.45, rng.range(-0.5, 0.5), rng, true);
      searchables.push({ lx: kx, lz: kz, ly: 0.4, kind: 'crate', label: 'Wooden crate', r: 1.3 });
    }
    // hanging lantern
    if (ri === lanternRoom) {
      const lx = cx,
        lz = 0.2;
      D.addBeam('rope', V(lx, rafterY - 0.05, lz), V(lx, rafterY - 0.8, lz), 0.015, 0.015, { c0: C(0.5, 0.4, 0.25) });
      addLantern(D, lx, rafterY - 1.1, lz, 1);
      if (!abandoned || rng.chance(0.3)) {
        const [lwx, lwz] = toW(lx, lz);
        ctx.lanterns.push(V(lwx, py + rafterY - 0.9, lwz));
      }
    }
  }

  // register searchables (world coords)
  for (const s of searchables) {
    const [wx, wz] = toW(s.lx, s.lz);
    ctx.searchables.push({ id: ctx.nextId(), pos: V(wx, py + s.ly, wz), radius: s.r, kind: s.kind, label: s.label, treasure: false, loot: '', searched: false, houseId: spec.id });
  }

  /* ----------------------------- exterior details ----------------------------- */
  const front = d / 2 + (vd > 0 ? vd : 0.2);
  const dropS = (lx: number, lz: number) => gy(lx, lz);
  // laundry / nets / banners on the veranda
  if (vd > 1.0) {
    if (rng.chance(0.55)) addNet(D, rng.range(-w / 3, w / 3), 1.3, front + 0.02, rng.range(1.2, 2.2), rng.range(0.6, 1.1), 0, rng);
    if (rng.chance(0.4)) addLaundry(D, -vw / 2 + 0.3, front - 0.2, vw / 2 - 0.3, front - 0.2, wallH - 1.0, rng);
    for (let k = 0; k < rng.int(1, 3); k++) {
      const jx = rng.pick([-1, 1]) * rng.range(w / 2 - 1.8, w / 2 - 0.4);
      if (rng.chance(0.5)) addBarrel(D, jx, 0, d / 2 + rng.range(0.5, vd - 0.4), 0.9, rng);
      else addJar(D, jx, 0, d / 2 + rng.range(0.5, vd - 0.4), 0.9, rng);
    }
    if (rng.chance(0.6)) addLantern(D, doorU + 1.0, wallH - 1.0, front, 1);
    if (rng.chance(0.4) && !abandoned) addCloth(D, rng.pick(['cloth_red', 'cloth_ochre']), -vw / 2 + 0.5, wallH - 0.7, front + 0.1, 0.4, 1.3, 0);
  } else {
    if (rng.chance(0.6)) addBarrel(D, doorU + 1.2, 0, d / 2 + 0.35, 0.9, rng);
    if (rng.chance(0.4)) addJar(D, doorU - 1.2, 0, d / 2 + 0.3, 0.9, rng);
  }
  // ground-level props around the house
  const gp = (lx: number, lz: number) => {
    const [wx, wz] = toW(lx, lz);
    return { wx, wz, h: T.h(wx, wz) - py };
  };
  for (let k = 0; k < rng.int(2, 5); k++) {
    const side = rng.pick([-1, 1]);
    const lx = side * (w / 2 + rng.range(0.7, 2.5)),
      lz = rng.range(-d / 2, d / 2 + vd);
    const g = gp(lx, lz);
    if (g.h > -0.1 || g.h < -3.2 || T.depthAt(g.wx, g.wz) > -0.1) continue;
    const t = rng.int(0, 4);
    if (t === 0) addBarrel(D, lx, g.h, lz, 1, rng);
    else if (t === 1) addCrate(D, lx, g.h, lz, rng.range(0.5, 0.8), rng.next() * 6, rng);
    else if (t === 2) { addJar(D, lx, g.h, lz, 1.1, rng); addJar(D, lx + 0.5, g.h, lz + 0.2, 0.8, rng); }
    else if (t === 3) addWoodpile(D, lx, g.h, lz, rng.next() * 3, rng);
    else addBasket(D, lx, g.h, lz, 1, rng);
    ctx.physics.addCircle(g.wx, g.wz, 0.4, py + g.h, py + g.h + 0.8);
  }
  // bamboo fence on one side for ground huts
  if (spec.fy < 1.0 && rng.chance(0.6)) {
    const a = gp(-w / 2 - 1.5, -d / 2 - 1.5),
      b = gp(-w / 2 - 1.5, d / 2 + 1.5);
    addBambooFence(D, (px, pz) => T.h(px, pz) - py, a.wx, a.wz, b.wx, b.wz, rng);
  }
  // boat moored under a stilted house
  if (spec.boatUnder || (spec.fy > 2.3 && rng.chance(0.35))) {
    const [bx, bz] = toW(0, 0);
    if (T.depthAt(bx, bz) > 0.8 && T.depthAt(...toW(w * 0.35, 0)) > 0.6) ctx.boatSlots.push({ x: bx, z: bz, angle: rotY + (rng.chance(0.5) ? 0 : Math.PI), kind: 'sampan', tied: true });
  }
  // fallen / broken boards for decayed houses
  if (dec > 0.45) {
    for (let k = 0; k < Math.round(dec * 5); k++) {
      const lx = rng.range(-w / 2, w / 2),
        lz = rng.range(-d / 2, d / 2);
      const m = new THREE.Matrix4().makeTranslation(lx, 0.05, lz).multiply(new THREE.Matrix4().makeRotationY(rng.next() * 3)).multiply(new THREE.Matrix4().makeRotationZ(rng.range(-0.15, 0.15)));
      D.addBox('wood_gray', rng.range(0.7, 1.6), 0.03, 0.18, m, {});
    }
    for (let k = 0; k < 3; k++) {
      const sx = rng.pick([-1, 1]) * (w / 2 + 0.25),
        lz = rng.range(-d / 2 + 0.4, d / 2 - 0.4);
      const g = gp(sx, lz);
      H.addBeam('wood_gray', V(sx, Math.max(g.h, -2), lz), V(sx + Math.sign(sx) * 0.9, 1.5, lz + rng.range(-0.3, 0.3)), 0.18, 0.03, {});
    }
  }

  // ---- vegetation growing on the structure ----
  const leaf = ctx.assets.atlas.rect(ATLAS.LEAF);
  const nVine = Math.round(spec.overgrown * (abandoned ? 70 : 28));
  const vtint = C(0.62, 0.85, 0.5);
  for (let k = 0; k < nVine; k++) {
    const face = rng.int(0, 3);
    const sz = rng.range(0.7, 1.5);
    let px: number, pz: number, nxv: number, nzv: number;
    if (face === 0) { px = rng.range(-w / 2, w / 2); pz = d / 2 + 0.1; nxv = 1; nzv = 0; }
    else if (face === 1) { px = rng.range(-w / 2, w / 2); pz = -d / 2 - 0.1; nxv = 1; nzv = 0; }
    else if (face === 2) { px = w / 2 + 0.1; pz = rng.range(-d / 2, d / 2); nxv = 0; nzv = 1; }
    else { px = -w / 2 - 0.1; pz = rng.range(-d / 2, d / 2); nxv = 0; nzv = 1; }
    const py2 = rng.range(0.2, wallH + 0.3) * (face > 1 ? 1 : 1);
    const tint = vtint.clone().multiplyScalar(rng.range(0.8, 1.15));
    card(Vn, 'leaf', V(px, py2, pz), V(nxv, 0, nzv), V(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize(), sz / 2, sz / 2, leaf, null, tint, [0.55, 1.0, 0, wallH], 0.4);
  }
  // roof-top leaf mats (trees overhanging / moss tufts)
  if (abandoned || spec.overgrown > 0.5) {
    for (let k = 0; k < Math.round(spec.overgrown * 8); k++) {
      const ux = rng.range(-len / 2, len / 2) * 0.8,
        uz = rng.range(-span / 2, span / 2) * 0.7;
      const [wx, wz] = ridgeX ? [ux, uz] : [uz, ux];
      const yy = y0 + hf(ridgeX ? ux : uz, ridgeX ? uz : ux) + 0.05;
      const sz = rng.range(1.2, 2.4);
      card(Vn, 'leaf', V(wx, yy + 0.1, wz), V(1, 0, 0), V(0, 0, 1), sz / 2, sz / 2, leaf, null, vtint.clone().multiplyScalar(rng.range(0.8, 1.1)), [0.8, 1, yy, yy + 1], 1);
    }
  }

  // footprint occupancy / AO
  const radius = Math.hypot(w, d + vd) / 2 + 1.5;
  const [fx, fz] = toW(0, vd / 2);
  ctx.occ.add(fx, fz, radius * 0.85);
  ctx.decals.addAO(fx, fz, radius * 1.15, 0.7);
  ctx.houseCentres.push({ x: fx, z: fz, r: radius, id: spec.id, kind: spec.kind, abandoned });
  if (abandoned) ctx.overgrowth.push({ x: fx, z: fz, r: radius + 4, s: spec.overgrown });
  void dropS;

  // ---- far-LOD proxy: a handful of boxes + the roof heightfield in just two draw calls ----
  const P = new GeoBatch(spec.seed + 3);
  const prng = new Rng(spec.seed + 9);
  const wc: Record<string, [number, number, number]> = { wood_dark: [0.3, 0.21, 0.14], wood_mid: [0.42, 0.3, 0.2], wood_gray: [0.45, 0.41, 0.36], bamboo_mat: [0.5, 0.4, 0.22] };
  const wcol = wc[matA] ?? wc.wood_mid;
  const wcolor = C(wcol[0], wcol[1], wcol[2]);
  P.addBox('proxy_wall', w, wallH, d, new THREE.Matrix4().makeTranslation(0, wallH / 2, 0), { c0: wcolor.clone().multiplyScalar(0.7), c1: wcolor });
  P.addBox('proxy_wall', w + 0.2, 0.18, d + 0.2, new THREE.Matrix4().makeTranslation(0, -0.09, 0), { c0: wcolor.clone().multiplyScalar(0.6), c1: wcolor.clone().multiplyScalar(0.8) });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const gg = gy(sx * (w / 2 - 0.25), sz * (d / 2 - 0.25)) - 0.4;
      if (gg < -0.5) P.addBox('proxy_wall', 0.28, -0.1 - gg, 0.28, new THREE.Matrix4().makeTranslation(sx * (w / 2 - 0.25), (gg - 0.1) / 2, sz * (d / 2 - 0.25)), { c0: C(0.12, 0.14, 0.08), c1: wcolor.clone().multiplyScalar(0.6) });
    }
  if (vd > 0.5) P.addBox('proxy_wall', vw, 0.12, vd, new THREE.Matrix4().makeTranslation(0, -0.06, d / 2 + vd / 2), { c0: wcolor.clone().multiplyScalar(0.7), c1: wcolor.clone().multiplyScalar(0.9) });
  const roofTints: Record<string, [number, number, number]> = { thatch: [0.62, 0.5, 0.28], thatch_dark: [0.38, 0.3, 0.2], thatch_grey: [0.5, 0.46, 0.34], shingle: [0.28, 0.2, 0.14], tin: [0.45, 0.3, 0.22] };
  const rt = roofTints[spec.roofMat] ?? roofTints.thatch;
  const rtint = C(rt[0], rt[1], rt[2]);
  roof(P, prng, { m: rm, len, span, rise: spec.rise, thick, type: spec.roofType === 'sweep' ? 'gable' : spec.roofType, mat: 'proxy_roof', under: 'proxy_roof', curl: spec.curl, pw: spec.pw, flareX: spec.roofType === 'sweep' ? 0.9 : 0, hipRun: Math.min(len, span) * 0.5, holes: 0, moss: 0.4 + dec * 0.5, noise: 0, seed: spec.id, tint: rtint });
  if (spec.tier && vd > 0.5) {
    const tm2 = new THREE.Matrix4().makeTranslation(0, wallH - 0.15 - 0.55, d / 2 + (vd + 0.7) / 2 - 0.2);
    roof(P, prng, { m: tm2, len: vw + 1.2, span: vd + 0.7, rise: 0.55, thick: 0.15, type: 'shed', mat: 'proxy_roof', under: 'proxy_roof', curl: 0, pw: 1, flareX: 0, hipRun: 1, holes: 0, moss: 0.3, noise: 0, seed: spec.id + 5, tint: rtint });
  }

  // ---- assemble ----
  const group = new THREE.Group();
  group.name = `house_${spec.id}_${spec.kind}`;
  group.position.set(x, py, z);
  group.rotation.y = rotY;
  const full = new THREE.Group();
  full.add(H.toGroup(ctx.M, { cast: true, receive: true }));
  full.add(Vn.toGroup(ctx.M, { cast: false, receive: true }));
  const detail = D.toGroup(ctx.M, { cast: false, receive: true, name: 'detail' });
  full.add(detail);
  const proxy = P.toGroup(ctx.M, { cast: false, receive: true, name: 'proxy' });
  proxy.visible = false;
  group.add(full, proxy);
  group.userData = { cx: fx, cz: fz };
  return { group, detail, full, proxy, x: fx, z: fz, radius, doorOut, doorFront: toW(doorU, d / 2 + 0.7), doorInside: toW(doorU, d / 2 - 1.4), stairTop, py, id: spec.id, kind: spec.kind, abandoned };
}
