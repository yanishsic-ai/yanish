import * as THREE from 'three';
import { Rng, TAU, lerp, tileNoise } from './util';

/* ------------------------------------------------------------------ */
/* Procedural texture painters. Everything is generated at load time   */
/* (no external assets) and every tile is seamless.                    */
/* ------------------------------------------------------------------ */

type Ctx = CanvasRenderingContext2D;
export interface TexPair {
  map: THREE.Texture;
  bump: THREE.Texture;
}

function cv(S: number, h = S) {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = h;
  return c;
}
const rgb = (r: number, g: number, b: number, a = 1) =>
  `rgba(${Math.max(0, Math.min(255, r)) | 0},${Math.max(0, Math.min(255, g)) | 0},${Math.max(0, Math.min(255, b)) | 0},${a})`;

function finish(c: HTMLCanvasElement): TexPair {
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;
  return { map, bump };
}

function wrap(ctx: Ctx, S: number, x: number, y: number, m: number, fn: () => void) {
  for (const dx of [-S, 0, S])
    for (const dy of [-S, 0, S]) {
      if (x + dx < -m || x + dx > S + m || y + dy < -m || y + dy > S + m) continue;
      ctx.save();
      ctx.translate(dx, dy);
      fn();
      ctx.restore();
    }
}

function blots(ctx: Ctx, S: number, rng: Rng, n: number, rmin: number, rmax: number, color: (a: number) => string, amin = 0.04, amax = 0.12) {
  for (let i = 0; i < n; i++) {
    const x = rng.next() * S,
      y = rng.next() * S,
      r = rng.range(rmin, rmax);
    const a = rng.range(amin, amax);
    wrap(ctx, S, x, y, r, () => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color(a));
      g.addColorStop(1, color(0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    });
  }
}

/* ----------------------------- wood ------------------------------- */
export function makeWood(o: { base: [number, number, number]; rows: number; gray?: number; moss?: number; seed: number; size?: number }): TexPair {
  const S = o.size ?? 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(o.seed);
  const ph = S / o.rows;
  const gray = o.gray ?? 0;
  for (let r = 0; r < o.rows; r++) {
    const y = r * ph;
    const j = 0.72 + rng.next() * 0.5;
    let [R, G, B] = o.base;
    const av = (R + G + B) / 3;
    const gm = gray * rng.next();
    R = lerp(R, av * 1.02, gm) * j;
    G = lerp(G, av * 1.0, gm) * j;
    B = lerp(B, av * 0.98, gm) * j;
    ctx.fillStyle = rgb(R, G, B);
    ctx.fillRect(0, y, S, ph + 1);
    for (let k = 0; k < 16; k++) {
      const f = 1 + rng.int(0, 3),
        p0 = rng.next() * TAU,
        yy = y + rng.next() * ph,
        amp = ph * 0.06 * rng.next();
      ctx.strokeStyle = rng.next() < 0.7 ? rgb(25, 15, 8, 0.06 + rng.next() * 0.16) : rgb(235, 215, 175, 0.03 + rng.next() * 0.07);
      ctx.lineWidth = 0.6 + rng.next() * 1.5;
      ctx.beginPath();
      for (let x = 0; x <= S; x += 8) {
        const y2 = yy + Math.sin((x / S) * TAU * f + p0) * amp;
        if (x === 0) ctx.moveTo(x, y2);
        else ctx.lineTo(x, y2);
      }
      ctx.stroke();
    }
    if (rng.next() < 0.3) {
      const kx = rng.next() * S,
        ky = y + ph * (0.3 + rng.next() * 0.4);
      for (let q = 4; q > 0; q--) {
        ctx.strokeStyle = rgb(30, 18, 10, 0.18 + q * 0.04);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(kx, ky, q * 5 + 2, q * 2.4 + 1, 0, 0, TAU);
        ctx.stroke();
      }
    }
    const jx = rng.next() * S;
    ctx.fillStyle = rgb(8, 5, 3, 0.7);
    ctx.fillRect(jx, y, 2, ph);
    ctx.fillStyle = rgb(8, 5, 3, 0.8);
    ctx.fillRect(0, y, S, 2.5);
    ctx.fillStyle = rgb(255, 235, 200, 0.07);
    ctx.fillRect(0, y + 2.5, S, 1.5);
  }
  blots(ctx, S, rng, 70, 8, 42, (a) => rgb(150 + gray * 40, 148 + gray * 40, 140 + gray * 40, a), 0.03, 0.1);
  blots(ctx, S, rng, 22, 10, 30, (a) => rgb(10, 8, 6, a), 0.05, 0.14);
  for (let i = 0; i < 12; i++) {
    const x = rng.next() * S,
      w = 2 + rng.next() * 8,
      len = 60 + rng.next() * 260,
      y0 = rng.next() * S;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, rgb(15, 10, 6, 0));
    g.addColorStop(0.3, rgb(15, 10, 6, 0.16));
    g.addColorStop(1, rgb(15, 10, 6, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x, y0, w, len);
  }
  if (o.moss) blots(ctx, S, rng, Math.round(o.moss * 70), 6, 28, (a) => rgb(62, 88, 30, a), 0.12, 0.3);
  return finish(c);
}

