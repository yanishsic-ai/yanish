import * as THREE from 'three';
import type { GeoBatch } from './batch';
import type { Ctx } from './types';
import { Rng, clamp, lerp } from './util';
import { addBarrel, addCrate, addJar, addMooringPost, addRope, addCloth, addBasket, addLantern, addFishRack } from './props';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _bm = new THREE.Matrix4();
const _rq = new THREE.Quaternion();
const _re = new THREE.Euler();

export interface DeckOpts {
  decay?: number;
  breaks?: [number, number][];
  rails?: number; // bit 1 = +perp side, bit 2 = -perp side
  posts?: boolean;
  mat?: string;
  thick?: number;
  railH?: number;
  walk?: boolean;
  railColliders?: boolean;
}

const GROUND_MARGIN = 0.5;

function shade(rng: Rng, lo = 0.7, hi = 1.1) {
  const g = rng.range(lo, hi);
  return new THREE.Color(g, g * 0.985, g * 0.95);
}

/** One plank, oriented to the deck's local frame. */
function plank(b: GeoBatch, rng: Rng, key: string, cx: number, cy: number, cz: number, ux: number, uz: number, slope: number, across: number, depth: number, thick: number, wobble: number) {
  const zAx = V(ux, slope, uz).normalize();
  const xAx = V(-uz, 0, ux);
  const yAx = new THREE.Vector3().crossVectors(zAx, xAx).normalize();
  _bm.makeBasis(xAx, yAx, zAx);
  _bm.setPosition(cx, cy, cz);
  if (wobble > 0) {
    _re.set(rng.range(-wobble, wobble), rng.range(-wobble, wobble) * 0.5, rng.range(-wobble, wobble));
    _rq.setFromEuler(_re);
    _bm.multiply(new THREE.Matrix4().makeRotationFromQuaternion(_rq));
  }
  b.addBox(key, across, thick, depth, _bm, { c0: shade(rng, 0.55, 0.9), c1: shade(rng, 0.75, 1.1) });
}

