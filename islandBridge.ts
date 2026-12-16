import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundY } from './terrainField';
import { BRIDGE } from './coast';

/**
 * A red steel suspension bridge from the Abandoned Village island across the strait to the mainland's west beach.
 * Two portal towers, two main cables with hangers, a stiffening truss under the deck, railings and lane marks.
 * (Own design: plain portal towers, not a copy of any real bridge.)
 */
export function buildIslandBridge(): THREE.Group {
  const { z, xI, xM, xT1, xT2, deckY: Hd, W } = BRIDGE;
  const towerH = 46;
  const topY = Hd + towerH;
  const midY = Hd + 12; // main cable height at midspan
  const cz = W / 2 + 1.4; // cables run just outside the deck edge

  const red: THREE.BufferGeometry[] = [];
  const asphalt: THREE.BufferGeometry[] = [];
  const concrete: THREE.BufferGeometry[] = [];
  const paint: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];

  const box = (list: THREE.BufferGeometry[], cx: number, cy: number, cz_: number, sx: number, sy: number, sz: number, rz = 0, ry = 0) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(cx, cy, cz_);
    list.push(g);
  };

  const x0 = xI,
    x1 = xM,
    L = x1 - x0; // xI is the more negative x (island), xM the mainland end
  const cx = (x0 + x1) / 2;

  // ---- deck
  box(asphalt, cx, Hd - 0.9, z, L, 1.0, W - 1.6);
  for (const s of [-1, 1]) {
    box(red, cx, Hd - 1.0, z + s * (W / 2 - 0.4), L, 2.6, 0.8); // edge girder
    box(red, cx, Hd + 1.1, z + s * (W / 2 - 0.25), L, 0.18, 0.18); // railing top
    box(red, cx, Hd + 0.55, z + s * (W / 2 - 0.25), L, 0.12, 0.12); // railing mid
    for (let x = x0 + 1; x < x1; x += 3) box(red, x, Hd + 0.55, z + s * (W / 2 - 0.25), 0.14, 1.1, 0.14);
    box(concrete, cx, Hd + 0.12, z + s * (W / 2 + 0.5), L, 0.25, 0.9); // kerb / footway
  }
  // lane marks
  for (let x = x0 + 3; x < x1 - 3; x += 7) box(dark, x, Hd - 0.38, z, 3.2, 0.03, 0.22);
  // stiffening truss under the deck
  box(red, cx, Hd - 5.0, z - (W / 2 - 0.4), L, 0.5, 0.5);
  box(red, cx, Hd - 5.0, z + (W / 2 - 0.4), L, 0.5, 0.5);
  const bay = 7;
  for (let x = x0; x < x1 - 0.1; x += bay) {
    const a = Math.atan2(3.6, bay);
    for (const s of [-1, 1]) {
      const zz = z + s * (W / 2 - 0.4);
      box(red, x + bay / 2, Hd - 3.1, zz, Math.hypot(bay, 3.6), 0.28, 0.28, (x / bay) % 2 ? a : -a);
      box(red, x, Hd - 3.1, zz, 0.3, 3.8, 0.3);
    }
    box(red, x, Hd - 1.9, z, 0.3, 0.3, W - 1); // cross beam
  }

  // ---- towers and piers
  const legZ = W / 2 + 1.4;
  for (const tx of [xT1, xT2]) {
    for (const s of [-1, 1]) {
      const gy = Math.min(groundY(tx, z + s * legZ), Hd) - 6;
      const h = topY - gy;
      // slightly tapering leg: two stacked boxes
      box(red, tx, gy + h * 0.3, z + s * legZ, 4.4, h * 0.6, 3.4);
      box(red, tx, gy + h * 0.8, z + s * legZ, 3.4, h * 0.4, 2.8);
      box(red, tx, topY + 0.8, z + s * legZ, 4.0, 1.6, 3.2); // cap (saddle)
      box(concrete, tx, gy + 3, z + s * legZ, 7, 6, 6); // footing
    }
    for (const f of [0.22, 0.5, 0.78, 1.0]) {
      const y = Hd + towerH * f - (f === 1 ? 1.6 : 0);
      box(red, tx, y, z, 3.4, f === 1 ? 2.4 : 1.8, 2 * legZ);
    }
    // diagonal bracing between the cross beams
    for (const [fa, fb] of [[0.22, 0.5], [0.5, 0.78]]) {
      const dy = towerH * (fb - fa),
        dz = 2 * legZ,
        len = Math.hypot(dy, dz);
      const g = new THREE.BoxGeometry(0.8, len, 0.8);
      g.rotateX(Math.atan2(dz, dy));
      g.translate(tx, Hd + towerH * (fa + fb) / 2, z);
      red.push(g);
    }
    // pier under the deck
    const g0 = groundY(tx, z) - 6;
    box(concrete, tx, (g0 + Hd - 2.2) / 2, z, 6, Hd - 2.2 - g0, W - 2);
  }

  // ---- abutments (rock-coloured anchor blocks where the deck meets the ground)
  for (const [ax, dir] of [[x0, 1], [x1, -1]] as [number, number][]) {
    const ex = ax + dir * 7;
    const gy = Math.min(groundY(ex, z), Hd) - 8;
    box(concrete, ex, (gy + Hd - 1.4) / 2, z, 16, Hd - 1.4 - gy, W + 5);
    box(concrete, ex, Hd + 1.2, z + (W / 2 + 1.1), 16, 2.4, 0.8);
    box(concrete, ex, Hd + 1.2, z - (W / 2 + 1.1), 16, 2.4, 0.8);
  }

  // ---- main cables + hangers
  const cableAt = (x: number) => {
    const u = (x - xT1) / (xT2 - xT1);
    return topY - (topY - midY) * 4 * u * (1 - u);
  };
  const tube = (pts: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.max(12, pts.length * 3), r, 8, false);
  for (const s of [-1, 1]) {
    const zz = z + s * cz;
    const main: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const x = xT1 + ((xT2 - xT1) * i) / 40;
      main.push(new THREE.Vector3(x, cableAt(x), zz));
    }
    red.push(tube(main, 0.62));
    // side spans run down to the abutments
    const ya = Hd + 7;
    red.push(tube([new THREE.Vector3(xT1, topY, zz), new THREE.Vector3((xT1 + x0 + 8) / 2, (topY + ya) / 2 - 1.2, zz), new THREE.Vector3(x0 + 8, ya, zz)], 0.55));
    red.push(tube([new THREE.Vector3(xT2, topY, zz), new THREE.Vector3((xT2 + x1 - 8) / 2, (topY + ya) / 2 - 1.2, zz), new THREE.Vector3(x1 - 8, ya, zz)], 0.55));
    // hangers
    for (let x = xT1 + 10; x < xT2 - 5; x += 10) {
      const y1 = cableAt(x),
        y0 = Hd + 1.0;
      const g = new THREE.CylinderGeometry(0.12, 0.12, y1 - y0, 5);
      g.translate(x, (y1 + y0) / 2, zz);
      red.push(g);
    }
    for (const [sx, sx1] of [[x0 + 8, xT1], [xT2, x1 - 8]]) {
      for (let k = 1; k <= 3; k++) {
        const x = sx + ((sx1 - sx) * k) / 4;
        const t = (x - sx) / (sx1 - sx);
        const y1 = sx < xT1 ? topY + (Hd + 7 - topY) * (1 - t) - 1.2 * 4 * t * (1 - t) : topY + (Hd + 7 - topY) * t - 1.2 * 4 * t * (1 - t);
        const y0 = Hd + 1.0;
        if (y1 - y0 < 1) continue;
        const g = new THREE.CylinderGeometry(0.1, 0.1, y1 - y0, 5);
        g.translate(x, (y1 + y0) / 2, zz);
        red.push(g);
      }
    }
  }

  const grp = new THREE.Group();
  grp.name = 'Island_Bridge';
  const mk = (list: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    const g = mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q)));
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
  };
  mk(red, new THREE.MeshStandardMaterial({ color: 0xb8321f, roughness: 0.5, metalness: 0.35 }), 'Bridge_Steel');
  mk(asphalt, new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.92, metalness: 0 }), 'Bridge_Deck');
  mk(concrete, new THREE.MeshStandardMaterial({ color: 0x9d998d, roughness: 0.95, metalness: 0 }), 'Bridge_Concrete');
  mk(dark, new THREE.MeshStandardMaterial({ color: 0xe9d36a, roughness: 0.8, metalness: 0 }), 'Bridge_Lane');
  void paint;
  return grp;
}
