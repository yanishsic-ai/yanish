import * as THREE from 'three';
import { Rng, clamp, fbm, noise2, smoothstep, nextFrame, TAU } from './util';
import { River, Terrain, WORLD } from './terrain';
import { WaterSystem } from './water';
import { SkyLighting } from './sky';
import { createMaterials, wind, type Assets } from './materials';
import { Physics } from './physics';
import { SpatialBatches } from './batch';
import { DecalSet, Occupancy, type Ctx, type Searchable } from './types';
import { buildVegetationKit, placeM, type VegKit, type Variant } from './villageVegetation';
import { buildHouse, makeSpec, LOOT_GOOD, LOOT_JUNK, type HouseKind, type HouseResult } from './houses';
import { bridge, deckSegment, dock, walkway } from './structures';
import { BoatSystem, buildBoat, type BoatKind } from './boats';
import { addBarrel, addBranchPile, addCrate, addFallenLog, addJar } from './props';
import type { ChannelQ } from './terrain';

export type Progress = (f: number, msg: string) => void;

export interface Spot {
  name: string;
  x: number;
  z: number;
  heading: number;
}

const Q: ChannelQ = { e: 0, fx: 0, fz: 1, dmain: 0, dmin: 0, depth: 2, dw: 8, stream: false };
const _col = new THREE.Color();