/** A straight deck segment with individual planks, stringers, supporting posts and railings. */
export function deckSegment(ctx: Ctx, rng: Rng, A: [number, number, number], B: [number, number, number], width: number, o: DeckOpts = {}) {
  const [ax, az, ay] = A,
    [bx, bz, by] = B;
  const dx = bx - ax,
    dz = bz - az;
  const L = Math.hypot(dx, dz);
  if (L < 0.25) return;
  const b = ctx.structures.at((ax + bx) / 2, (az + bz) / 2);
  const ux = dx / L,
    uz = dz / L;
  const px = -uz,
    pz = ux;
  const slope = (by - ay) / L;
  const thick = o.thick ?? 0.055;
  const decay = o.decay ?? 0;
  const yAt = (t: number) => ay + slope * t;
  const inBreak = (t: number) => (o.breaks ?? []).some(([a, c]) => t / L >= a && t / L <= c);
  const matKeys = o.mat ? [o.mat] : decay > 0.5 ? ['wood_gray', 'wood_floor', 'wood_gray', 'wood_dark'] : ['wood_floor', 'wood_floor', 'wood_mid', 'wood_gray'];

  // planks
  let t = 0.02;
  while (t < L - 0.05) {
    const w = rng.range(0.17, 0.26);
    const tc = t + w / 2;
    t += w + rng.range(0.012, 0.04) + decay * rng.range(0, 0.03);
    if (inBreak(tc)) continue;
    if (decay > 0 && rng.chance(decay * 0.07)) continue;
    const across = width + rng.range(0, 0.12) - (decay > 0.3 && rng.chance(0.1) ? rng.range(0.2, 0.7) : 0);
    const off = rng.range(-0.03, 0.03);
    const y = yAt(tc);
    plank(b, rng, rng.pick(matKeys), ax + ux * tc + px * off, y - thick / 2 + rng.range(-0.008, 0.008) + (decay > 0.3 && rng.chance(0.08) ? 0.04 : 0), az + uz * tc + pz * off, ux, uz, slope, across, w, thick, 0.004 + decay * 0.03);
  }

  // stringers
  const so = Math.max(0.1, width / 2 - 0.14);
  const sides = width > 1.8 ? [-so, 0, so] : [-so, so];
  for (const s of sides) {
    const y0 = ay - thick - 0.08;
    b.addBeam('beam', V(ax + px * s, y0, az + pz * s), V(bx + px * s, by - thick - 0.08, bz + pz * s), 0.14, 0.09, { c0: new THREE.Color(0.7, 0.75, 0.6) });
  }

  // posts / bearers
  const rot = Math.atan2(-uz, ux);
  const stations: number[] = [];
  const nPost = Math.max(1, Math.round(L / 2.8));
  for (let i = 0; i <= nPost; i++) stations.push((i / nPost) * L);
  if (o.posts !== false) {
    const prev: { x: number; z: number; g: number; top: number }[] | null[] = [];
    const rows: { l: { x: number; z: number; g: number; top: number } | null; r: { x: number; z: number; g: number; top: number } | null }[] = [];
    for (const st of stations) {
      const row: { l: any; r: any } = { l: null, r: null };
      const top = yAt(st) - thick - 0.2;
      const ps = width > 2.4 ? [-so, so, 0] : [-so, so];
      ps.forEach((s, k) => {
        const x = ax + ux * st + px * s,
          z = az + uz * st + pz * s;
        const g = ctx.terrain.h(x, z);
        if (top - g < 0.14) return;
        if (decay > 0.4 && rng.chance(decay * 0.15)) return;
        const bot = g - GROUND_MARGIN;
        const r = rng.range(0.085, 0.125);
        const lean = decay * rng.range(-0.07, 0.07);
        b.addPole('beam', V(x, bot, z), V(x + lean, top + 0.25, z + lean * 0.6), r * 1.08, r, 7, { c0: new THREE.Color(0.28, 0.34, 0.2), c1: new THREE.Color(0.95, 0.92, 0.88) });
        ctx.physics.addCircle(x, z, r + 0.03, bot, top);
        if (k === 0) row.l = { x, z, g, top };
        if (k === 1) row.r = { x, z, g, top };
      });
      if (row.l && row.r) {
        b.addBeam('beam', V(row.l.x, top + 0.04, row.l.z), V(row.r.x, top + 0.04, row.r.z), 0.12, 0.1, {});
        const hh = top - Math.max(row.l.g, row.r.g);
        if (hh > 1.5 && rng.chance(0.7)) {
          // X-brace across the bent
          b.addBeam('bamboo_pole', V(row.l.x, row.l.g + 0.5, row.l.z), V(row.r.x, top - 0.25, row.r.z), 0.06, 0.05, {});
          b.addBeam('bamboo_pole', V(row.r.x, row.r.g + 0.5, row.r.z), V(row.l.x, top - 0.25, row.l.z), 0.06, 0.05, {});
        }
      }
      rows.push(row);
    }
    void prev;
    // longitudinal diagonal braces on tall bays
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i].l,
        c = rows[i + 1].l;
      if (a && c && a.top - a.g > 1.9 && rng.chance(0.55)) b.addBeam('bamboo_pole', V(a.x, a.g + 0.6, a.z), V(c.x, c.top - 0.3, c.z), 0.06, 0.05, {});
    }
  }

  // railings
  const rails = o.rails ?? 0;
  const railH = o.railH ?? 1.0;
  for (const [bit, sgn] of [
    [1, 1],
    [2, -1],
  ] as const) {
    if (!(rails & bit)) continue;
    const off = sgn * (width / 2 - 0.05);
    const nb = Math.max(1, Math.round(L / 2.1));
    for (let i = 0; i <= nb; i++) {
      const tt = (i / nb) * L;
      if (decay > 0.3 && rng.chance(decay * 0.25)) continue;
      const x = ax + ux * tt + px * off,
        z = az + uz * tt + pz * off,
        y = yAt(tt);
      b.addPole('bamboo_pole', V(x, y - 0.25, z), V(x, y + railH + rng.range(0, 0.06), z), 0.04, 0.036, 6, { c0: new THREE.Color(0.8, 0.8, 0.6) });
    }
    for (let i = 0; i < nb; i++) {
      const t0 = (i / nb) * L,
        t1 = ((i + 1) / nb) * L;
      if (decay > 0.3 && rng.chance(decay * 0.3)) continue;
      const mk = (hh: number) => b.addBeam('beam', V(ax + ux * t0 + px * off, yAt(t0) + hh, az + uz * t0 + pz * off), V(ax + ux * t1 + px * off, yAt(t1) + hh, az + uz * t1 + pz * off), 0.05, 0.05, {});
      mk(railH);
      mk(railH * 0.5);
      if (o.railColliders !== false) {
        const c = Math.hypot(t1 - t0, 0) / 2;
        ctx.physics.addBox(ax + ux * ((t0 + t1) / 2) + px * off, az + uz * ((t0 + t1) / 2) + pz * off, c, 0.07, rot, Math.min(yAt(t0), yAt(t1)), Math.max(yAt(t0), yAt(t1)) + railH);
      }
    }
  }

  // walkable surface (skip broken sections) + slab collider so nobody clips beneath low decks
  if (o.walk !== false) {
    ctx.physics.addBox((ax + bx) / 2, (az + bz) / 2, L / 2, width / 2, rot, Math.min(ay, by) - 0.4, Math.max(ay, by), 0.6);
    const seg = 2.5;
    const n = Math.ceil(L / seg);
    for (let i = 0; i < n; i++) {
      const t0 = i * seg,
        t1 = Math.min(L, (i + 1) * seg);
      if (inBreak((t0 + t1) / 2)) continue;
      ctx.physics.addRamp(ax + ux * t0, az + uz * t0, yAt(t0), ax + ux * t1, az + uz * t1, yAt(t1), width);
    }
  }
}

