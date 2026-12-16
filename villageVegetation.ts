import * as THREE from 'three';
import { GeoBatch } from './batch';
import { ChunkedInstancer, type LodDef } from './villageInstancing';
import { ATLAS, type Atlas } from './villageTextures';
import { Rng, TAU, fbm } from './util';
import type { Assets } from './materials';
import type { PlantVariant } from './plants';

/** the world's own pine / fir models, shared with the village so both use identical trees */
let worldVariants: PlantVariant[] = [];
export function setWorldVariants(v: PlantVariant[]) {
  worldVariants = v;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type Rect = ReturnType<Atlas['rect']>;

/* ---------------------------- primitives ---------------------------- */

/** Single alpha card with volumetric (centre-based) normals. */
export function card(
  b: GeoBatch,
  key: string,
  c: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  hw: number,
  hh: number,
  r: Rect,
  center: THREE.Vector3 | null,
  tint: THREE.Color,
  ao: [number, number, number, number], // aoLow, aoHigh, yLow, yHigh
  nb = 0.35
) {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [];
  const nFace = new THREE.Vector3().crossVectors(right, up).normalize();
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const p = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (const [sx, sy] of corners) {
    p.copy(c).addScaledVector(right, sx * hw).addScaledVector(up, sy * hh);
    pos.push(p.x, p.y, p.z);
    if (center) n.subVectors(p, center).normalize();
    else n.copy(nFace);
    n.multiplyScalar(1 - nb);
    n.y += nb;
    n.normalize();
    nor.push(n.x, n.y, n.z);
    uv.push(sx < 0 ? r.u0 : r.u1, sy < 0 ? r.v0 : r.v1);
    const t = Math.min(1, Math.max(0, (p.y - ao[2]) / Math.max(0.01, ao[3] - ao[2])));
    const k = ao[0] + (ao[1] - ao[0]) * t;
    col.push(tint.r * k, tint.g * k, tint.b * k);
  }
  b.addRaw(key, pos, nor, uv, col, [0, 1, 2, 0, 2, 3]);
}

/** Cluster of leaf cards forming a rounded canopy clump. */
function clump(
  b: GeoBatch,
  key: string,
  centre: THREE.Vector3,
  radius: number,
  n: number,
  size: number,
  r: Rect,
  rng: Rng,
  tint: THREE.Color,
  yLow: number,
  yHigh: number,
  flat = 0.75
) {
  const right = V(),
    up = V(),
    nn = V(),
    c = V();
  for (let i = 0; i < n; i++) {
    // random point inside a flattened sphere
    const u = rng.next() * 2 - 1,
      th = rng.next() * TAU,
      rr = Math.cbrt(rng.next()) * radius;
    const s = Math.sqrt(1 - u * u);
    c.set(centre.x + s * Math.cos(th) * rr, centre.y + u * rr * flat, centre.z + s * Math.sin(th) * rr);
    nn.set(rng.next() * 2 - 1, rng.next() * 1.4 - 0.2, rng.next() * 2 - 1).normalize();
    right.crossVectors(nn, V(0, 1, 0));
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, nn).normalize();
    const sz = size * (0.75 + rng.next() * 0.5);
    const t = tint.clone().multiplyScalar(0.88 + rng.next() * 0.24);
    card(b, key, c, right, up, sz / 2, sz / 2, r, centre, t, [0.5, 1.08, yLow, yHigh]);
  }
}