/* ----------------------------- thatch ----------------------------- */
export function makeThatch(o: { base: [number, number, number]; seed: number; moss?: number }): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(o.seed);
  ctx.fillStyle = rgb(...o.base);
  ctx.fillRect(0, 0, S, S);
  const pal: [number, number, number][] = [
    [o.base[0] * 1.3, o.base[1] * 1.3, o.base[2] * 1.25],
    [o.base[0] * 0.8, o.base[1] * 0.78, o.base[2] * 0.75],
    [o.base[0] * 0.5, o.base[1] * 0.5, o.base[2] * 0.5],
    [o.base[0] * 1.5, o.base[1] * 1.45, o.base[2] * 1.3],
    [90, 80, 55],
    [130, 128, 95],
  ];
  for (let i = 0; i < 5200; i++) {
    const x = rng.next() * S,
      y = rng.next() * S,
      len = 30 + rng.next() * 90,
      ang = Math.PI / 2 + (rng.next() - 0.5) * 0.3;
    const p = pal[rng.int(0, pal.length - 1)];
    wrap(ctx, S, x, y, len, () => {
      ctx.strokeStyle = rgb(p[0], p[1], p[2], 0.3 + rng.next() * 0.45);
      ctx.lineWidth = 0.8 + rng.next() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    });
  }
  for (let y = 40; y < S; y += 128) {
    ctx.fillStyle = rgb(30, 22, 12, 0.28);
    ctx.fillRect(0, y, S, 7);
    ctx.fillStyle = rgb(230, 200, 140, 0.1);
    ctx.fillRect(0, y + 7, S, 2);
  }
  blots(ctx, S, rng, 30, 20, 60, (a) => rgb(25, 18, 10, a), 0.06, 0.16);
  blots(ctx, S, rng, 20, 20, 50, (a) => rgb(170, 165, 140, a), 0.05, 0.12);
  if (o.moss) blots(ctx, S, rng, Math.round(o.moss * 40), 14, 46, (a) => rgb(60, 90, 30, a), 0.12, 0.32);
  return finish(c);
}

export function makeShingle(seed: number): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = rgb(60, 45, 32);
  ctx.fillRect(0, 0, S, S);
  const rows = 16,
    rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = -(rng.next() * 30);
    while (x < S) {
      const w = 22 + rng.next() * 24;
      const j = 0.6 + rng.next() * 0.7;
      ctx.fillStyle = rgb(88 * j, 66 * j, 46 * j);
      ctx.fillRect(x, r * rh, w - 2, rh + 2);
      ctx.fillStyle = rgb(0, 0, 0, 0.45);
      ctx.fillRect(x + w - 2, r * rh, 2, rh);
      ctx.fillRect(x, r * rh + rh - 3, w, 3);
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = rgb(20, 12, 6, 0.2);
        ctx.beginPath();
        ctx.moveTo(x + rng.next() * w, r * rh);
        ctx.lineTo(x + rng.next() * w, r * rh + rh);
        ctx.stroke();
      }
      x += w;
    }
  }
  blots(ctx, S, rng, 40, 14, 50, (a) => rgb(135, 135, 120, a), 0.04, 0.12);
  blots(ctx, S, rng, 20, 14, 40, (a) => rgb(60, 88, 30, a), 0.1, 0.25);
  return finish(c);
}