/** Polyline boardwalk. y(x,z) supplies the deck height per vertex. */
export function walkway(ctx: Ctx, rng: Rng, pts: [number, number][], yFn: (x: number, z: number) => number, width: number, o: DeckOpts = {}) {
  const ys = pts.map((p) => yFn(p[0], p[1]));
  for (let i = 0; i < pts.length - 1; i++) {
    deckSegment(ctx, rng, [pts[i][0], pts[i][1], ys[i]], [pts[i + 1][0], pts[i + 1][1], ys[i + 1]], width, o);
    if (i > 0) {
      // filler hub under the joint
      const b = ctx.structures.at(pts[i][0], pts[i][1]);
      b.addBox('beam', width * 0.9, 0.05, width * 0.9, new THREE.Matrix4().makeTranslation(pts[i][0], ys[i] - 0.09, pts[i][1]), {});
    }
  }
}

/** Platform = wide deck, defined by centre and size. */
export function platform(ctx: Ctx, rng: Rng, cx: number, cz: number, y: number, w: number, d: number, rotY: number, o: DeckOpts = {}) {
  const ux = Math.cos(rotY),
    uz = -Math.sin(rotY);
  deckSegment(ctx, rng, [cx - (ux * d) / 2, cz - (uz * d) / 2, y], [cx + (ux * d) / 2, cz + (uz * d) / 2, y], w, o);
}

/** Wooden stair flight descending along heading `ang` (world dir = (cos, 0, -sin)). */
export function stairs(ctx: Ctx, rng: Rng, x: number, z: number, topY: number, ang: number, drop: number, width: number, o: { rails?: boolean; decay?: number } = {}) {
  const dirx = Math.cos(ang),
    dirz = -Math.sin(ang);
  const px = -dirz,
    pz = dirx;
  const n = Math.max(2, Math.ceil(drop / 0.21));
  const rise = drop / n,
    run = 0.27;
  const b = ctx.structures.at(x, z);
  for (let i = 0; i < n; i++) {
    if ((o.decay ?? 0) > 0.4 && rng.chance(0.08)) continue;
    const d = run * (i + 0.5);
    const m = new THREE.Matrix4().makeRotationY(ang);
    m.setPosition(x + dirx * d, topY - rise * (i + 1) - 0.025, z + dirz * d);
    b.addBox('wood_floor', run + 0.03, 0.05, width, m, { c0: shade(rng, 0.6, 0.85), c1: shade(rng, 0.8, 1.05) });
    // riser
    const m2 = new THREE.Matrix4().makeRotationY(ang);
    m2.setPosition(x + dirx * (d - run / 2 + 0.01), topY - rise * (i + 1) + rise / 2 - 0.02, z + dirz * (d - run / 2 + 0.01));
    if (i > 0 && rng.chance(0.6)) b.addBox('wood_dark', 0.02, rise, width - 0.04, m2, {});
  }
  const ex = x + dirx * run * n,
    ez = z + dirz * run * n,
    ey = topY - drop;
  for (const s of [-1, 1]) {
    const off = s * (width / 2 - 0.04);
    b.addBeam('beam', V(x + px * off, topY - 0.1, z + pz * off), V(ex + px * off, ey - 0.1, ez + pz * off), 0.2, 0.05, { c0: new THREE.Color(0.7, 0.75, 0.6) });
  }
  // support post at the lower end and mid
  for (const f of [0.55, 1]) {
    const sx = x + dirx * run * n * f,
      sz = z + dirz * run * n * f,
      sy = topY - drop * f;
    const g = ctx.terrain.h(sx, sz);
    for (const s of [-1, 1]) {
      const off = s * (width / 2 - 0.04);
      if (sy - g > 0.3) {
        b.addPole('beam', V(sx + px * off, g - 0.4, sz + pz * off), V(sx + px * off, sy - 0.05, sz + pz * off), 0.07, 0.065, 6, { c0: new THREE.Color(0.3, 0.36, 0.22) });
        ctx.physics.addCircle(sx + px * off, sz + pz * off, 0.1, g - 0.4, sy);
      }
    }
  }
  if (o.rails !== false) {
    for (const s of [-1, 1]) {
      const off = s * (width / 2 + 0.02);
      const A = V(x + px * off, topY + 0.95, z + pz * off),
        B = V(ex + px * off, ey + 0.95, ez + pz * off);
      b.addBeam('beam', A, B, 0.05, 0.05, {});
      for (let k = 0; k <= 2; k++) {
        const f = k / 2;
        b.addPole('bamboo_pole', V(A.x + (B.x - A.x) * f, lerp(topY, ey, f) - 0.1, A.z + (B.z - A.z) * f), V(A.x + (B.x - A.x) * f, lerp(topY, ey, f) + 0.95, A.z + (B.z - A.z) * f), 0.035, 0.03, 5, {});
      }
      ctx.physics.addBox((A.x + B.x) / 2, (A.z + B.z) / 2, (n * run) / 2, 0.06, ang, ey, topY + 1);
    }
  }
  ctx.physics.addRamp(x - dirx * 0.3, z - dirz * 0.3, topY, ex, ez, ey, width);
  return { x: ex, z: ez, y: ey };
}