/** Strip along a curve (palm fronds, fern leaves, paddle leaves). */
function strip(b: GeoBatch, key: string, pts: THREE.Vector3[], widths: number[], side: THREE.Vector3, r: Rect, tint: THREE.Color, fold = 0.18, ao: [number, number] = [0.6, 1.05]) {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  const t = V(),
    nrm = V(),
    sd = V();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    sd.copy(side).addScaledVector(t, -side.dot(t)).normalize();
    nrm.crossVectors(sd, t).normalize();
    if (nrm.y < 0) nrm.negate();
    nrm.multiplyScalar(0.6);
    nrm.y += 0.5;
    nrm.normalize();
    const f = i / (n - 1);
    const w = widths[i];
    for (const s of [-1, 0, 1]) {
      const p = pts[i].clone().addScaledVector(sd, s * w);
      p.y += Math.abs(s) * w * fold;
      pos.push(p.x, p.y, p.z);
      nor.push(nrm.x, nrm.y, nrm.z);
      uv.push(r.u0 + ((s + 1) / 2) * (r.u1 - r.u0), r.v0 + f * (r.v1 - r.v0));
      const k = ao[0] + (ao[1] - ao[0]) * f;
      col.push(tint.r * k, tint.g * k, tint.b * k);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 3;
    for (let s = 0; s < 2; s++) {
      idx.push(a + s, a + 3 + s, a + 1 + s, a + 1 + s, a + 3 + s, a + 4 + s);
    }
  }
  b.addRaw(key, pos, nor, uv, col, idx);
}

function frond(b: GeoBatch, key: string, origin: THREE.Vector3, az: number, el: number, L: number, w: number, droop: number, r: Rect, tint: THREE.Color, segs: number) {
  const dir = V(Math.cos(az), 0, Math.sin(az));
  const pts: THREE.Vector3[] = [],
    ws: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const s = i / segs;
    const p = origin.clone();
    p.addScaledVector(dir, L * s * Math.cos(el));
    p.y += L * s * Math.sin(el) - droop * L * s * s;
    pts.push(p);
    ws.push(w * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, s * 0.9 + 0.1))));
  }
  const side = V(-dir.z, 0, dir.x);
  strip(b, key, pts, ws, side, r, tint, 0.2);
}

/* ------------------------------ trees ------------------------------- */

export interface TreeGeo {
  parts: { geo: THREE.BufferGeometry; key: string }[];
}

function toParts(b: GeoBatch, trunkKey: string, leafKey: string) {
  const g = b.geometries();
  const parts: { geo: THREE.BufferGeometry; key: string }[] = [];
  const t = g.get(trunkKey),
    l = g.get(leafKey);
  if (t) parts.push({ geo: t, key: trunkKey });
  if (l) parts.push({ geo: l, key: leafKey });
  return parts;
}

const TINTS = {
  teak: [new THREE.Color(0.95, 1.02, 0.78), new THREE.Color(0.85, 1.0, 0.72), new THREE.Color(1.0, 1.02, 0.85)],
  broad: [new THREE.Color(0.72, 0.92, 0.62), new THREE.Color(0.85, 1.0, 0.7), new THREE.Color(0.62, 0.82, 0.56)],
};