export class RiverVillage {
  scene: THREE.Scene;
  river!: River;
  terrain!: Terrain;
  water!: WaterSystem;
  sky?: SkyLighting;
  physics = new Physics();
  boats!: BoatSystem;
  assets!: Assets;
  kit!: VegKit;
  ctx!: Ctx;
  houses: HouseResult[] = [];
  searchables: Searchable[] = [];
  spots: Spot[] = [];
  spawn = { x: 0, z: 0, heading: 0 };
  root = new THREE.Group();
  stats = { houses: 0, boats: 0, trees: 0, plants: 0, planks: 0, bridges: 0, docks: 0, treasures: 0 };
  houseGroups: { res: HouseResult; cx: number; cz: number }[] = [];
  cells: { g: THREE.Object3D; cx: number; cz: number; maxD: number }[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.root);
  }

  static async create(scene: THREE.Scene, renderer: THREE.WebGLRenderer | null, progress: Progress, mapSize = 4096): Promise<RiverVillage> {
    const w = new RiverVillage(scene);
    await w.build(renderer, progress, mapSize);
    return w;
  }

  /* ----------------------------- helpers ----------------------------- */
  bankPoint(z: number, side: number, eTarget: number) {
    const c = this.river.cx(z);
    let t = 2;
    for (; t < this.river.hw(z) + 80; t += 0.5) if (this.terrain.edge(c + side * t, z) >= eTarget) break;
    const x = c + side * t;
    const e0 = this.terrain.edge(x + 1, z) - this.terrain.edge(x - 1, z),
      e1 = this.terrain.edge(x, z + 1) - this.terrain.edge(x, z - 1);
    const l = Math.hypot(e0, e1) || 1;
    return { x, z, fx: -e0 / l, fz: -e1 / l }; // (fx,fz) points toward the water
  }

  groundAt(x: number, z: number, feetY: number, step = 0.55): number {
    return Math.max(this.terrain.h(x, z), this.physics.surfaceHeight(x, z, feetY, step));
  }

  /* ------------------------------ build ------------------------------ */
  private async build(renderer: THREE.WebGLRenderer | null, progress: Progress, mapSize: number) {
    const scene = this.scene;
    progress(0.01, 'Carving the river valley…');
    this.river = new River(5);
    this.terrain = new Terrain(this.river);
    await this.terrain.build((f) => progress(0.02 + f * 0.14, 'Carving the river valley…'));
    progress(0.17, 'Painting wood, thatch and bark…');
    await nextFrame();
    this.assets = createMaterials();
    if (renderer) this.sky = new SkyLighting(scene, renderer, mapSize);
    this.kit = buildVegetationKit(this.assets);
    const M = this.assets.M;
    await nextFrame();

    const T = this.terrain;
    const rng = new Rng(2024);
    let idc = 1;
    const ctx: Ctx = {
      terrain: T, physics: this.physics, assets: this.assets, M, occ: new Occupancy(), decals: new DecalSet(), searchables: [], lanterns: [], boatSlots: [],
      structures: new SpatialBatches(80, 11), props: new SpatialBatches(80, 21), vines: new SpatialBatches(80, 31), overgrowth: [], houseCentres: [], nextId: () => idc++,
    };
    this.ctx = ctx;
    this.boats = new BoatSystem(T, this.physics);

    /* ---------------- bridges ---------------- */
    progress(0.2, 'Building bridges and boardwalks…');
    const R = this.river;
    const mkBridge = (z: number, type: 'arch' | 'trestle' | 'rope', width: number, decay: number) => {
      const [tx, tz] = R.tangent(z);
      const px = tz,
        pz = -tx;
      const c = R.cx(z);
      const hw = R.hw(z) + 5;
      const A: [number, number] = [c - px * hw, z - pz * hw],
        B: [number, number] = [c + px * hw, z + pz * hw];
      const yA = Math.max(T.h(A[0], A[1]), 1.0) + 0.2,
        yB = Math.max(T.h(B[0], B[1]), 1.0) + 0.2;
      bridge(ctx, rng, A, B, yA, yB, width, type, decay);
      this.stats.bridges++;
      return { A, B, yA };
    };
    const arch = mkBridge(-45, 'arch', 2.4, 0.1);
    mkBridge(185, 'trestle', 2.6, 0.25);
    mkBridge(-285, 'rope', 1.5, 0.35);
    mkBridge(330, 'trestle', 2.2, 0.5);
    // plank footbridges over the tributaries
    for (let i = 0; i < R.streams.length; i++) {
      const st = R.streams[i];
      const k = 3 + (i % 2);
      const a = st.pts[k],
        b = st.pts[k + 1];
      const dx = b[0] - a[0],
        dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      const nx = -dz / l,
        nz = dx / l;
      const hwS = 8;
      const A: [number, number] = [a[0] - nx * hwS, a[1] - nz * hwS],
        B: [number, number] = [a[0] + nx * hwS, a[1] + nz * hwS];
      const y = Math.max(T.h(A[0], A[1]), T.h(B[0], B[1]), 1.0) + 0.45;
      bridge(ctx, rng, A, B, y - 0.25, y - 0.25, 1.5, 'trestle', rng.range(0.1, 0.5));
      this.stats.bridges++;
    }

    /* ---------------- houses ---------------- */
    progress(0.26, 'Raising the village houses…');
    await nextFrame();
    let hid = 1;
    const placeHouse = (kind: HouseKind, x: number, z: number, fx: number, fz: number, minLandH = 0.3): HouseResult | null => {
      const spec = makeSpec(hid, kind, rng);
      const rotY = Math.atan2(fx, fz) + rng.range(-0.14, 0.14);
      const c = Math.cos(rotY),
        s = Math.sin(rotY);
      const r = Math.hypot(spec.w, spec.d + spec.veranda) / 2 + 1.5;
      // house centre offset: (x,z) is the front-edge anchor; push the body away from the water
      const back = spec.d / 2 + spec.veranda;
      const hx = x - s * back,
        hz = z - c * back;
      if (!ctx.occ.free(hx, hz, r * 0.85)) return null;
      if (T.h(hx - s * spec.d * 0.4, hz - c * spec.d * 0.4) < minLandH) return null;
      if (T.slopeAt(hx, hz) > 0.55) return null;
      if (Math.abs(hx) > 520 || Math.abs(hz) > 520) return null;
      const res = buildHouse(ctx, spec, hx, hz, rotY);
      hid++;
      this.houses.push(res);
      this.root.add(res.group);
      this.houseGroups.push({ res, cx: res.x, cz: res.z });
      // dirt path stub from the stairs to the bank road
      ctx.decals.addPathLine(res.doorOut[0], res.doorOut[1], res.doorOut[0] + fx * 3, res.doorOut[1] + fz * 3, 1.6);
      return res;
    };
    const kindsA: [HouseKind, number][] = [['stilt', 24], ['long', 16], ['balcony', 14], ['veranda', 10], ['bamboo', 10], ['boathouse', 8], ['ruin', 10], ['hut', 8]];
    const kindsB: [HouseKind, number][] = [['hut', 22], ['veranda', 16], ['long', 14], ['bamboo', 16], ['stilt', 10], ['ruin', 14], ['balcony', 8]];
    const wpick = (list: [HouseKind, number][]) => {
      let t = rng.next() * list.reduce((a, b) => a + b[1], 0);
      for (const [k, w] of list) if ((t -= w) <= 0) return k;
      return list[0][0];
    };
    // Row A: along the waterfront
    for (const side of [-1, 1]) {
      let z = -400 + rng.range(-10, 10);
      while (z < 400) {
        const e = rng.range(1.5, 5.5);
        const bp = this.bankPoint(z, side, e);
        for (let attempt = 0; attempt < 4; attempt++) if (placeHouse(wpick(kindsA), bp.x, bp.z, bp.fx, bp.fz)) break;
        z += rng.range(40, 58);
      }
    }
    // Row B: set back from the river
    for (const side of [-1, 1]) {
      let z = -380 + rng.range(-12, 12);
      while (z < 380) {
        const bp = this.bankPoint(z, side, rng.range(24, 40));
        for (let attempt = 0; attempt < 4; attempt++) if (placeHouse(wpick(kindsB), bp.x, bp.z, bp.fx, bp.fz)) break;
        z += rng.range(56, 78);
      }
    }
    // Houses along the tributary streams
    for (const st of R.streams) {
      for (const f of [0.34, 0.68]) {
        for (const side of [-1, 1]) {
          const i = Math.floor(f * (st.pts.length - 2));
          const a = st.pts[i],
            b = st.pts[i + 1];
          const dx = b[0] - a[0],
            dz = b[1] - a[1];
          const l = Math.hypot(dx, dz);
          const nx = (-dz / l) * side,
            nz = (dx / l) * side;
          // march away from the stream until we are on dry land
          let off = 4;
          while (off < 40 && T.edge(a[0] + nx * off, a[1] + nz * off) < rng.range(2, 4)) off += 0.5;
          const px = a[0] + nx * off,
            pz = a[1] + nz * off;
          for (let attempt = 0; attempt < 3; attempt++) if (placeHouse(rng.pick<HouseKind>(['hut', 'stilt', 'bamboo', 'ruin', 'veranda']), px, pz, -nx, -nz)) break;
        }
      }
    }
    // Isolated forest huts
    for (let k = 0; k < 9 && this.houses.length < 700; k++) {
      const z = rng.range(-440, 440),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(60, 140));
      placeHouse(rng.pick<HouseKind>(['hut', 'ruin', 'bamboo', 'ruin']), bp.x, bp.z, bp.fx, bp.fz);
    }
    this.stats.houses = this.houses.length;
    await nextFrame();

    /* ---------------- docks, boardwalks ---------------- */
    progress(0.42, 'Laying docks, piers and walkways…');
    for (const side of [-1, 1]) {
      let z = -380 + rng.range(0, 25);
      while (z < 380) {
        const bp = this.bankPoint(z, side, 1.5);
        if (ctx.occ.free(bp.x, bp.z, 3.5) && T.h(bp.x + bp.fx * 8, bp.z + bp.fz * 8) < 0) {
          const ang = Math.atan2(-bp.fz, bp.fx);
          const len = clamp(R.hw(z) * 0.5, 7, 13);
          dock(ctx, rng, bp.x, bp.z, ang, len, rng.range(1.5, 2.2), { decay: rng.range(0.05, 0.7), tEnd: rng.chance(0.35), boats: rng.int(1, 2) });
          this.stats.docks++;
        }
        z += rng.range(48, 70);
      }
    }
    // Waterfront boardwalks (broken up where docks / houses / bridges sit)
    for (const side of [-1, 1]) {
      let run: [number, number][] = [];
      const flush = () => {
        if (run.length > 1) walkway(ctx, rng, run, (x, zz) => Math.max(0.95, T.h(x, zz) + 0.4), rng.range(1.5, 2.1), { decay: rng.range(0.05, 0.6), rails: rng.chance(0.5) ? 1 : 0 });
        run = [];
      };
      for (let z = -330; z <= 330; z += 6) {
        const bp = this.bankPoint(z, side, -0.6);
        const ok = ctx.occ.free(bp.x, bp.z, 1.8) && T.h(bp.x, bp.z) < 0.6 && T.slopeAt(bp.x, bp.z) < 0.5;
        if (ok) run.push([bp.x, bp.z]);
        else flush();
        if (run.length > 12) {
          const last = run[run.length - 1];
          flush();
          run = [last];
        }
      }
      flush();
    }
    // Narrow connecting walkways from house stairs to the boardwalk
    for (const h of this.houses) {
      if (h.abandoned && rng.chance(0.5)) continue;
      const e = T.edge(h.doorOut[0], h.doorOut[1]);
      if (e > 1 && e < 8) {
        const q = this.bankPointFrom(h.doorOut[0], h.doorOut[1]);
        if (q) {
          const len = Math.hypot(q[0] - h.doorOut[0], q[1] - h.doorOut[1]);
          if (len > 1.5 && len < 10 && ctx.occ.free((q[0] + h.doorOut[0]) / 2, (q[1] + h.doorOut[1]) / 2, 0.8)) {
            deckSegment(ctx, rng, [h.doorOut[0], h.doorOut[1], Math.max(T.h(h.doorOut[0], h.doorOut[1]) + 0.3, 0.7)], [q[0], q[1], 0.95], 1.2, { decay: rng.range(0, 0.5), rails: 0 });
          }
        }
      }
    }
    await nextFrame();

    /* ---------------- dirt roads / decals ---------------- */
    for (const side of [-1, 1]) {
      let prev: { x: number; z: number } | null = null;
      for (let z = -480; z <= 480; z += 10) {
        const bp = this.bankPoint(z, side, 8 + noise2(z * 0.03, side * 4) * 4);
        if (prev && T.h(bp.x, bp.z) > 0.5) ctx.decals.addPathLine(prev.x, prev.z, bp.x, bp.z, 2.1);
        prev = bp;
      }
    }
    // paths link the second row to the road
    for (const h of this.houses) {
      const e = T.edge(h.x, h.z);
      if (e > 12) {
        const q = this.bankPoint(h.z, Math.sign(h.x - R.cx(h.z)) || 1, 10);
        ctx.decals.addPathLine(h.doorOut[0], h.doorOut[1], q.x, q.z, 1.5);
      }
    }
    for (const h of this.houses) {
      ctx.decals.addPathLine(h.doorOut[0], h.doorOut[1], h.doorOut[0], h.doorOut[1], 2.8);
    }

    /* ---------------- boats ---------------- */
    progress(0.5, 'Launching boats…');
    const placedBoats: { x: number; z: number }[] = [];
    const farFromBoats = (x: number, z: number, d: number) => placedBoats.every((p) => Math.hypot(p.x - x, p.z - z) > d);
    const addBoat = (kind: BoatKind, x: number, z: number, heading: number) => {
      const boat = buildBoat(M, kind, 900 + this.boats.boats.length * 17);
      this.boats.add(boat, x, z, heading, this.root);
      placedBoats.push({ x, z });
      this.stats.boats++;
      return boat;
    };
    for (const slot of ctx.boatSlots) if (farFromBoats(slot.x, slot.z, 3)) addBoat(slot.kind, slot.x, slot.z, slot.angle);
    // boats drifting on the river
    for (let i = 0; i < 24; i++) {
      const z = rng.range(-440, 440);
      const off = rng.range(-0.55, 0.55) * R.hw(z);
      const [tx, tz] = R.tangent(z);
      const x = R.cx(z) + off;
      if (T.depthAt(x, z) < 1.0 || !ctx.occ.free(x, z, 3.5) || !farFromBoats(x, z, 10)) continue;
      const kind = rng.pick<BoatKind>(['sampan', 'longtail', 'transport', 'rowboat', 'sampan', 'longtail']);
      addBoat(kind, x, z, Math.atan2(-tz, tx) + (rng.chance(0.5) ? 0 : Math.PI) + rng.range(-0.35, 0.35));
    }
    // boats on streams
    for (const st of R.streams) {
      for (let k = 0; k < 2; k++) {
        const i = rng.int(2, st.pts.length - 4);
        const p = st.pts[i],
          q = st.pts[i + 1];
        const hd = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
        if (T.depthAt(p[0], p[1]) > 0.6 && farFromBoats(p[0], p[1], 6)) addBoat(rng.pick<BoatKind>(['sampan', 'rowboat']), p[0], p[1], hd + rng.range(-0.3, 0.3));
      }
    }
    // abandoned wrecks on the banks
    for (let i = 0, n = 0; i < 200 && n < 12; i++) {
      const z = rng.range(-460, 460),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(-1.0, 0.0));
      const h = T.h(bp.x, bp.z);
      if (h > -0.1 || h < -0.7 || !ctx.occ.free(bp.x, bp.z, 3) || !farFromBoats(bp.x, bp.z, 8)) continue;
      addBoat('abandoned', bp.x, bp.z, Math.atan2(-bp.fz, bp.fx) + rng.range(-0.9, 0.9) + (rng.chance(0.5) ? Math.PI : 0));
      n++;
    }
    await nextFrame();

    /* ---------------- vegetation ---------------- */
    progress(0.58, 'Growing the jungle…');
    await this.scatterVegetation(rng, progress);

    /* ---------------- props & debris ---------------- */
    progress(0.82, 'Scattering forgotten objects…');
    this.scatterProps(rng);

    // structures
    const addCells = (sb: SpatialBatches, name: string, maxD: number, cast: boolean) => {
      const g = sb.build(M, { cast, receive: true, name });
      this.root.add(g);
      g.children.forEach((c) => this.cells.push({ g: c, cx: c.userData.cx, cz: c.userData.cz, maxD }));
    };
    addCells(ctx.structures, 'structures', 330, true);
    addCells(ctx.props, 'props', 230, true);
    addCells(ctx.vines, 'vines', 200, false);

    // keep spatial instanced groups in the scene
    for (const inst of this.kit.all) {
      inst.build();
      this.root.add(inst.group);
    }

    /* ---------------- terrain + water meshes ---------------- */
    progress(0.86, 'Shaping the riverbanks…');
    await this.terrain.buildMeshes(this.assets.detail, ctx.decals, (f) => progress(0.86 + f * 0.08, 'Shaping the riverbanks…'));
    this.root.add(this.terrain.group);
    progress(0.95, 'Filling the river…');
    this.water = new WaterSystem(T, this.assets.waterNormal);
    await this.water.build();
    this.root.add(this.water.group);

    /* ---------------- gameplay data ---------------- */
    this.searchables = ctx.searchables;
    this.assignTreasure(rng);
    const archA = arch.A;
    this.spawn = { x: archA[0] + (arch.B[0] - arch.A[0]) * 0.04, z: archA[1] + (arch.B[1] - arch.A[1]) * 0.04, heading: Math.atan2(arch.B[0] - arch.A[0], arch.B[1] - arch.A[1]) };
    const ruin = this.houses.find((h) => h.kind === 'ruin');
    const long = this.houses.find((h) => h.kind === 'long');
    const far = this.houses.reduce((a, b) => (Math.abs(b.z) > Math.abs(a.z) ? b : a), this.houses[0]);
    this.spots = [
      { name: 'Arch Bridge', x: this.spawn.x, z: this.spawn.z, heading: this.spawn.heading },
      { name: 'Great House', x: long ? long.doorOut[0] : 0, z: long ? long.doorOut[1] : 0, heading: 0 },
      { name: 'Abandoned House', x: ruin ? ruin.doorOut[0] : 0, z: ruin ? ruin.doorOut[1] : 0, heading: 0 },
      { name: 'Outer Settlement', x: far.doorOut[0], z: far.doorOut[1], heading: 0 },
    ];
    this.stats.treasures = this.searchables.filter((s) => s.treasure).length;
    progress(1, 'Welcome to the River Village');
  }

  private bankPointFrom(x: number, z: number): [number, number] | null {
    // march toward the water until we reach the boardwalk line (e ≈ -0.6)
    let px = x,
      pz = z;
    for (let i = 0; i < 40; i++) {
      const e = this.terrain.edge(px, pz);
      if (e <= -0.6) return [px, pz];
      const g0 = this.terrain.edge(px + 1, pz) - this.terrain.edge(px - 1, pz),
        g1 = this.terrain.edge(px, pz + 1) - this.terrain.edge(px, pz - 1);
      const l = Math.hypot(g0, g1) || 1;
      px -= (g0 / l) * 0.5;
      pz -= (g1 / l) * 0.5;
    }
    return null;
  }

  private assignTreasure(rng: Rng) {
    const byHouse = new Map<number, Searchable[]>();
    for (const s of this.searchables) {
      if (!byHouse.has(s.houseId)) byHouse.set(s.houseId, []);
      byHouse.get(s.houseId)!.push(s);
    }
    const ids = [...byHouse.keys()];
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const n = Math.min(LOOT_GOOD.length, ids.length);
    for (let i = 0; i < n; i++) {
      const list = byHouse.get(ids[i])!;
      const s = list[Math.floor(rng.next() * list.length)];
      s.treasure = true;
      s.loot = LOOT_GOOD[i];
    }
    for (const s of this.searchables) if (!s.treasure) s.loot = rng.pick(LOOT_JUNK);
  }

  /* --------------------------- vegetation ---------------------------- */
  private async scatterVegetation(rng: Rng, progress: Progress) {
    const T = this.terrain,
      ctx = this.ctx,
      kit = this.kit;
    const treeOcc = new Occupancy();
    const decals = ctx.decals;
    let trees = 0,
      plants = 0;
    const pick = <A,>(a: A[]) => a[Math.floor(rng.next() * a.length)];
    const caps = { teak: 0, palm: 0, broad: 0, small: 0, banyan: 0 };
    const limit = { teak: 750, palm: 1000, broad: 1800, small: 650, banyan: 36 };
    const tint = (lo: number, hi: number, r = 1, g = 1, b = 1) => {
      const k = rng.range(lo, hi);
      return _col.setRGB(k * r, k * g, k * b);
    };
    const roots = ctx.props;
    const radiusOf = { teak: 3.4, palm: 1.4, broad: 3.2, small: 1.5, banyan: 7.5 };
    const placeTree = (sp: keyof typeof caps, x: number, z: number, y: number, vars: Variant[], e: number) => {
      const v = pick(vars);
      const s = rng.range(0.8, 1.3) * (sp === 'banyan' ? rng.range(0.9, 1.2) : 1);
      const lean = e < 8 && e > -2 ? rng.range(-0.1, 0.12) : rng.range(-0.03, 0.03);
      const ry = rng.next() * TAU;
      v.inst.add(placeM(x, y - 0.2, z, ry, s, s * rng.range(0.95, 1.15) * (y < 6 ? 1.25 : 1), s, lean, lean * 0.6), tint(0.85, 1.12, 1, 1, 0.96));
      trees++;
      caps[sp]++;
      const br = Math.max(0.25, v.baseR * s);
      this.physics.addCircle(x, z, br, y - 1, y + 30);
      treeOcc.add(x, z, radiusOf[sp] * s * 0.55);
      if (sp === 'teak' || sp === 'broad' || sp === 'banyan') decals.addAO(x, z, radiusOf[sp] * s * 1.1, sp === 'banyan' ? 0.5 : 0.35);
      // exposed roots on bank trees
      if ((e < 9 && sp !== 'palm') || sp === 'banyan') {
        const nr = sp === 'banyan' ? 6 : rng.int(3, 5);
        const b = roots.at(x, z);
        for (let k = 0; k < nr; k++) {
          const a = (k / nr) * TAU + rng.range(-0.4, 0.4);
          const l = br * rng.range(2.2, 4.2) * (sp === 'banyan' ? 1.5 : 1);
          const dx = Math.cos(a),
            dz = Math.sin(a);
          const gh = (d: number) => T.h(x + dx * d, z + dz * d);
          const pts = [new THREE.Vector3(x + dx * br * 0.3, y + br * 0.9, z + dz * br * 0.3), new THREE.Vector3(x + dx * l * 0.45, Math.max(gh(l * 0.45), y - 0.6) + br * 0.55, z + dz * l * 0.45), new THREE.Vector3(x + dx * l, gh(l) - 0.15, z + dz * l)];
          b.addTube('bark_dark', pts, [br * 0.5, br * 0.3, br * 0.1], 6, { bark: true });
        }
      }
    };
    // species chooser by zone
    const attempts = 90000;
    for (let i = 0; i < attempts; i++) {
      if (i % 6000 === 0) {
        progress(0.58 + (i / attempts) * 0.1, 'Growing the jungle…');
        await nextFrame();
      }
      const x = rng.range(-WORLD.half + 10, WORLD.half - 10),
        z = rng.range(-WORLD.half + 10, WORLD.half - 10);
      const y = T.h(x, z);
      if (y < 0.3) continue;
      const q = this.river.query(x, z, Q);
      const e = q.e;
      const slope = T.slopeAt(x, z);
      if (slope > 0.85) continue;
      const d = Math.max(0, q.dmin);
      const n = fbm(x * 0.012, z * 0.012, 3);
      let accept: number;
      if (e < 12) accept = 0.55;
      else if (e < 60) accept = 0.42;
      else accept = 0.95;
      accept *= 0.5 + n;
      if (rng.next() > accept) continue;
      // keep every tree (and its canopy) off paths and roads: test the spot and a ring around it
      if (decals.pathAt(x, z) > 0.25) continue;
      if (decals.pathAt(x + 3, z) > 0.25 || decals.pathAt(x - 3, z) > 0.25 || decals.pathAt(x, z + 3) > 0.25 || decals.pathAt(x, z - 3) > 0.25) continue;
      // species
      const r = rng.next();
      let sp: keyof typeof caps;
      if (e < 12) sp = r < 0.38 ? 'palm' : r < 0.55 ? 'teak' : r < 0.8 ? 'broad' : 'small';
      else if (e < 60) sp = r < 0.3 ? 'palm' : r < 0.55 ? 'teak' : r < 0.82 ? 'broad' : r < 0.99 ? 'small' : 'banyan';
      else sp = r < 0.22 ? 'teak' : r < 0.36 ? 'palm' : r < 0.82 ? 'broad' : r < 0.97 ? 'small' : 'banyan';
      if (d < 3 && sp === 'banyan') sp = 'broad';
      if (caps[sp] >= limit[sp]) continue;
      const rr = radiusOf[sp];
      if (!ctx.occ.free(x, z, rr * 0.5 + 1) || !treeOcc.free(x, z, rr * 0.55)) continue;
      const vars = sp === 'teak' ? kit.teak : sp === 'palm' ? kit.palm : sp === 'broad' ? kit.broad : sp === 'small' ? kit.small : kit.banyan;
      placeTree(sp, x, z, y, vars, e);
    }
    this.stats.trees = trees;

    /* ----- ground plants ----- */
    progress(0.7, 'Planting ferns, shrubs and reeds…');
    await nextFrame();
    const plantOk = (x: number, z: number, r: number) => ctx.occ.free(x, z, r) && decals.pathAt(x, z) < 0.35;
    const addPlant = (list: THREE.Object3D | { add: (m: THREE.Matrix4, c?: THREE.Color) => void }, x: number, y: number, z: number, s: number, c?: THREE.Color) => {
      (list as any).add(placeM(x, y, z, rng.next() * TAU, s, s * rng.range(0.85, 1.15), s), c);
      plants++;
    };
    // ferns & bushes
    for (let i = 0; i < 32000; i++) {
      const x = rng.range(-WORLD.half + 10, WORLD.half - 10),
        z = rng.range(-WORLD.half + 10, WORLD.half - 10);
      const y = T.h(x, z);
      if (y < 0.4) continue;
      const q = this.river.query(x, z, Q);
      if (q.e > 160) continue;
      const damp = smoothstep(80, 0, q.e);
      const n = fbm(x * 0.03, z * 0.03, 3);
      if (rng.next() > (0.35 + n * 0.9) * (0.5 + damp)) continue;
      if (!plantOk(x, z, 0.5)) continue;
      const r = rng.next();
      if (r < 0.5) addPlant(pick(kit.fern), x, y, z, rng.range(0.8, 1.6), tint(0.8, 1.15));
      else if (r < 0.82) addPlant(pick(kit.bush), x, y - 0.05, z, rng.range(0.8, 1.7), tint(0.8, 1.1));
      else addPlant(pick(kit.paddle), x, y, z, rng.range(0.9, 1.7), tint(0.85, 1.1));
    }
    // dense growth near water
    for (let i = 0; i < 16000; i++) {
      const z = rng.range(-520, 520),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(0.4, 9));
      const x = bp.x + rng.range(-2, 2),
        zz = bp.z + rng.range(-2, 2);
      const y = T.h(x, zz);
      if (y < 0.15 || !plantOk(x, zz, 0.4)) continue;
      const r = rng.next();
      if (r < 0.4) addPlant(pick(kit.paddle), x, y, zz, rng.range(1, 1.9), tint(0.85, 1.1));
      else if (r < 0.75) addPlant(pick(kit.fern), x, y, zz, rng.range(1, 1.8), tint(0.85, 1.1));
      else addPlant(pick(kit.bush), x, y - 0.05, zz, rng.range(0.9, 1.6), tint(0.8, 1.1));
    }
    // overgrowth around abandoned houses
    for (const o of ctx.overgrowth) {
      for (let k = 0; k < 90 * o.s; k++) {
        const a = rng.next() * TAU,
          rr = o.r * Math.sqrt(rng.next());
        const x = o.x + Math.cos(a) * rr,
          z = o.z + Math.sin(a) * rr;
        const y = T.h(x, z);
        if (y < 0.3) continue;
        const r = rng.next();
        addPlant(r < 0.45 ? pick(kit.fern) : r < 0.75 ? pick(kit.paddle) : pick(kit.bush), x, y, z, rng.range(1, 2), tint(0.8, 1.1));
      }
    }
    // reeds and cattails along the margins
    for (let i = 0; i < 5200; i++) {
      const z = rng.range(-540, 540),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(-2.4, 1.2));
      const x = bp.x + rng.range(-3, 3),
        zz = bp.z + rng.range(-3, 3);
      if (noise2(x * 0.08, zz * 0.08) < 0.45) continue;
      const y = T.h(x, zz);
      if (y < -0.9 || y > 0.35 || !ctx.occ.free(x, zz, 0.3)) continue;
      addPlant(kit.reed, x, y - 0.05, zz, rng.range(0.7, 1.5), tint(0.8, 1.1));
    }
    // lily pads, lotus and floating leaves
    for (let c = 0; c < 260; c++) {
      const z = rng.range(-520, 520),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(-14, -1));
      const cnt = rng.int(10, 34);
      for (let k = 0; k < cnt; k++) {
        const x = bp.x + rng.gauss() * 5,
          zz = bp.z + rng.gauss() * 5;
        const depth = T.depthAt(x, zz);
        if (depth < 0.2 || depth > 1.8 || !ctx.occ.free(x, zz, 0.3)) continue;
        const s = rng.range(0.55, 1.5);
        kit.lily.add(placeM(x, 0.015, zz, rng.next() * TAU, s, 1, s), tint(0.75, 1.15, 1, 1, 0.9));
        plants++;
      }
    }
    for (let i = 0; i < 1400; i++) {
      const x = rng.range(-WORLD.half + 20, WORLD.half - 20),
        z = rng.range(-WORLD.half + 20, WORLD.half - 20);
      if (T.depthAt(x, z) < 0.3) continue;
      const s = rng.range(0.12, 0.28);
      kit.lily.add(placeM(x, 0.01, z, rng.next() * TAU, s, 1, s), _col.setRGB(rng.range(0.55, 0.9), rng.range(0.4, 0.55), rng.range(0.15, 0.3)));
    }
    // tall wild grass
    for (let i = 0; i < 160000; i++) {
      const x = rng.range(-420, 420) + this.river.cx(0) * 0,
        z = rng.range(-520, 520);
      const y = T.h(x, z);
      if (y < 0.45) continue;
      const q = this.river.query(x, z, Q);
      if (q.e > 130) continue;
      const n = noise2(x * 0.06, z * 0.06);
      if (n < 0.1 || rng.next() > n * 1.6) continue;
      if (!plantOk(x, z, 0.25)) continue;
      addPlant(kit.grass, x, y, z, rng.range(0.7, 1.5), tint(0.7, 1.15, 1, 1, 0.9));
      if (i % 4000 === 0) await nextFrame();
    }
    // rocks: banks, river bed stones, forest boulders
    for (let i = 0; i < 700; i++) {
      const z = rng.range(-540, 540),
        side = rng.sign();
      const bp = this.bankPoint(z, side, rng.range(-3, 3));
      const x = bp.x + rng.range(-2, 2),
        zz = bp.z + rng.range(-2, 2);
      const y = T.h(x, zz);
      if (y < -0.6 || !ctx.occ.free(x, zz, 0.8)) continue;
      const s = rng.chance(0.15) ? rng.range(1.4, 2.6) : rng.range(0.35, 1.0);
      pick(kit.rock).add(placeM(x, y - 0.1 * s, zz, rng.next() * TAU, s, s * rng.range(0.7, 1.2), s), tint(0.8, 1.1));
    }
    for (let i = 0; i < 300; i++) {
      const x = rng.range(-WORLD.half + 20, WORLD.half - 20),
        z = rng.range(-WORLD.half + 20, WORLD.half - 20);
      const y = T.h(x, z);
      if (y < 0.4 || !ctx.occ.free(x, z, 1.5)) continue;
      const s = rng.range(0.6, 2.4);
      pick(kit.rock).add(placeM(x, y - 0.2 * s, z, rng.next() * TAU, s, s * 0.8, s), tint(0.8, 1.1));
    }
    this.stats.plants = plants;
  }

  /* ------------------------- props / debris ------------------------- */
  private scatterProps(rng: Rng) {
    const T = this.terrain,
      ctx = this.ctx;
    // fallen logs, branches, forgotten barrels/crates
    for (let i = 0; i < 420; i++) {
      const x = rng.range(-450, 450),
        z = rng.range(-500, 500);
      const y = T.h(x, z);
      if (y < 0.5 || !ctx.occ.free(x, z, 1.5)) continue;
      const b = ctx.props.at(x, z);
      const r = rng.next();
      if (r < 0.35) addFallenLog(b, x, y, z, rng.range(2.5, 6), rng.range(0.12, 0.3), rng.next() * TAU);
      else if (r < 0.7) addBranchPile(b, x, y, z, rng);
      else if (r < 0.82) addBarrel(b, x, y, z, 1, rng, rng.chance(0.3) ? 1.45 : 0);
      else if (r < 0.92) addCrate(b, x, y, z, rng.range(0.5, 0.9), rng.next() * 6, rng, rng.chance(0.3));
      else addJar(b, x, y, z, rng.range(0.9, 1.3), rng);
    }
  }

  /* ----------------------------- minimap ----------------------------- */
  buildMapCanvas(size = 512): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = -WORLD.half + ((i + 0.5) / size) * WORLD.half * 2,
          z = -WORLD.half + ((j + 0.5) / size) * WORLD.half * 2;
        const h = this.terrain.h(x, z);
        const o = (j * size + i) * 4;
        if (h < 0) {
          const d = clamp(-h / 2.5, 0, 1);
          img.data[o] = 40 - d * 22;
          img.data[o + 1] = 105 - d * 40;
          img.data[o + 2] = 110 - d * 30;
        } else {
          const k = clamp(h / 40, 0, 1);
          img.data[o] = 70 + k * 80;
          img.data[o + 1] = 105 + k * 55;
          img.data[o + 2] = 55 + k * 50;
        }
        img.data[o + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    const toPx = (v: number) => ((v + WORLD.half) / (WORLD.half * 2)) * size;
    g.fillStyle = '#d9a35c';
    for (const h of this.houses) g.fillRect(toPx(h.x) - 1.5, toPx(h.z) - 1.5, 3, 3);
    return c;
  }

  /* ------------------------------ update ----------------------------- */
  private _focus = new THREE.Vector3();
  update(cam: THREE.Vector3, focus: THREE.Vector3, time: number) {
    wind.uTime.value = time;
    this.terrain.update(cam);
    this.water.update(time);
    for (const i of this.kit.all) i.update(cam);
    this.boats.update(time, cam);
    for (const c of this.cells) c.g.visible = Math.hypot(c.cx - cam.x, c.cz - cam.z) < c.maxD + 60;
    for (const h of this.houseGroups) {
      const d = Math.hypot(h.cx - cam.x, h.cz - cam.z) - h.res.radius;
      const near = d < 170;
      h.res.group.visible = d < 470;
      h.res.full.visible = near;
      h.res.proxy.visible = !near;
      h.res.detail.visible = d < 70;
    }
    this._focus.copy(focus);
    this.sky?.update(cam, this._focus, time);
  }
}