/** Pier / boat landing, extending from the bank at (x,z) out over the water. Registers boat mooring slots. */
export function dock(ctx: Ctx, rng: Rng, x: number, z: number, ang: number, length: number, width: number, o: { decay?: number; tEnd?: boolean; y?: number; boats?: number; props?: boolean } = {}) {
  const dirx = Math.cos(ang),
    dirz = -Math.sin(ang);
  const px = -dirz,
    pz = dirx;
  const y = o.y ?? 0.8;
  const decay = o.decay ?? 0;
  const bank = Math.max(ctx.terrain.h(x, z) + 0.12, y);
  const L1 = Math.min(2.6, length * 0.4);
  deckSegment(ctx, rng, [x, z, bank], [x + dirx * L1, z + dirz * L1, y], width, { decay, rails: 0 });
  const tx = x + dirx * length,
    tz = z + dirz * length;
  deckSegment(ctx, rng, [x + dirx * L1, z + dirz * L1, y], [tx, tz, y], width, { decay, rails: rng.chance(0.4) ? 3 : 0, breaks: decay > 0.5 && rng.chance(0.6) ? [[0.55, 0.7]] : [] });
  if (o.tEnd) {
    deckSegment(ctx, rng, [tx - px * 2.4, tz - pz * 2.4, y], [tx + px * 2.4, tz + pz * 2.4, y], 1.6, { decay });
  }
  const b = ctx.props.at(x, z);
  // mooring posts
  for (const f of [0.45, 0.8, 1.0]) {
    for (const s of [-1, 1]) {
      const mx = x + dirx * length * f + px * s * (width / 2 + 0.12),
        mz = z + dirz * length * f + pz * s * (width / 2 + 0.12);
      const g = ctx.terrain.h(mx, mz);
      if (rng.chance(0.75)) {
        addMooringPost(b, mx, g - 0.3, mz, y + 0.75 - g + 0.3, rng);
        ctx.physics.addCircle(mx, mz, 0.14, g - 0.3, y + 0.8);
      }
    }
  }
  // props at the landward end and tip
  if (o.props !== false) {
    const jx = x + dirx * (L1 + 0.8) + px * (width / 2 - 0.35),
      jz = z + dirz * (L1 + 0.8) + pz * (width / 2 - 0.35);
    const pick = rng.int(0, 4);
    if (pick === 0) addBarrel(b, jx, y, jz, 1, rng);
    else if (pick === 1) addCrate(b, jx, y, jz, rng.range(0.5, 0.7), rng.next() * 6, rng);
    else if (pick === 2) {
      addJar(b, jx, y, jz, 1, rng);
      addJar(b, jx + 0.4 * px, y, jz + 0.4 * pz, 0.8, rng);
    } else if (pick === 3) addBasket(b, jx, y, jz, 1, rng);
    else addRope(b, jx, y, jz, 1.2);
    if (rng.chance(0.4)) addLantern(b, tx - dirx * 0.3 + px * 0.6, y + 0.05, tz - dirz * 0.3 + pz * 0.6, 1);
    if (rng.chance(0.25)) addFishRack(b, x + dirx * (L1 + 1.5) - px * (width / 2 + 1.0), y, z + dirz * (L1 + 1.5) - pz * (width / 2 + 1.0), ang, rng);
  }
  ctx.occ.add(x + dirx * 1.5, z + dirz * 1.5, 2.5);
  // boats tied alongside
  const nb = o.boats ?? 1;
  const kinds: ('sampan' | 'longtail' | 'rowboat' | 'transport')[] = ['sampan', 'rowboat', 'longtail', 'sampan', 'transport'];
  let placed = 0;
  for (const s of rng.chance(0.5) ? [1, -1] : [-1, 1]) {
    if (placed >= nb) break;
    const f = rng.range(0.5, 0.85);
    const kind = rng.pick(kinds);
    const off = width / 2 + (kind === 'transport' ? 2.0 : kind === 'longtail' ? 1.5 : 1.3);
    const bx = x + dirx * length * f + px * s * off,
      bz = z + dirz * length * f + pz * s * off;
    if (ctx.terrain.depthAt(bx, bz) < 0.7) continue;
    ctx.boatSlots.push({ x: bx, z: bz, angle: Math.atan2(-dirz, dirx) + (rng.chance(0.5) ? 0 : Math.PI) + rng.range(-0.05, 0.05), kind, tied: true });
    placed++;
  }
  return { tip: [tx, tz] as [number, number] };
}