function teakTree(seed: number, lod: number, atlas: Atlas) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const H = rng.range(15, 24),
    baseR = rng.range(0.5, 0.75);
  const seg = [9, 6, 4][lod];
  const n = [10, 6, 3][lod];
  const lean = V(rng.range(-1, 1), 0, rng.range(-1, 1)).multiplyScalar(0.05 * H);
  const pts: THREE.Vector3[] = [],
    rad: number[] = [];
  const trunkTop = H * 0.8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(V(lean.x * t * t + Math.sin(t * 5 + seed) * 0.25 * t, trunkTop * t, lean.z * t * t + Math.cos(t * 4 + seed) * 0.25 * t));
    rad.push(baseR * (1 - 0.72 * t) * (1 + 0.7 * Math.exp(-t * 14)));
  }
  b.addTube('bark_teak', pts, rad, seg, { bark: true });
  const leafR = atlas.rect(ATLAS.TEAK),
    leafR2 = atlas.rect(ATLAS.LEAF);
  const B = [6, 4, 0][lod];
  const clumps: { c: THREE.Vector3; r: number }[] = [];
  for (let i = 0; i < B; i++) {
    const t = rng.range(0.5, 0.92);
    const idx = Math.min(n, Math.round(t * n));
    const p0 = pts[idx];
    const az = (i / B) * TAU + rng.range(-0.4, 0.4);
    const len = rng.range(4, 8.5) * (1.1 - t * 0.4);
    const el = rng.range(0.25, 0.7);
    const bp: THREE.Vector3[] = [],
      br: number[] = [];
    for (let k = 0; k <= 3; k++) {
      const s = k / 3;
      bp.push(V(p0.x + Math.cos(az) * len * s, p0.y + Math.sin(el) * len * s + s * s * 1.2, p0.z + Math.sin(az) * len * s));
      br.push(Math.max(0.05, rad[idx] * 0.55 * (1 - s * 0.8)));
    }
    b.addTube('bark_teak', bp, br, Math.max(4, seg - 2), { bark: true });
    clumps.push({ c: bp[3].clone().add(V(0, 0.8, 0)), r: rng.range(2.6, 3.6) });
  }
  const top = pts[n];
  clumps.push({ c: V(top.x, top.y + 1.4, top.z), r: rng.range(3.0, 4.2) * (lod === 2 ? 1.6 : 1) });
  if (lod === 2) {
    for (let i = 0; i < 3; i++) clumps.push({ c: V(top.x + rng.range(-3, 3), top.y + rng.range(-0.5, 1.5), top.z + rng.range(-3, 3)), r: 3.2 });
  }
  const ncard = [11, 6, 5][lod],
    size = [4.2, 5.2, 6.4][lod];
  for (const c of clumps) {
    const tint = TINTS.teak[rng.int(0, 2)];
    clump(b, 'leaf', c.c, c.r, ncard, size, rng.chance(0.65) ? leafR : leafR2, rng, tint, c.c.y - c.r, c.c.y + c.r, 0.6);
  }
  return { parts: toParts(b, 'bark_teak', 'leaf'), baseR };
}


function palmTree(seed: number, lod: number, atlas: Atlas) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const H = rng.range(8.5, 15),
    r0 = rng.range(0.2, 0.3);
  const n = [10, 6, 3][lod],
    seg = [9, 6, 4][lod];
  const az = rng.next() * TAU;
  const bend = H * rng.range(0.1, 0.3);
  const dir = V(Math.cos(az), 0, Math.sin(az));
  const pts: THREE.Vector3[] = [],
    rad: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = bend * Math.pow(t, 1.7);
    pts.push(V(dir.x * off + Math.sin(t * 7 + seed) * 0.08, H * t, dir.z * off + Math.cos(t * 6 + seed) * 0.08));
    rad.push(r0 * (1 - 0.4 * t) * (1 + 0.55 * Math.exp(-t * 16)));
  }
  b.addTube('bark_palm', pts, rad, seg, { bark: true });
  const top = pts[n].clone();
  const fr = atlas.rect(ATLAS.FROND);
  const F = [15, 9, 6][lod];
  const segs = [7, 5, 3][lod];
  for (let i = 0; i < F; i++) {
    const old = i / F; // 0 = young/upright, 1 = old/drooping
    const el = 1.15 - old * 1.35 + rng.range(-0.1, 0.1);
    const tint = new THREE.Color(1, 1, 1).multiplyScalar(0.8 + rng.next() * 0.35);
    if (old > 0.8 && rng.chance(0.5)) tint.set(0.95, 0.82, 0.55);
    frond(b, 'frond', top.clone().add(V(0, 0.15, 0)), i * 2.399 + rng.range(-0.2, 0.2), el, rng.range(4.0, 5.3) * (lod === 2 ? 1.05 : 1), rng.range(0.9, 1.15), 0.55 + old * 1.4, fr, tint, segs);
  }
  // coconuts
  if (lod < 2 && rng.chance(0.75)) {
    const k = rng.int(3, 7);
    const ico = new THREE.IcosahedronGeometry(0.15, lod === 0 ? 1 : 0);
    for (let i = 0; i < k; i++) {
      const a = rng.next() * TAU;
      const m = new THREE.Matrix4().compose(V(top.x + Math.cos(a) * 0.3, top.y - 0.15 - rng.next() * 0.3, top.z + Math.sin(a) * 0.3), new THREE.Quaternion(), V(1, 1.15, 1));
      b.addGeo('bark_palm', ico, m, rng.chance(0.5) ? new THREE.Color(0.55, 0.62, 0.22) : new THREE.Color(0.5, 0.33, 0.14), 0.01);
    }
  }
  return { parts: toParts(b, 'bark_palm', 'frond'), baseR: r0 * 1.2 };
}

