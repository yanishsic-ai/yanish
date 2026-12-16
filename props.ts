import * as THREE from 'three';
import { GeoBatch } from './batch';
import { Rng, TAU } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
export function mat4(x: number, y: number, z: number, ry = 0, s = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return _m.compose(V(x, y, z), _q, V(s, s, s)).clone();
}

let _jar: THREE.BufferGeometry | null = null;
let _barrel: THREE.BufferGeometry | null = null;
let _basket: THREE.BufferGeometry | null = null;
let _rope: THREE.BufferGeometry | null = null;

function lathe(profile: [number, number][], seg = 14) {
  const g = new THREE.LatheGeometry(
    profile.map((p) => new THREE.Vector2(p[0], p[1])),
    seg
  );
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 1.2, uv.getX(i) * 1.5);
  return g;
}

export function addJar(b: GeoBatch, x: number, y: number, z: number, s: number, rng: Rng) {
  _jar ??= lathe([[0.001, 0], [0.18, 0.02], [0.3, 0.2], [0.34, 0.42], [0.28, 0.64], [0.17, 0.76], [0.2, 0.82], [0.2, 0.86], [0.15, 0.86]]);
  const blue = rng.chance(0.4);
  const tint = blue ? new THREE.Color(0.1, 0.14, 0.26) : new THREE.Color(0.5 + rng.next() * 0.2, 0.26 + rng.next() * 0.1, 0.16);
  b.addGeo('clay', _jar, mat4(x, y, z, rng.next() * TAU, s), tint);
}
export function addBarrel(b: GeoBatch, x: number, y: number, z: number, s: number, rng: Rng, tilt = 0) {
  _barrel ??= lathe([[0.001, 0], [0.27, 0], [0.31, 0.12], [0.34, 0.45], [0.31, 0.78], [0.27, 0.9], [0.001, 0.9]], 12);
  b.addGeo('wood_dark', _barrel, mat4(x, y, z, rng.next() * TAU, s, tilt, 0), new THREE.Color(0.8 + rng.next() * 0.3, 0.8 + rng.next() * 0.3, 0.8), 1);
  for (const hy of [0.12, 0.45, 0.78]) {
    const r = hy === 0.45 ? 0.352 : 0.322;
    b.addPole('iron', V(x, y + hy * s, z), V(x, y + hy * s + 0.035 * s, z), r * s, r * s, 12, { c0: new THREE.Color(0.2, 0.17, 0.15) });
  }
}
export function addBasket(b: GeoBatch, x: number, y: number, z: number, s: number, rng: Rng) {
  _basket ??= lathe([[0.001, 0], [0.2, 0], [0.28, 0.2], [0.32, 0.38], [0.3, 0.4], [0.001, 0.4]], 10);
  b.addGeo('bamboo_mat', _basket, mat4(x, y, z, rng.next() * TAU, s), new THREE.Color(0.9, 0.85, 0.7));
}
export function addRope(b: GeoBatch, x: number, y: number, z: number, s: number) {
  _rope ??= new THREE.TorusGeometry(0.22, 0.045, 5, 14);
  b.addGeo('rope', _rope, mat4(x, y + 0.05 * s, z, 0, s, Math.PI / 2), new THREE.Color(0.55, 0.45, 0.28), 0.1);
}
export function addCrate(b: GeoBatch, x: number, y: number, z: number, sz: number, ry: number, rng: Rng, lidOpen = false) {
  const m = mat4(x, y + sz / 2, z, ry);
  const wood = rng.chance(0.5) ? 'wood_mid' : 'wood_gray';
  b.addBox(wood, sz, sz, sz, m, { c0: new THREE.Color(0.55, 0.55, 0.45), c1: new THREE.Color(1, 1, 1), uvs: 1 });
  const o = sz / 2;
  for (const [sx, sz2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const mm = mat4(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(sx * o, sz / 2, sz2 * o));
    b.addBox('beam', 0.06, sz + 0.02, 0.06, mm, {});
  }
  if (lidOpen) {
    const mm = mat4(x, y + sz, z, ry).multiply(new THREE.Matrix4().makeTranslation(sz * 0.6, 0.15, 0).multiply(new THREE.Matrix4().makeRotationZ(-1.0)));
    b.addBox('wood_dark', sz, 0.04, sz, mm, {});
  }
}
export function addLantern(b: GeoBatch, x: number, y: number, z: number, s = 1) {
  b.addBox('iron', 0.2 * s, 0.025, 0.2 * s, mat4(x, y, z), { c0: new THREE.Color(0.2, 0.2, 0.2) });
  b.addBox('iron', 0.2 * s, 0.025, 0.2 * s, mat4(x, y + 0.3 * s, z), { c0: new THREE.Color(0.2, 0.2, 0.2) });
  b.addBox('lamp', 0.13 * s, 0.26 * s, 0.13 * s, mat4(x, y + 0.15 * s, z));
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.addBox('iron', 0.015, 0.3 * s, 0.015, mat4(x + sx * 0.095 * s, y + 0.15 * s, z + sz * 0.095 * s), { c0: new THREE.Color(0.15, 0.15, 0.15) });
}
export function addNet(b: GeoBatch, x: number, y: number, z: number, w: number, h: number, ry: number, rng: Rng) {
  const sag = rng.range(0.05, 0.2);
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  const m = mat4(x, y, z, ry);
  const nx = 6,
    ny = 4;
  const v = V();
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = i / nx,
        t = j / ny;
      v.set((u - 0.5) * w, -t * h, Math.sin(u * Math.PI) * sag * (0.3 + t));
      v.applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      nor.push(0, 0, 1);
      uv.push((u * w) / 0.9, (t * h) / 0.9);
      col.push(0.8, 0.72, 0.55);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  b.addRaw('net', pos, nor, uv, col, idx);
}
export function addCloth(b: GeoBatch, key: string, x: number, y: number, z: number, w: number, h: number, ry: number, tilt = 0) {
  b.addBox(key, w, h, 0.012, mat4(x, y - h / 2, z, ry, 1, tilt, 0), { uvs: 0.7 });
}
export function addLaundry(b: GeoBatch, x0: number, z0: number, x1: number, z1: number, y: number, rng: Rng) {
  b.addBeam('rope', V(x0, y, z0), V(x1, y - 0.12, z1), 0.012, 0.012, { c0: new THREE.Color(0.4, 0.32, 0.2) });
  const L = Math.hypot(x1 - x0, z1 - z0);
  const ang = Math.atan2(-(z1 - z0), x1 - x0);
  const keys = ['cloth_red', 'cloth_ochre', 'cloth_blue', 'cloth_cream'];
  const n = Math.floor(L / 0.7);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    addCloth(b, rng.pick(keys), x0 + (x1 - x0) * t, y - 0.12 * t, z0 + (z1 - z0) * t, rng.range(0.3, 0.55), rng.range(0.5, 0.9), ang + Math.PI / 2 + rng.range(-0.3, 0.3));
  }
}
export function addWoodpile(b: GeoBatch, x: number, y: number, z: number, ry: number, rng: Rng) {
  const rows = rng.int(2, 3);
  const m = mat4(x, y, z, ry);
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < 4 - r; i++) {
      const p0 = V(-0.8, 0.12 + r * 0.2, -0.3 + i * 0.22 + r * 0.11).applyMatrix4(m);
      const p1 = V(0.8 + rng.range(-0.1, 0.1), 0.12 + r * 0.2, -0.3 + i * 0.22 + r * 0.11).applyMatrix4(m);
      b.addPole('bark_dark', p0, p1, 0.09, 0.09, 6, { bark: false, uvs: 0.5 });
    }
}
export function addFishRack(b: GeoBatch, x: number, y: number, z: number, ry: number, rng: Rng) {
  const m = mat4(x, y, z, ry);
  for (const sx of [-1.1, 1.1]) {
    b.addPole('bamboo_pole', V(sx, 0, -0.4).applyMatrix4(m), V(sx, 1.4, 0).applyMatrix4(m), 0.04, 0.035, 5);
    b.addPole('bamboo_pole', V(sx, 0, 0.4).applyMatrix4(m), V(sx, 1.4, 0).applyMatrix4(m), 0.04, 0.035, 5);
  }
  b.addPole('bamboo_pole', V(-1.3, 1.4, 0).applyMatrix4(m), V(1.3, 1.4, 0).applyMatrix4(m), 0.035, 0.035, 5);
  for (let i = 0; i < 7; i++)
    b.addBox('iron', 0.05, 0.3, 0.02, mat4(0, 0, 0).premultiply(m).multiply(new THREE.Matrix4().makeTranslation(-1 + i * 0.33 + rng.range(-0.05, 0.05), 1.2, 0)), { c0: new THREE.Color(0.55, 0.55, 0.5) });
}
export function addMooringPost(b: GeoBatch, x: number, y0: number, z: number, h: number, rng: Rng) {
  b.addPole('beam', V(x, y0, z), V(x + rng.range(-0.04, 0.04), y0 + h, z + rng.range(-0.04, 0.04)), 0.12, 0.1, 7, { c0: new THREE.Color(0.35, 0.33, 0.25), c1: new THREE.Color(0.95, 0.92, 0.85) });
  addRope(b, x, y0 + h - 0.25, z, 0.5);
}
export function addBambooFence(b: GeoBatch, terrainH: (x: number, z: number) => number, x0: number, z0: number, x1: number, z1: number, rng: Rng, h = 1.2) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.floor(L / 0.28));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t,
      z = z0 + (z1 - z0) * t;
    const gy = terrainH(x, z);
    const hh = h * rng.range(0.85, 1.1);
    b.addPole('bamboo_pole', V(x, gy - 0.15, z), V(x + rng.range(-0.02, 0.02), gy + hh, z), 0.03, 0.026, 5, { c0: new THREE.Color(0.7, 0.7, 0.5) });
  }
  for (const hy of [0.35, 0.8]) {
    b.addPole('bamboo_pole', V(x0, terrainH(x0, z0) + hy, z0), V(x1, terrainH(x1, z1) + hy, z1), 0.025, 0.025, 5);
  }
}
export function addFallenLog(b: GeoBatch, x: number, y: number, z: number, len: number, r: number, ry: number) {
  const d = V(Math.cos(ry), 0, -Math.sin(ry));
  const pts = [V(x - (d.x * len) / 2, y + r * 0.6, z - (d.z * len) / 2), V(x, y + r * 0.5, z), V(x + (d.x * len) / 2, y + r * 0.7, z + (d.z * len) / 2)];
  b.addTube('bark_dark', pts, [r, r * 0.9, r * 0.75], 7, { bark: true });
}
export function addBranchPile(b: GeoBatch, x: number, y: number, z: number, rng: Rng) {
  for (let i = 0; i < 4; i++) {
    const a = rng.next() * TAU,
      l = rng.range(0.8, 1.8);
    b.addPole('bark_dark', V(x, y + 0.05, z), V(x + Math.cos(a) * l, y + 0.15 + rng.next() * 0.3, z + Math.sin(a) * l), 0.035, 0.015, 4, { bark: false, uvs: 0.4 });
  }
}