export function makeTin(seed: number): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = rgb(120, 86, 62);
  ctx.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 32) {
    const g = ctx.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, rgb(0, 0, 0, 0.35));
    g.addColorStop(0.5, rgb(255, 220, 190, 0.18));
    g.addColorStop(1, rgb(0, 0, 0, 0.35));
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 32, S);
  }
  blots(ctx, S, rng, 60, 10, 60, (a) => rgb(140, 62, 22, a), 0.1, 0.35);
  blots(ctx, S, rng, 40, 8, 40, (a) => rgb(70, 40, 24, a), 0.1, 0.3);
  blots(ctx, S, rng, 14, 10, 30, (a) => rgb(60, 90, 35, a), 0.1, 0.25);
  return finish(c);
}

/* ----------------------------- bamboo ----------------------------- */
export function makeBambooMat(seed: number): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = rgb(40, 28, 14);
  ctx.fillRect(0, 0, S, S);
  const n = 16,
    cs = S / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const horiz = (i + j) % 2 === 0;
      for (let k = 0; k < 3; k++) {
        const j2 = 0.75 + rng.next() * 0.5;
        ctx.fillStyle = rgb(168 * j2, 130 * j2, 72 * j2);
        if (horiz) ctx.fillRect(i * cs, j * cs + k * (cs / 3) + 1, cs, cs / 3 - 2);
        else ctx.fillRect(i * cs + k * (cs / 3) + 1, j * cs, cs / 3 - 2, cs);
      }
    }
  blots(ctx, S, rng, 40, 12, 50, (a) => rgb(30, 20, 10, a), 0.06, 0.18);
  blots(ctx, S, rng, 20, 12, 40, (a) => rgb(80, 100, 40, a), 0.08, 0.2);
  return finish(c);
}

export function makeBambooPole(seed: number): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = rgb(160, 150, 78);
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const y = rng.next() * S;
    ctx.strokeStyle = rng.next() < 0.5 ? rgb(90, 90, 40, 0.25) : rgb(215, 205, 130, 0.2);
    ctx.lineWidth = 1 + rng.next() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y + (rng.next() - 0.5) * 6);
    ctx.stroke();
  }
  for (const x of [20, 276]) {
    ctx.fillStyle = rgb(60, 55, 25, 0.8);
    ctx.fillRect(x, 0, 7, S);
    ctx.fillStyle = rgb(220, 210, 140, 0.4);
    ctx.fillRect(x + 7, 0, 4, S);
  }
  blots(ctx, S, rng, 40, 8, 36, (a) => rgb(50, 70, 25, a), 0.08, 0.22);
  blots(ctx, S, rng, 30, 8, 36, (a) => rgb(60, 45, 20, a), 0.06, 0.18);
  return finish(c);
}

/* ------------------------------ bark ------------------------------ */
export function makeBark(o: { base: [number, number, number]; seed: number; rings?: boolean }): TexPair {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(o.seed);
  ctx.fillStyle = rgb(...o.base);
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < (o.rings ? 40 : 90); i++) {
    const x = rng.next() * S,
      w = 1.5 + rng.next() * 5,
      f = 1 + rng.int(0, 3),
      p = rng.next() * TAU,
      amp = 3 + rng.next() * 8;
    ctx.strokeStyle = rng.next() < 0.7 ? rgb(25, 18, 12, 0.25 + rng.next() * 0.3) : rgb(200, 190, 170, 0.12 + rng.next() * 0.15);
    ctx.lineWidth = w;
    ctx.beginPath();
    for (let y = 0; y <= S; y += 10) {
      const xx = x + Math.sin((y / S) * TAU * f + p) * amp;
      if (y === 0) ctx.moveTo(xx, y);
      else ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }
  if (o.rings) {
    for (let y = 0; y < S; y += 21) {
      ctx.fillStyle = rgb(30, 22, 14, 0.5);
      ctx.fillRect(0, y, S, 4);
      ctx.fillStyle = rgb(220, 205, 175, 0.18);
      ctx.fillRect(0, y + 4, S, 3);
    }
  }
  blots(ctx, S, rng, 60, 10, 50, (a) => rgb(165, 160, 145, a), 0.04, 0.12);
  blots(ctx, S, rng, 26, 10, 40, (a) => rgb(65, 95, 35, a), 0.08, 0.22);
  return finish(c);
}