function broadTree(seed: number, lod: number, atlas: Atlas, banyan: boolean) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const H = banyan ? rng.range(11, 14) : rng.range(9, 16);
  const baseR = banyan ? rng.range(1.1, 1.5) : rng.range(0.45, 0.8);
  const seg = [10, 7, 4][lod];
  const trunkH = H * (banyan ? 0.42 : 0.5);
  const n = [6, 4, 2][lod];
  const pts: THREE.Vector3[] = [],
    rad: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(V(Math.sin(t * 3 + seed) * 0.35 * t, trunkH * t, Math.cos(t * 2.4 + seed) * 0.35 * t));
    rad.push(baseR * (1 - 0.45 * t) * (1 + (banyan ? 1.1 : 0.6) * Math.exp(-t * 9)));
  }
  b.addTube('bark_dark', pts, rad, seg, { bark: true });
  const r = atlas.rect(ATLAS.LEAF);
  const limbs = [banyan ? 7 : 4, banyan ? 5 : 3, 0][lod];
  const spread = banyan ? 9 : rng.range(4.5, 7);
  const cl: { c: THREE.Vector3; r: number }[] = [];
  const top = pts[n];
  for (let i = 0; i < limbs; i++) {
    const az = (i / limbs) * TAU + rng.range(-0.35, 0.35);
    const len = spread * rng.range(0.6, 1.0);
    const el = rng.range(0.15, 0.55);
    const bp: THREE.Vector3[] = [],
      br: number[] = [];
    for (let k = 0; k <= 4; k++) {
      const s = k / 4;
      bp.push(V(top.x + Math.cos(az) * len * s, top.y + Math.sin(el) * len * s * (1 - s * 0.3) + s * 1.2, top.z + Math.sin(az) * len * s));
      br.push(Math.max(0.07, baseR * 0.55 * (1 - s * 0.85)));
    }
    b.addTube('bark_dark', bp, br, Math.max(4, seg - 3), { bark: true });
    cl.push({ c: bp[4].clone().add(V(0, 0.9, 0)), r: (banyan ? 4.4 : 3.4) * rng.range(0.85, 1.15) });
    if (banyan && lod === 0 && rng.chance(0.8)) {
      // aerial roots hanging to the ground
      const rp = bp[3].clone();
      const rr: THREE.Vector3[] = [rp, V(rp.x + rng.range(-0.3, 0.3), rp.y * 0.5, rp.z + rng.range(-0.3, 0.3)), V(rp.x + rng.range(-0.4, 0.4), -0.3, rp.z + rng.range(-0.4, 0.4))];
      b.addTube('bark_dark', rr, [0.07, 0.1, 0.14], 5, { bark: true });
    }
  }
  cl.push({ c: V(top.x, top.y + (banyan ? 3 : 2.5), top.z), r: (banyan ? 6 : 4.2) * (lod === 2 ? 1.4 : 1) * rng.range(0.9, 1.1) });
  if (lod === 2) for (let i = 0; i < 3; i++) cl.push({ c: V(top.x + rng.range(-4, 4), top.y + rng.range(0, 3), top.z + rng.range(-4, 4)), r: 3.8 });
  const ncard = [14, 8, 6][lod],
    size = [4.2, 5.0, 6.2][lod] * (banyan ? 1.1 : 1);
  for (const c of cl) {
    const tint = TINTS.broad[rng.int(0, 2)];
    clump(b, 'leaf', c.c, c.r, ncard, size, r, rng, tint, c.c.y - c.r, c.c.y + c.r, 0.65);
  }
  return { parts: toParts(b, 'bark_dark', 'leaf'), baseR: baseR * (banyan ? 1.6 : 1.1) };
}