/* ------------------------------ bridges ------------------------------ */

export type BridgeType = 'arch' | 'trestle' | 'rope';

export function bridge(ctx: Ctx, rng: Rng, A: [number, number], B: [number, number], yA: number, yB: number, width: number, type: BridgeType, decay = 0) {
  const dx = B[0] - A[0],
    dz = B[1] - A[1];
  const L = Math.hypot(dx, dz);
  const ux = dx / L,
    uz = dz / L;
  const px = -uz,
    pz = ux;
  const rot = Math.atan2(-uz, ux);
  const b = ctx.structures.at((A[0] + B[0]) / 2, (A[1] + B[1]) / 2);
  const props = ctx.props.at((A[0] + B[0]) / 2, (A[1] + B[1]) / 2);
  ctx.occ.add(A[0], A[1], 3);
  ctx.occ.add(B[0], B[1], 3);

  if (type === 'trestle') {
    const y = Math.max(yA, yB) + 0.35;
    deckSegment(ctx, rng, [A[0], A[1], yA], [A[0] + ux * 3, A[1] + uz * 3, y], width, { rails: 3, decay });
    deckSegment(ctx, rng, [A[0] + ux * 3, A[1] + uz * 3, y], [B[0] - ux * 3, B[1] - uz * 3, y], width, { rails: 3, decay, breaks: decay > 0.5 ? [[0.4, 0.46]] : [] });
    deckSegment(ctx, rng, [B[0] - ux * 3, B[1] - uz * 3, y], [B[0], B[1], yB], width, { rails: 3, decay });
    return;
  }

  const arch = type === 'arch';
  const rise = arch ? clamp(L * 0.11, 2.6, 4.6) : 0;
  const sag = arch ? 0 : clamp(L * 0.045, 0.6, 1.6);
  const yAtT = (t: number) => lerp(yA, yB, t) + rise * Math.sin(Math.PI * t) - sag * Math.sin(Math.PI * t);
  const pt = (t: number, off = 0, dy = 0): THREE.Vector3 => V(A[0] + dx * t + px * off, yAtT(t) + dy, A[1] + dz * t + pz * off);
  const step = arch ? 0.24 : 0.36;
  const N = Math.floor(L / step);
  for (let i = 0; i < N; i++) {
    if (decay > 0 && rng.chance(decay * 0.08)) continue;
    const t = (i + 0.5) / N;
    const p = pt(t, 0, -0.03);
    const slope = (yAtT(Math.min(1, t + 0.01)) - yAtT(Math.max(0, t - 0.01))) / (L * 0.02);
    plank(b, rng, rng.pick(['wood_floor', 'wood_mid', 'wood_gray']), p.x, p.y, p.z, ux, uz, slope, width + rng.range(0, 0.1), arch ? 0.22 : 0.3, 0.06, 0.004 + decay * 0.02);
  }
  // walk surface
  const SN = Math.ceil(L / 1.1);
  for (let i = 0; i < SN; i++) {
    const t0 = i / SN,
      t1 = (i + 1) / SN;
    const a = pt(t0),
      c = pt(t1);
    ctx.physics.addRamp(a.x, a.z, a.y, c.x, c.z, c.y, width);
  }
  // primary beams (curved)
  const tp: THREE.Vector3[] = [];
  const CS = 14;
  for (let i = 0; i <= CS; i++) tp.push(pt(i / CS, 0, -0.3));
  for (const s of [-1, 1]) {
    const off = s * (width / 2 - 0.1);
    const beamPts = Array.from({ length: CS + 1 }, (_, i) => pt(i / CS, off, -0.28));
    b.addTube('beam', beamPts, new Array(CS + 1).fill(0.11), 6, { c0: new THREE.Color(0.8, 0.8, 0.7) });
    // rails
    const topPts = Array.from({ length: CS + 1 }, (_, i) => pt(i / CS, s * (width / 2 - 0.04), 1.05));
    b.addTube('beam', topPts, new Array(CS + 1).fill(0.045), 5, {});
    const midPts = Array.from({ length: CS + 1 }, (_, i) => pt(i / CS, s * (width / 2 - 0.04), 0.5));
    b.addTube(arch ? 'beam' : 'rope', midPts, new Array(CS + 1).fill(arch ? 0.035 : 0.025), 4, arch ? {} : { c0: new THREE.Color(0.5, 0.4, 0.25) });
    const NB = Math.round(L / 1.9);
    for (let i = 0; i <= NB; i++) {
      const t = i / NB;
      const a = pt(t, s * (width / 2 - 0.04), -0.15),
        c = pt(t, s * (width / 2 - 0.04), 1.05);
      if (decay > 0.3 && rng.chance(decay * 0.2)) continue;
      b.addPole(arch ? 'bamboo_pole' : 'beam', a, c, 0.04, 0.035, 5, {});
      if (arch && i % 2 === 1) {
        const cl = pt(t, s * (width / 2 + 0.03), 0.95);
        addCloth(props, rng.chance(0.7) ? 'cloth_red' : 'cloth_ochre', cl.x, cl.y, cl.z, 0.28, rng.range(0.7, 1.3), rot + Math.PI / 2 + 0, 0);
      }
    }
    // collision for rails
    for (let i = 0; i < SN; i++) {
      const a = pt(i / SN, s * (width / 2)),
        c = pt((i + 1) / SN, s * (width / 2));
      ctx.physics.addBox((a.x + c.x) / 2, (a.z + c.z) / 2, Math.hypot(c.x - a.x, c.z - a.z) / 2 + 0.02, 0.07, rot, Math.min(a.y, c.y), Math.max(a.y, c.y) + 1.05);
    }
  }
  // cross-ties under the deck
  for (let i = 1; i < 10; i++) {
    const t = i / 10;
    b.addBeam('beam', pt(t, -width / 2 + 0.1, -0.3), pt(t, width / 2 - 0.1, -0.3), 0.1, 0.09, {});
  }
  // end abutments
  for (const [P, y, dirS] of [
    [A, yA, 1],
    [B, yB, -1],
  ] as const) {
    for (const s of [-1, 1]) {
      const x = P[0] + ux * dirS * 0.8 + px * s * (width / 2),
        z = P[1] + uz * dirS * 0.8 + pz * s * (width / 2);
      const g = ctx.terrain.h(x, z);
      b.addPole('beam', V(x, g - 0.5, z), V(x, y + 1.6, z), 0.16, 0.14, 7, { c0: new THREE.Color(0.3, 0.35, 0.22) });
      ctx.physics.addCircle(x, z, 0.18, g - 0.5, y + 1.6);
      if (arch) {
        // gate arch finial
        b.addBeam('beam', V(x, y + 1.6, z), V(x - ux * dirS * 0.0, y + 1.9, z), 0.05, 0.05, {});
      }
    }
    if (!arch) {
      // rope anchor posts
      const g = ctx.terrain.h(P[0], P[1]);
      void g;
    }
  }
  // sagging arch of cloth garlands
  if (arch) {
    for (const s of [-1, 1]) {
      const cl = pt(0.5, s * (width / 2 + 0.05), 1.05);
      addCloth(props, 'cloth_red', cl.x, cl.y, cl.z, 0.4, 1.4, rot + Math.PI / 2);
    }
  }
}