export function makeRock(seed: number): TexPair {
  const S = 256;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = tileNoise((x / S) * 6, (y / S) * 6, 6) * 0.5 + tileNoise((x / S) * 12, (y / S) * 12, 12) * 0.3 + tileNoise((x / S) * 32, (y / S) * 32, 32) * 0.2;
      const v = 70 + n * 120;
      const i = (y * S + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v * 0.98;
      img.data[i + 2] = v * 0.92;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const rng = new Rng(seed);
  for (let i = 0; i < 18; i++) {
    ctx.strokeStyle = rgb(15, 15, 12, 0.35);
    ctx.lineWidth = 1 + rng.next() * 1.5;
    ctx.beginPath();
    let x = rng.next() * S,
      y = rng.next() * S;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rng.next() - 0.5) * 50;
      y += (rng.next() - 0.5) * 50;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finish(c);
}

export function makeCloth(base: [number, number, number], seed: number): TexPair {
  const S = 128;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = rgb(...base);
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += 2) {
    ctx.fillStyle = rgb(0, 0, 0, 0.06 + rng.next() * 0.06);
    ctx.fillRect(i, 0, 1, S);
    ctx.fillRect(0, i, S, 1);
  }
  blots(ctx, S, rng, 14, 8, 30, (a) => rgb(240, 230, 200, a), 0.05, 0.2);
  blots(ctx, S, rng, 10, 8, 30, (a) => rgb(20, 14, 8, a), 0.05, 0.2);
  return finish(c);
}