function smallTree(seed: number, lod: number, atlas: Atlas) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const H = rng.range(4, 7.5);
  const pts = [V(0, 0, 0), V(rng.range(-0.3, 0.3), H * 0.5, rng.range(-0.3, 0.3)), V(rng.range(-0.5, 0.5), H, rng.range(-0.5, 0.5))];
  b.addTube('bark_dark', pts, [0.16, 0.11, 0.05], [6, 5, 4][lod], { bark: true });
  const r = atlas.rect(ATLAS.LEAF);
  const cl = [V(pts[2].x, H + 0.6, pts[2].z)];
  if (lod < 2) for (let i = 0; i < 2; i++) cl.push(V(pts[1].x + rng.range(-1.6, 1.6), H * rng.range(0.6, 0.85), pts[1].z + rng.range(-1.6, 1.6)));
  for (const c of cl) clump(b, 'leaf', c, 1.9, [9, 6, 5][lod], 2.8, r, rng, TINTS.broad[rng.int(0, 2)], c.y - 1.9, c.y + 1.9, 0.7);
  return { parts: toParts(b, 'bark_dark', 'leaf'), baseR: 0.2 };
}

/* ------------------------- ground plants ---------------------------- */

function fernGeo(seed: number, lod: number, atlas: Atlas, big = false) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const r = atlas.rect(ATLAS.FERN);
  const F = [9, 6][lod];
  for (let i = 0; i < F; i++) {
    const tint = new THREE.Color(0.9, 1.0, 0.8).multiplyScalar(0.8 + rng.next() * 0.35);
    frond(b, 'plant', V(0, 0.05, 0), i * 2.399 + rng.range(-0.2, 0.2), rng.range(0.5, 1.1), (big ? 1.7 : 1.15) * rng.range(0.8, 1.15), (big ? 0.42 : 0.3), 0.35 + rng.next() * 0.5, r, tint, 4);
  }
  return b.geometries().get('plant')!;
}

function bushGeo(seed: number, lod: number, atlas: Atlas) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const r = atlas.rect(rng.chance(0.5) ? ATLAS.LEAF : ATLAS.TEAK);
  clump(b, 'plant', V(0, 0.75, 0), 0.85, [16, 9][lod], 1.15, r, rng, new THREE.Color(0.8, 1.0, 0.65), 0, 1.6, 0.75);
  return b.geometries().get('plant')!;
}

function paddleGeo(seed: number, atlas: Atlas) {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const r = atlas.rect(ATLAS.PADDLE);
  const N = rng.int(4, 6);
  for (let i = 0; i < N; i++) {
    const az = (i / N) * TAU + rng.range(-0.3, 0.3);
    const lean = rng.range(0.25, 0.65);
    const h = rng.range(1.0, 1.7);
    const dir = V(Math.cos(az), 0, Math.sin(az));
    const base = V(dir.x * 0.1, 0, dir.z * 0.1);
    const up = V(dir.x * Math.sin(lean), Math.cos(lean), dir.z * Math.sin(lean)).normalize();
    const right = V(-dir.z, 0, dir.x);
    const c = base.clone().addScaledVector(up, h / 2);
    card(b, 'plant', c, right, up, h * 0.32, h / 2, r, null, new THREE.Color(0.85, 1.0, 0.75).multiplyScalar(0.85 + rng.next() * 0.3), [0.6, 1.05, 0, h], 0.2);
  }
  return b.geometries().get('plant')!;
}

function crossedCards(seed: number, atlas: Atlas, cell: number, n: number, w: number, h: number, key = 'grass') {
  const rng = new Rng(seed);
  const b = new GeoBatch(seed);
  const r = atlas.rect(cell);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + rng.range(-0.15, 0.15);
    card(b, key, V(0, h / 2, 0), V(Math.cos(a), 0, Math.sin(a)), V(0, 1, 0), w / 2, h / 2, r, null, new THREE.Color(1, 1, 1).multiplyScalar(0.85 + rng.next() * 0.25), [0.6, 1.1, 0, h], 0.6);
  }
  return b.geometries().get(key)!;
}

