import * as THREE from 'three';
import { GeoBuilder } from './geoBuilder';
import { groundY, roads, riverDistAt, type RoadBuilt, type RoadSample } from './terrainField';
import type { TextureSet } from './textures';

export interface RoadsSystem {
  roads: THREE.Group;
  guardrails: THREE.Group;
  bridges: THREE.Group;
  viewpoints: THREE.Group;
  collision: THREE.Mesh;
  stats: { guardrailMeters: number; bridges: number; platforms: number };
}

type P = { x: number; z: number; tx: number; tz: number };

function repeatTex(t: THREE.Texture, rx = 1, ry = 1) {
  const c = t.clone();
  c.needsUpdate = true;
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  return c;
}

/** prism segment between two cross-sections of a path */
function seg(
  b: GeoBuilder,
  p0: P,
  p1: P,
  l0: number,
  l1: number,
  yT0: number,
  yT1: number,
  yB0: number,
  yB1: number,
  us = 3,
  col: [number, number, number] = [1, 1, 1]
) {
  const r0 = { x: -p0.tz, z: p0.tx },
    r1 = { x: -p1.tz, z: p1.tx };
  const V = (p: P, r: { x: number; z: number }, l: number, y: number) => new THREE.Vector3(p.x + r.x * l, y, p.z + r.z * l);
  const along = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  const a0 = 0,
    a1 = along / us;
  const w0 = l0 / us,
    w1 = l1 / us;
  // top
  b.flatQuad(
    [V(p0, r0, l0, yT0), V(p0, r0, l1, yT0), V(p1, r1, l1, yT1), V(p1, r1, l0, yT1)],
    [
      [w0, a0],
      [w1, a0],
      [w1, a1],
      [w0, a1],
    ],
    col
  );
  // bottom
  b.flatQuad(
    [V(p0, r0, l0, yB0), V(p1, r1, l0, yB1), V(p1, r1, l1, yB1), V(p0, r0, l1, yB0)],
    [
      [w0, a0],
      [w0, a1],
      [w1, a1],
      [w1, a0],
    ],
    col
  );
  // left (-r)
  b.flatQuad(
    [V(p0, r0, l0, yT0), V(p1, r1, l0, yT1), V(p1, r1, l0, yB1), V(p0, r0, l0, yB0)],
    [
      [a0, yT0 / us],
      [a1, yT1 / us],
      [a1, yB1 / us],
      [a0, yB0 / us],
    ],
    col
  );
  // right (+r)
  b.flatQuad(
    [V(p0, r0, l1, yT0), V(p0, r0, l1, yB0), V(p1, r1, l1, yB1), V(p1, r1, l1, yT1)],
    [
      [a0, yT0 / us],
      [a0, yB0 / us],
      [a1, yB1 / us],
      [a1, yT1 / us],
    ],
    col
  );
}

function box(b: GeoBuilder, cx: number, cz: number, tx: number, tz: number, along: number, l0: number, l1: number, yB: number, yT: number, us = 1) {
  const p0: P = { x: cx - tx * along * 0.5, z: cz - tz * along * 0.5, tx, tz };
  const p1: P = { x: cx + tx * along * 0.5, z: cz + tz * along * 0.5, tx, tz };
  seg(b, p0, p1, l0, l1, yT, yT, yB, yB, us);
}

function ribbon(
  b: GeoBuilder,
  s: RoadSample[],
  i0: number,
  i1: number,
  hw: number,
  yOff: number,
  vScale: number,
  uvWorld: boolean,
  step = 1
) {
  const lats = [-hw, 0, hw];
  let rows: number[][] = [];
  let arc = 0;
  for (let i = i0; i <= i1; i += step) {
    const q = s[i];
    if (i > i0) arc += Math.hypot(q.x - s[Math.max(i0, i - step)].x, q.z - s[Math.max(i0, i - step)].z);
    const rx = -q.tz,
      rz = q.tx;
    const row = lats.map((l, k) => {
      const x = q.x + rx * l,
        z = q.z + rz * l;
      const u = uvWorld ? x / 3 : k / 2;
      const v = uvWorld ? z / 3 : arc / vScale;
      return b.vert(x, q.h + q.bank * l + yOff, z, 0, 1, 0, u, v);
    });
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < 2; k++) {
      const a = rows[i][k],
        bb = rows[i][k + 1],
        c = rows[i + 1][k + 1],
        d = rows[i + 1][k];
      b.tri(a, bb, d);
      b.tri(bb, c, d);
    }
  rows = [];
}