export function makeDetail(): THREE.Texture {
  const S = 512;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = tileNoise((x / S) * 8, (y / S) * 8, 8) * 0.4 + tileNoise((x / S) * 24, (y / S) * 24, 24) * 0.3 + tileNoise((x / S) * 64, (y / S) * 64, 64) * 0.3;
      const v = 150 + n * 100;
      const i = (y * S + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v * 0.97;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function makeNet(): THREE.Texture {
  const S = 256;
  const c = cv(S);
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = rgb(175, 150, 105, 1);
  ctx.lineWidth = 3;
  const n = 8,
    cs = S / n;
  for (let i = -n; i <= n * 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cs, 0);
    ctx.lineTo(i * cs + S, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i * cs, S);
    ctx.lineTo(i * cs + S, 0);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Tileable ripple normal/height data used by the water shader. */
export function makeWaterNormal(): THREE.DataTexture {
  const S = 256;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      h[y * S + x] =
        tileNoise((x / S) * 4, (y / S) * 4, 4) * 0.5 +
        tileNoise((x / S) * 8, (y / S) * 8, 8) * 0.3 +
        tileNoise((x / S) * 16, (y / S) * 16, 16) * 0.2 +
        tileNoise((x / S) * 32, (y / S) * 32, 32) * 0.12 +
        tileNoise((x / S) * 64, (y / S) * 64, 64) * 0.06;
    }
  const data = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 9;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 9;
      const i = (y * S + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + dx * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + dy * 127));
      data[i + 2] = Math.max(0, Math.min(255, h[y * S + x] * 255));
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/* ------------------------ foliage atlas --------------------------- */
export const ATLAS = { LEAF: 0, TEAK: 1, FROND: 2, FERN: 3, GRASS: 4, REED: 5, LILY: 6, PADDLE: 7 } as const;
const CELL = 512;

export interface Atlas {
  texture: THREE.DataTexture;
  rect(i: number): { u0: number; v0: number; u1: number; v1: number };
}

function leafPath(ctx: Ctx, L: number, w: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(w, -L * 0.25, w, -L * 0.72, 0, -L);
  ctx.bezierCurveTo(-w, -L * 0.72, -w, -L * 0.25, 0, 0);
  ctx.closePath();
}

function pinnate(ctx: Ctx, rng: Rng, o: { n: number; len: number; ang: number; lw: number; hue: [number, number]; sat: number; light: [number, number]; curve?: number }) {
  const bx = 256,
    by = 506,
    topY = 14;
  const ribX = (t: number) => bx + (o.curve ?? 0) * Math.sin(t * Math.PI * 0.8) * 30;
  for (let i = 0; i < o.n; i++) {
    const t = 0.03 + (i / (o.n - 1)) * 0.95;
    const ry = by - t * (by - topY);
    const rx = ribX(t);
    const len = o.len * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.07)), 0.75);
    for (const side of [-1, 1]) {
      const a = o.ang + (rng.next() - 0.5) * 0.12;
      const ex = rx + side * len * Math.cos(a);
      const ey = ry - len * Math.sin(a) + len * 0.1;
      const mx = rx + side * len * 0.5 * Math.cos(a);
      const my = ry - len * 0.5 * Math.sin(a) - len * 0.08;
      const hue = lerp(o.hue[0], o.hue[1], rng.next());
      const li = lerp(o.light[0], o.light[1], rng.next());
      ctx.strokeStyle = `hsl(${hue},${o.sat}%,${li}%)`;
      ctx.lineWidth = o.lw * (0.85 + rng.next() * 0.3);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = `hsl(${o.hue[0]},${o.sat - 10}%,${o.light[0] - 6}%)`;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  for (let t = 0; t <= 1; t += 0.05) ctx.lineTo(ribX(t), by - t * (by - topY));
  ctx.stroke();
}

export function makeFoliageAtlas(): Atlas {
  const W = CELL * 4,
    H = CELL * 2;
  const c = cv(W, H);
  const ctx = c.getContext('2d')!;
  const rng = new Rng(4242);
  const cell = (i: number, fn: () => void) => {
    ctx.save();
    ctx.translate((i % 4) * CELL, Math.floor(i / 4) * CELL);
    ctx.beginPath();
    ctx.rect(4, 4, CELL - 8, CELL - 8);
    ctx.clip();
    fn();
    ctx.restore();
  };

  // 0: dense leaf cluster (broadleaf trees, vines)
  cell(ATLAS.LEAF, () => {
    const dark = ['#1f3f18', '#25491c', '#2a5420'];
    const light = ['#3d7a2c', '#4d8f33', '#5c9c3a', '#6aa845', '#437d2f', '#7ab04a'];
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < (pass ? 120 : 90); i++) {
        const r = Math.sqrt(rng.next()) * (pass ? 190 : 215);
        const th = rng.next() * TAU;
        ctx.save();
        ctx.translate(256 + Math.cos(th) * r, 256 + Math.sin(th) * r * 0.92);
        ctx.rotate(rng.next() * TAU);
        const L = 55 + rng.next() * 50,
          w = 15 + rng.next() * 13;
        ctx.fillStyle = pass ? rng.pick(light) : rng.pick(dark);
        leafPath(ctx, L, w);
        ctx.fill();
        ctx.strokeStyle = 'rgba(190,220,120,0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -L * 0.92);
        ctx.stroke();
        ctx.restore();
      }
  });

  // 1: teak – few big obovate leaves
  cell(ATLAS.TEAK, () => {
    const cols = ['#4f7f33', '#5e9137', '#6b9c3d', '#44752e', '#799f46'];
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < 16; i++) {
        const r = Math.sqrt(rng.next()) * 150;
        const th = rng.next() * TAU;
        ctx.save();
        ctx.translate(256 + Math.cos(th) * r, 256 + Math.sin(th) * r);
        ctx.rotate(th + Math.PI / 2 + (rng.next() - 0.5) * 1.6);
        const L = 130 + rng.next() * 40,
          w = 52 + rng.next() * 18;
        ctx.fillStyle = pass ? rng.pick(cols) : '#2c5222';
        leafPath(ctx, L, w);
        ctx.fill();
        ctx.strokeStyle = 'rgba(200,225,140,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -L * 0.95);
        for (let k = 1; k < 6; k++) {
          ctx.moveTo(0, -L * k * 0.15);
          ctx.lineTo(w * 0.7, -L * (k * 0.15 + 0.12));
          ctx.moveTo(0, -L * k * 0.15);
          ctx.lineTo(-w * 0.7, -L * (k * 0.15 + 0.12));
        }
        ctx.stroke();
        ctx.restore();
      }
  });

  cell(ATLAS.FROND, () => pinnate(ctx, rng, { n: 62, len: 215, ang: 0.82, lw: 6.5, hue: [88, 112], sat: 48, light: [26, 40] }));
  cell(ATLAS.FERN, () => pinnate(ctx, rng, { n: 46, len: 140, ang: 1.05, lw: 9, hue: [85, 105], sat: 58, light: [30, 46], curve: 1 }));

  cell(ATLAS.GRASS, () => {
    for (let i = 0; i < 52; i++) {
      const x0 = 256 + rng.gauss() * 150,
        h = 160 + rng.next() * 320,
        dx = (rng.next() - 0.5) * 170,
        w = 6 + rng.next() * 6;
      ctx.fillStyle = `hsl(${70 + rng.next() * 35},${42 + rng.next() * 20}%,${24 + rng.next() * 22}%)`;
      ctx.beginPath();
      ctx.moveTo(x0 - w, 508);
      ctx.quadraticCurveTo(x0 + dx * 0.1, 508 - h * 0.6, x0 + dx, 508 - h);
      ctx.quadraticCurveTo(x0 + dx * 0.1 + 3, 508 - h * 0.6, x0 + w, 508);
      ctx.fill();
    }
  });

  cell(ATLAS.REED, () => {
    for (let i = 0; i < 12; i++) {
      const x0 = 256 + rng.gauss() * 110,
        h = 380 + rng.next() * 120,
        dx = (rng.next() - 0.5) * 70;
      ctx.fillStyle = `hsl(${75 + rng.next() * 30},${40 + rng.next() * 15}%,${28 + rng.next() * 16}%)`;
      ctx.beginPath();
      ctx.moveTo(x0 - 8, 508);
      ctx.quadraticCurveTo(x0 + dx * 0.3, 508 - h * 0.6, x0 + dx, 508 - h);
      ctx.quadraticCurveTo(x0 + dx * 0.3 + 5, 508 - h * 0.6, x0 + 8, 508);
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      const x0 = 190 + i * 65 + rng.next() * 20,
        top = 80 + rng.next() * 60;
      ctx.strokeStyle = '#5b6a2f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x0, 508);
      ctx.lineTo(x0 + 6, top + 50);
      ctx.stroke();
      ctx.fillStyle = '#4a3320';
      ctx.beginPath();
      ctx.ellipse(x0 + 6, top + 25, 11, 36, 0, 0, TAU);
      ctx.fill();
    }
  });

  cell(ATLAS.LILY, () => {
    const notch = 0.22 + rng.next() * 0.1;
    const g = ctx.createRadialGradient(256, 256, 10, 256, 256, 215);
    g.addColorStop(0, '#2f5a22');
    g.addColorStop(0.7, '#3e7a2a');
    g.addColorStop(1, '#557f32');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.arc(256, 256, 215, notch, TAU - notch);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,225,130,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const a = notch + (i / 17) * (TAU - 2 * notch);
      ctx.beginPath();
      ctx.moveTo(256, 256);
      ctx.lineTo(256 + Math.cos(a) * 210, 256 + Math.sin(a) * 210);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30,50,15,0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(256, 256, 211, notch, TAU - notch);
    ctx.stroke();
  });

  cell(ATLAS.PADDLE, () => {
    ctx.strokeStyle = '#6d8a3a';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(256, 508);
    ctx.lineTo(256, 340);
    ctx.stroke();
    const g = ctx.createLinearGradient(256, 360, 256, 20);
    g.addColorStop(0, '#2f6a2a');
    g.addColorStop(1, '#6aa842');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(256, 350);
    ctx.bezierCurveTo(30, 330, 60, 110, 256, 14);
    ctx.bezierCurveTo(452, 110, 482, 330, 256, 350);
    ctx.fill();
    ctx.strokeStyle = 'rgba(210,235,150,0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(256, 350);
    ctx.lineTo(256, 30);
    ctx.stroke();
    ctx.lineWidth = 2;
    for (let i = 1; i < 11; i++) {
      const y = 350 - i * 30;
      const wv = 190 * Math.sin(Math.PI * Math.min(1, (350 - y) / 340 + 0.12));
      ctx.beginPath();
      ctx.moveTo(256, y);
      ctx.lineTo(256 + wv * 0.9, y - 38);
      ctx.moveTo(256, y);
      ctx.lineTo(256 - wv * 0.9, y - 38);
      ctx.stroke();
    }
  });

  // Convert to an un-premultiplied DataTexture so transparent texels keep a leaf colour (no dark fringes)
  const src = ctx.getImageData(0, 0, W, H).data;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const so = y * W * 4,
      dO = (H - 1 - y) * W * 4;
    for (let x = 0; x < W * 4; x += 4) {
      const a = src[so + x + 3];
      if (a < 24) {
        data[dO + x] = 72;
        data[dO + x + 1] = 108;
        data[dO + x + 2] = 42;
      } else {
        data[dO + x] = src[so + x];
        data[dO + x + 1] = src[so + x + 1];
        data[dO + x + 2] = src[so + x + 2];
      }
      data[dO + x + 3] = a;
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return {
    texture,
    rect(i: number) {
      const col = i % 4,
        row = Math.floor(i / 4),
        p = 6;
      return {
        u0: (col * CELL + p) / W,
        u1: (col * CELL + CELL - p) / W,
        v0: 1 - ((row + 1) * CELL - p) / H,
        v1: 1 - (row * CELL + p) / H,
      };
    },
  };
}