function lilyGeo(atlas: Atlas) {
  const b = new GeoBatch(3);
  const r = atlas.rect(ATLAS.LILY);
  card(b, 'lily', V(0, 0.03, 0), V(1, 0, 0), V(0, 0, 1), 0.5, 0.5, r, null, new THREE.Color(1, 1, 1), [1, 1, 0, 1], 1);
  // fix: normals up (nFace may be down)
  const g = b.geometries().get('lily')!;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
  return g;
}

function rockGeo(seed: number, detail: number) {
  const rng = new Rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const colA = new THREE.Color(0.78, 0.76, 0.72),
    moss = new THREE.Color(0.38, 0.55, 0.22);
  const cols: number[] = [],
    uvs: number[] = [];
  const sx = rng.range(0.9, 1.4),
    sz = rng.range(0.8, 1.3),
    sy = rng.range(0.55, 0.85);
  // non-indexed so each triangle is flat-ish shaded
  const gg = g.toNonIndexed();
  const pp = gg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    v.fromBufferAttribute(pp, i);
    const d = 0.78 + fbm(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3, 3) * 0.55;
    v.multiplyScalar(d);
    v.x *= sx;
    v.y *= sy;
    v.z *= sz;
    pp.setXYZ(i, v.x, v.y, v.z);
  }
  gg.computeVertexNormals();
  const nn = gg.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const m = Math.max(0, nn.getY(i) - 0.25) * 1.4 * (0.5 + fbm(pp.getX(i) * 3, pp.getZ(i) * 3, 2));
    const c = colA.clone().lerp(moss, Math.min(1, m));
    cols.push(c.r, c.g, c.b);
    uvs.push(pp.getX(i) * 0.6 + pp.getY(i) * 0.3, pp.getZ(i) * 0.6 + pp.getY(i) * 0.3);
  }
  gg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  gg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  gg.computeBoundingSphere();
  void p;
  return gg;
}

/* ---------------------------- the kit ------------------------------- */

export interface Variant {
  inst: ChunkedInstancer;
  baseR: number;
}
export interface VegKit {
  teak: Variant[];
  palm: Variant[];
  broad: Variant[];
  banyan: Variant[];
  small: Variant[];
  fern: ChunkedInstancer[];
  bush: ChunkedInstancer[];
  paddle: ChunkedInstancer[];
  grass: { add: ChunkedInstancer['add'] };
  reed: ChunkedInstancer;
  lily: ChunkedInstancer;
  rock: ChunkedInstancer[];
  all: ChunkedInstancer[];
}