export function buildRoads(tex: TextureSet): RoadsSystem {
  const asphaltTex = repeatTex(tex.asphalt, 1, 1);
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: tex.asphalt,
    normalMap: tex.asphaltN,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.88,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    envMapIntensity: 0.6,
  });
  void asphaltTex;
  const dirtMat = new THREE.MeshStandardMaterial({
    map: tex.dirtRoad,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const trailMat = dirtMat.clone();
  trailMat.color = new THREE.Color(0.85, 0.82, 0.72);
  const gravelMat = new THREE.MeshStandardMaterial({
    map: tex.gravel,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: tex.rock,
    normalMap: tex.rockN,
    color: new THREE.Color(0.95, 0.9, 0.84),
    roughness: 0.95,
    envMapIntensity: 0.6,
  });
  const woodMat = new THREE.MeshStandardMaterial({ map: tex.wood, roughness: 0.9, color: new THREE.Color(0.85, 0.78, 0.7) });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xaeb4b8, metalness: 0.75, roughness: 0.42, side: THREE.DoubleSide });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x7e8387, metalness: 0.6, roughness: 0.55 });

  const roadsGroup = new THREE.Group();
  roadsGroup.name = 'Roads';
  const guardGroup = new THREE.Group();
  guardGroup.name = 'Guardrails';
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'Bridges';
  const vpGroup = new THREE.Group();
  vpGroup.name = 'Viewpoints';
  const colB = new GeoBuilder();

  let guardMeters = 0,
    bridgeCount = 0,
    platCount = 0;

  const allSamples: { r: number; i: number; x: number; z: number }[] = [];
  roads.forEach((r, ri) => r.s.forEach((q, i) => allSamples.push({ r: ri, i, x: q.x, z: q.z })));
  const nearOther = (ri: number, i: number, x: number, z: number, rad: number) => {
    for (const a of allSamples) {
      if (a.r === ri && Math.abs(a.i - i) < 50) continue;
      if (Math.abs(a.x - x) < rad && Math.abs(a.z - z) < rad && Math.hypot(a.x - x, a.z - z) < rad) return true;
    }
    return false;
  };

  roads.forEach((road: RoadBuilt, ri) => {
    const { def, s, halfW } = road;
    const n = s.length;
    // --- collision ribbon
    {
      const cs: number[][] = [];
      for (let i = 0; i < n; i += 3) {
        const q = s[i];
        const rx = -q.tz,
          rz = q.tx;
        cs.push([
          colB.vert(q.x - rx * halfW, q.h, q.z - rz * halfW, 0, 1, 0, 0, 0),
          colB.vert(q.x + rx * halfW, q.h, q.z + rz * halfW, 0, 1, 0, 0, 0),
        ]);
      }
      for (let i = 0; i < cs.length - 1; i++) {
        colB.tri(cs[i][0], cs[i][1], cs[i + 1][0]);
        colB.tri(cs[i][1], cs[i + 1][1], cs[i + 1][0]);
      }
    }
    // --- surface runs between bridges
    const runs: [number, number][] = [];
    let start = 0;
    for (const br of road.bridges) {
      runs.push([start, br.i0]);
      start = br.i1;
    }
    runs.push([start, n - 1]);
    const surf = new GeoBuilder();
    const shoulder = new GeoBuilder();
    for (const [a, b] of runs) {
      if (b - a < 2) continue;
      const vs = def.kind === 'asphalt' ? 14 : def.kind === 'dirt' ? 6 : 4;
      ribbon(surf, s, a, b, halfW, 0.08, vs, false);
      if (def.kind === 'asphalt') ribbon(shoulder, s, a, b, halfW + 1.1, 0.05, 1, true);
      else ribbon(shoulder, s, a, b, halfW + 0.55, 0.045, 1, true);
    }
    const mat = def.kind === 'asphalt' ? asphaltMat : def.kind === 'dirt' ? dirtMat : trailMat;
    const mesh = new THREE.Mesh(surf.build(), mat);
    mesh.name = `Road_${def.id}`;
    mesh.receiveShadow = true;
    mesh.userData = { road: def.name, category: def.category, kind: def.kind, existing: !!def.existing };
    const sh = new THREE.Mesh(shoulder.build(), def.kind === 'asphalt' ? gravelMat : dirtMat);
    sh.name = `RoadShoulder_${def.id}`;
    sh.receiveShadow = true;
    roadsGroup.add(sh, mesh);

    // --- guardrails
    if (!def.noGuard && def.kind !== 'trail') {
      const Lr = halfW + 1.0,
        Lf = halfW + 7;
      for (const sd of [-1, 1]) {
        const flag = new Array(n).fill(false);
        for (let i = 0; i < n; i++) {
          const q = s[i];
          if (q.bridge) continue;
          const rx = -q.tz * sd,
            rz = q.tx * sd;
          const drop = q.h - groundY(q.x + rx * Lf, q.z + rz * Lf);
          const dropNear = q.h - groundY(q.x + rx * (halfW + 3), q.z + rz * (halfW + 3));
          if (drop > 4.2 || dropNear > 2.4) flag[i] = true;
        }
        // fill gaps, drop short runs, remove near junctions
        for (let i = 1; i < n - 1; i++)
          if (!flag[i]) {
            let j = i;
            while (j < n && !flag[j]) j++;
            if (j < n && j - i <= 8 && flag[i - 1]) for (let k = i; k < j; k++) flag[k] = true;
          }
        let i = 0;
        const rail = new GeoBuilder();
        const posts = new GeoBuilder();
        while (i < n) {
          if (!flag[i]) {
            i++;
            continue;
          }
          let j = i;
          while (j + 1 < n && flag[j + 1]) j++;
          // trim ends near junctions
          let a = i,
            b = j;
          while (a < b && nearOther(ri, a, s[a].x, s[a].z, halfW + 7)) a++;
          while (b > a && nearOther(ri, b, s[b].x, s[b].z, halfW + 7)) b--;
          if (b - a >= 10) {
            guardMeters += b - a;
            const prof: [number, number][] = [
              [0, 0.42],
              [0.03, 0.5],
              [0.0, 0.58],
              [0.0, 0.62],
              [0.04, 0.7],
              [0.0, 0.78],
              [0.0, 0.84],
            ];
            const rows: number[][] = [];
            for (let k = a; k <= b; k++) {
              const q = s[k];
              const rx = -q.tz * sd,
                rz = q.tx * sd;
              rows.push(
                prof.map(([lo, up], pi) => {
                  const l = Lr + lo;
                  return rail.vert(q.x + rx * l, q.h + q.bank * sd * l + up, q.z + rz * l, rx, 0.2, rz, k * 0.25, pi * 0.1);
                })
              );
            }
            for (let k = 0; k < rows.length - 1; k++)
              for (let pi = 0; pi < prof.length - 1; pi++) rail.quad(rows[k][pi], rows[k + 1][pi], rows[k + 1][pi + 1], rows[k][pi + 1]);
            for (let k = a; k <= b; k += 4) {
              const q = s[k];
              const rx = -q.tz * sd,
                rz = q.tx * sd;
              const l = Lr + 0.14;
              const px = q.x + rx * l,
                pz = q.z + rz * l;
              const py = q.h + q.bank * sd * l;
              box(posts, px, pz, q.tx, q.tz, 0.13, -0.065, 0.065, py - 0.6, py + 0.78);
            }
          }
          i = j + 1;
        }
        if (rail.count) {
          const m = new THREE.Mesh(rail.build(), railMat);
          m.name = `Guardrail_${def.id}_${sd < 0 ? 'L' : 'R'}`;
          m.castShadow = true;
          const pm = new THREE.Mesh(posts.build(), postMat);
          pm.name = `GuardrailPosts_${def.id}_${sd < 0 ? 'L' : 'R'}`;
          pm.castShadow = true;
          guardGroup.add(m, pm);
        }
      }
    }

    // --- bridges
    for (const br of road.bridges) {
      bridgeCount++;
      const stoneB = new GeoBuilder();
      const woodB = new GeoBuilder();
      const deckTop = new GeoBuilder();
      const wooden = def.kind !== 'asphalt';
      const hw = wooden ? halfW + 0.35 : halfW + 0.9;
      const len = br.i1 - br.i0;
      const stepK = wooden ? 1 : 1;
      for (let k = br.i0; k < br.i1; k += stepK) {
        const k2 = Math.min(br.i1, k + stepK);
        const q0 = s[k],
          q1 = s[k2];
        const u0 = (k - br.i0) / len,
          u1 = (k2 - br.i0) / len;
        if (wooden) {
          seg(woodB, q0, q1, -hw, hw, q0.h, q1.h, q0.h - 0.32, q1.h - 0.32, 1.6);
        } else {
          const th = (u: number) => 0.7 + 2.6 * Math.pow(2 * u - 1, 2);
          seg(stoneB, q0, q1, -hw, hw, q0.h, q1.h, q0.h - th(u0), q1.h - th(u1), 3);
          // parapets
          seg(stoneB, q0, q1, hw - 0.5, hw, q0.h + 1.05, q1.h + 1.05, q0.h, q1.h, 2);
          seg(stoneB, q0, q1, -hw, -hw + 0.5, q0.h + 1.05, q1.h + 1.05, q0.h, q1.h, 2);
        }
      }
      if (!wooden) {
        ribbon(deckTop, s, br.i0, br.i1, halfW, 0.04, 14, false);
        // abutments
        for (const [ia, ib] of [
          [br.i0, br.i0 + 4],
          [br.i1 - 4, br.i1],
        ]) {
          const qa = s[ia],
            qb = s[ib];
          let low = 1e9;
          for (const q of [qa, qb])
            for (const l of [-hw - 0.6, 0, hw + 0.6]) low = Math.min(low, groundY(q.x - q.tz * l, q.z + q.tx * l));
          seg(stoneB, qa, qb, -hw - 0.4, hw + 0.4, qa.h - 0.2, qb.h - 0.2, low - 1.8, low - 1.8, 3);
        }
      } else {
        // rails + posts + trestles
        for (let k = br.i0; k <= br.i1; k += 2) {
          const q = s[k];
          for (const sd of [-1, 1]) {
            const l = sd * (hw - 0.07);
            box(woodB, q.x - q.tz * l, q.z + q.tx * l, q.tx, q.tz, 0.12, -0.06, 0.06, q.h, q.h + 1.1);
          }
        }
        for (let k = br.i0; k < br.i1; k++) {
          const q0 = s[k],
            q1 = s[Math.min(br.i1, k + 1)];
          for (const sd of [-1, 1]) {
            const la = sd * (hw - 0.07);
            seg(woodB, q0, q1, la - 0.03, la + 0.03, q0.h + 1.1, q1.h + 1.1, q0.h + 1.02, q1.h + 1.02, 1);
            seg(woodB, q0, q1, la - 0.025, la + 0.025, q0.h + 0.62, q1.h + 0.62, q0.h + 0.56, q1.h + 0.56, 1);
          }
        }
        for (let k = br.i0 + 2; k < br.i1 - 1; k += 6) {
          const q = s[k];
          for (const sd of [-1, 1]) {
            const l = sd * (hw - 0.3);
            const gx = q.x - q.tz * l,
              gz = q.z + q.tx * l;
            box(woodB, gx, gz, q.tx, q.tz, 0.26, -0.13, 0.13, groundY(gx, gz) - 0.8, q.h - 0.3);
          }
        }
        // stone abutments on the banks
        for (const k of [br.i0, br.i1]) {
          const q = s[k];
          let low = 1e9;
          for (const l of [-hw, 0, hw]) low = Math.min(low, groundY(q.x - q.tz * l, q.z + q.tx * l));
          box(stoneB, q.x, q.z, q.tx, q.tz, 1.6, -hw - 0.1, hw + 0.1, low - 1.2, q.h - 0.25, 2);
        }
      }
      const grp = new THREE.Group();
      grp.name = `Bridge_${def.id}_${bridgeCount}`;
      grp.userData = { type: wooden ? 'wooden footbridge / timber bridge' : 'stone arch road bridge', road: def.name };
      if (stoneB.count) {
        const m = new THREE.Mesh(stoneB.build(), stoneMat);
        m.name = 'masonry';
        m.castShadow = m.receiveShadow = true;
        grp.add(m);
      }
      if (woodB.count) {
        const m = new THREE.Mesh(woodB.build(), woodMat);
        m.name = 'timber';
        m.castShadow = m.receiveShadow = true;
        grp.add(m);
      }
      if (deckTop.count) {
        const m = new THREE.Mesh(deckTop.build(), asphaltMat);
        m.name = 'deck_surface';
        m.receiveShadow = true;
        grp.add(m);
      }
      bridgeGroup.add(grp);
    }

    // --- viewpoint platforms
    if (def.platformEnd) {
      platCount++;
      const e = s[n - 1];
      const prev = s[Math.max(0, n - 12)];
      const entry = Math.atan2(prev.z - e.z, prev.x - e.x);
      const g = new THREE.CircleGeometry(8.3, 48);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 3, pos.getZ(i) / 3);
      const disc = new THREE.Mesh(g, def.kind === 'asphalt' ? gravelMat : gravelMat);
      disc.position.set(e.x, e.h + 0.07, e.z);
      disc.name = `ViewpointPlatform_${def.id}`;
      disc.receiveShadow = true;
      const wb = new GeoBuilder();
      const R = 7.7;
      const a0 = entry + 0.7,
        a1 = entry + Math.PI * 2 - 0.7;
      const segs = 34;
      let prevP: [number, number] | null = null;
      for (let k = 0; k <= segs; k++) {
        const ang = a0 + ((a1 - a0) * k) / segs;
        const px = e.x + Math.cos(ang) * R,
          pz = e.z + Math.sin(ang) * R;
        box(wb, px, pz, -Math.sin(ang), Math.cos(ang), 0.2, -0.1, 0.1, e.h - 0.4, e.h + 1.15);
        if (prevP) {
          const dx = px - prevP[0],
            dz = pz - prevP[1];
          const l = Math.hypot(dx, dz);
          for (const [yo, th] of [
            [1.1, 0.05],
            [0.62, 0.04],
          ])
            box(wb, (px + prevP[0]) / 2, (pz + prevP[1]) / 2, dx / l, dz / l, l, -0.05, 0.05, e.h + yo - th * 2, e.h + yo);
        }
        prevP = [px, pz];
      }
      const rails = new THREE.Mesh(wb.build(), woodMat);
      rails.name = `ViewpointRail_${def.id}`;
      rails.castShadow = true;
      vpGroup.add(disc, rails);
    }
  });

  const collision = new THREE.Mesh(colB.build(), new THREE.MeshBasicMaterial({ color: 0xffaa00, wireframe: true, side: THREE.DoubleSide }));
  collision.name = 'COL_Roads';
  collision.visible = false;
  collision.userData.collision = true;
  void riverDistAt;

  return { roads: roadsGroup, guardrails: guardGroup, bridges: bridgeGroup, viewpoints: vpGroup, collision, stats: { guardrailMeters: guardMeters, bridges: bridgeCount, platforms: platCount } };
}