export function buildVegetationKit(assets: Assets): VegKit {
  const { M, atlas } = assets;
  const all: ChunkedInstancer[] = [];
  const reg = <T extends ChunkedInstancer>(i: T) => {
    all.push(i);
    return i;
  };

  const treeVariant = (fn: (seed: number, lod: number, atlas: Atlas) => { parts: { geo: THREE.BufferGeometry; key: string }[]; baseR: number }, seed: number, dist = [80, 200, 500]): Variant => {
    const lods: LodDef[] = [0, 1, 2].map((l) => {
      const r = fn(seed, l, atlas);
      return { parts: r.parts.map((p) => ({ geo: p.geo, mat: M[p.key] })), maxDist: dist[l], cast: l < 2 };
    });
    // LOD3: canopy only (trunks vanish into fog and the canopy hides them) -> half the draw calls far away
    lods[2].maxDist = dist[2] * 0.62;
    lods.push({ parts: lods[2].parts.filter((p) => p.mat === M.leaf || p.mat === M.frond), maxDist: dist[2], cast: false });
    const baseR = fn(seed, 2, atlas).baseR;
    return { inst: reg(new ChunkedInstancer(lods, 170, 'tree')), baseR };
  };

  // every village tree is one of the world's pine / fir models
  void teakTree, void palmTree, void broadTree, void smallTree, void treeVariant;
  const fromWorld = (pv: PlantVariant, chunk = 170, name = 'tree', baseR = 0.6): ChunkedInstancer & { baseR: number } => {
    const lods: LodDef[] = [];
    for (let l = 0; l < 3; l++) {
      const g = pv.geoms[l];
      if (!g || pv.ranges[l] <= 0) continue;
      const mats = l === 2 && pv.mats2 ? pv.mats2 : pv.mats;
      lods.push({ parts: [{ geo: g, mat: (mats.length === 1 ? mats[0] : mats) as any }], maxDist: pv.ranges[l], cast: pv.cast[l] });
    }
    return Object.assign(reg(new ChunkedInstancer(lods, chunk, name)), { baseR });
  };
  const grp = (g: string) => worldVariants.filter((v) => v.group === g);
  const wp = grp('Pines').map((v) => fromWorld(v)).map((inst) => ({ inst, baseR: inst.baseR }));
  const mk = (idx: number[]) => idx.map((i) => wp[i % wp.length]);
  const teak = mk([0, 1]);
  const palm = mk([2, 4]);
  const broad = mk([3, 1, 0]);
  const banyan = mk([1]);
  const small = mk([5]);

  const ground = (geos: THREE.BufferGeometry[], mats: THREE.Material[], dist: number[], chunk: number, cast = false) =>
    reg(
      new ChunkedInstancer(
        geos.map((g, i) => ({ parts: [{ geo: g, mat: mats[i] }], maxDist: dist[i], cast: cast && i === 0 })),
        chunk,
        'plant'
      )
    );

  const fern = [11, 12, 13].map((s, i) => ground([fernGeo(s, 0, atlas, i === 2), fernGeo(s, 1, atlas, i === 2)], [M.plant, M.plant], [55, 120], 60));
  const bush = [21, 22].map((s) => ground([bushGeo(s, 0, atlas), bushGeo(s, 1, atlas)], [M.plant, M.plant], [90, 200], 80, true));
  const paddle = [31, 32].map((s) => ground([paddleGeo(s, atlas)], [M.plant], [120], 60));
  const grass = ground([crossedCards(41, atlas, ATLAS.GRASS, 3, 0.9, 0.75)], [M.grass], [58], 50);
  const reed = ground([crossedCards(42, atlas, ATLAS.REED, 3, 1.2, 2.3, 'reed')], [M.plant], [150], 60);
  const lily = reg(new ChunkedInstancer([{ parts: [{ geo: lilyGeo(atlas), mat: M.lily }], maxDist: 190, cast: false }], 80, 'lily'));
  const rock = [71, 72, 73].map((s) =>
    reg(
      new ChunkedInstancer(
        [
          { parts: [{ geo: rockGeo(s, 2), mat: M.rock }], maxDist: 110, cast: true },
          { parts: [{ geo: rockGeo(s, 1), mat: M.rock }], maxDist: 320, cast: false },
        ],
        100,
        'rock'
      )
    )
  );
  // ground cover: the world's own bushes, ferns, grass tufts and wildflowers
  const wFern = grp('Ferns').map((v) => fromWorld(v, 60, 'plant'));
  const wBush = grp('Bushes').map((v) => fromWorld(v, 80, 'plant'));
  const wGrass = [...grp('Grass'), ...grp('Grass'), ...grp('Flowers')].map((v) => fromWorld(v, 50, 'plant'));
  const gp = (list: ChunkedInstancer[]) => list;
  const grassPool = {
    add(m: THREE.Matrix4, c?: THREE.Color) {
      wGrass[(Math.random() * wGrass.length) | 0].add(m, c);
    },
  };
  return {
    teak, palm, broad, banyan, small,
    fern: wFern.length ? gp(wFern) : fern,
    bush: wBush.length ? gp(wBush) : bush,
    paddle: wFern.length ? gp(wFern) : paddle,
    grass: wGrass.length ? grassPool : grass,
    reed, lily, rock, all,
  };
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _mm = new THREE.Matrix4();
export function placeM(x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx, tiltX = 0, tiltZ = 0): THREE.Matrix4 {
  _e.set(tiltX, ry, tiltZ);
  _q.setFromEuler(_e);
  return _mm.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)).clone();
}