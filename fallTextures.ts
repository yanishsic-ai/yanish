import * as THREE from 'three';
import { smooth, tfbm, tnoise, tworley, rng, lerp } from './noise';

type Out = [number, number, number, number];

function makeData(
  w: number,
  h: number,
  fn: (u: number, v: number, o: Out) => void,
  srgb: boolean,
  aniso = 8,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  const o: Out = [0, 0, 0, 1];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      fn(i / w, j / h, o);
      const k = (j * w + i) * 4;
      data[k] = Math.max(0, Math.min(255, o[0] * 255));
      data[k + 1] = Math.max(0, Math.min(255, o[1] * 255));
      data[k + 2] = Math.max(0, Math.min(255, o[2] * 255));
      data[k + 3] = Math.max(0, Math.min(255, o[3] * 255));
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const mix3 = (a: number[], b: number[], t: number): [number, number, number] => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export function rockTexture(size = 1024) {
  return makeData(
    size,
    size,
    (u, v, o) => {
      const [f1, f2] = tworley(u, v, 7, 3);
      const crack = smooth(0.0, 0.14, f2 - f1);
      const [g1, g2] = tworley(u, v, 19, 8);
      const crack2 = smooth(0.0, 0.09, g2 - g1);
      const n = tfbm(u, v, 4, 5, 11);
      const n2 = tfbm(u, v, 28, 3, 5);
      const strat = tfbm(u, v, 2, 3, 31, 16);
      let h = 0.42 * n + 0.2 * n2 + 0.28 * strat + 0.1 * f1;
      h = h * (0.5 + 0.5 * crack) * (0.78 + 0.22 * crack2);
      const shade = 0.32 + 0.9 * h;
      const c = mix3([0.5, 0.45, 0.38], [0.36, 0.4, 0.4], tfbm(u, v, 3, 3, 77));
      o[0] = c[0] * shade;
      o[1] = c[1] * shade;
      o[2] = c[2] * shade;
      o[3] = Math.min(1, h * 1.5);
    },
    true,
  );
}

export function mossTexture(size = 512) {
  return makeData(
    size,
    size,
    (u, v, o) => {
      const n = tfbm(u, v, 8, 5, 2);
      const n2 = tfbm(u, v, 64, 3, 9);
      const n3 = tfbm(u, v, 160, 2, 4);
      const h = 0.5 * n + 0.35 * n2 + 0.15 * n3;
      const c = mix3([0.07, 0.19, 0.045], [0.33, 0.5, 0.12], Math.min(1, h * 1.35));
      const sp = 0.85 + 0.3 * n3;
      o[0] = c[0] * sp;
      o[1] = c[1] * sp;
      o[2] = c[2] * sp;
      o[3] = h;
    },
    true,
  );
}

export function dirtTexture(size = 512) {
  return makeData(
    size,
    size,
    (u, v, o) => {
      const n = tfbm(u, v, 6, 5, 21);
      const n2 = tfbm(u, v, 48, 3, 22);
      const [f1] = tworley(u, v, 36, 5);
      const peb = smooth(0.42, 0.18, f1);
      const base = mix3([0.2, 0.13, 0.08], [0.38, 0.27, 0.17], n);
      const pc = mix3(base, [0.5, 0.46, 0.4], peb * 0.7);
      const k = 0.8 + 0.4 * n2;
      o[0] = pc[0] * k;
      o[1] = pc[1] * k;
      o[2] = pc[2] * k;
      o[3] = Math.min(1, 0.45 * n + 0.2 * n2 + peb * 0.5);
    },
    true,
  );
}

// Weathered plank/log texture (grain runs along v). Returns colour + bump
export function woodTextures(size = 512) {
  const bumpData = new Float32Array(size * size);
  const map = makeData(
    size,
    size,
    (u, v, o) => {
      const warp = tfbm(u, v, 3, 4, 5, 2);
      const warp2 = tfbm(u, v, 2, 3, 8, 1);
      const rings = Math.sin((u * 14 + warp * 6 + warp2 * 3) * Math.PI * 2);
      const r01 = 0.5 + 0.5 * rings;
      const fine = tfbm(u, v, 72, 3, 7, 3);
      const crackN = tfbm(u, v, 44, 2, 13, 2);
      const line = smooth(0.0, 0.035, Math.abs(crackN - 0.5));
      const tone = 0.35 * r01 + 0.65 * fine;
      let c = mix3([0.17, 0.12, 0.085], [0.46, 0.36, 0.26], tone);
      // silvery weathering
      c = mix3(c, [0.42, 0.39, 0.35], 0.35 * tfbm(u, v, 5, 3, 19, 2));
      const k = 0.55 + 0.45 * line;
      o[0] = c[0] * k;
      o[1] = c[1] * k;
      o[2] = c[2] * k;
      o[3] = 1;
      const i = Math.round(v * size) * size + Math.round(u * size);
      bumpData[i % bumpData.length] = 0.45 * fine + 0.3 * r01 + 0.25 * line;
    },
    true,
  );
  const bd = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const b = Math.max(0, Math.min(255, bumpData[i] * 255));
    bd[i * 4] = bd[i * 4 + 1] = bd[i * 4 + 2] = b;
    bd[i * 4 + 3] = 255;
  }
  const bump = new THREE.DataTexture(bd, size, size, THREE.RGBAFormat);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.magFilter = THREE.LinearFilter;
  bump.generateMipmaps = true;
  bump.anisotropy = 8;
  bump.needsUpdate = true;
  return { map, bump };
}

export function barkTextures(size = 512) {
  const bumpData = new Float32Array(size * size);
  const map = makeData(
    size,
    size,
    (u, v, o) => {
      const rid = 1 - Math.abs(2 * tfbm(u, v, 9, 4, 3, 3) - 1);
      const rid2 = 1 - Math.abs(2 * tfbm(u, v, 22, 3, 8, 6) - 1);
      const h = 0.65 * rid * rid + 0.35 * rid2;
      const c = mix3([0.1, 0.075, 0.055], [0.38, 0.32, 0.26], h);
      const lichen = smooth(0.58, 0.72, tfbm(u, v, 4, 4, 55, 4));
      const g = mix3(c, [0.14, 0.26, 0.08], lichen * 0.75);
      o[0] = g[0];
      o[1] = g[1];
      o[2] = g[2];
      o[3] = 1;
      bumpData[(Math.round(v * size) * size + Math.round(u * size)) % bumpData.length] = h;
    },
    true,
  );
  const bd = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const b = Math.max(0, Math.min(255, bumpData[i] * 255));
    bd[i * 4] = bd[i * 4 + 1] = bd[i * 4 + 2] = b;
    bd[i * 4 + 3] = 255;
  }
  const bump = new THREE.DataTexture(bd, size, size, THREE.RGBAFormat);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.generateMipmaps = true;
  bump.anisotropy = 8;
  bump.needsUpdate = true;
  return { map, bump };
}

export function ropeTextures(size = 128) {
  const bd = new Uint8Array(size * size * 4);
  const map = makeData(
    size,
    size,
    (u, v, o) => {
      // u along rope, v around
      const val = 0.5 + 0.5 * Math.sin((v * 3 + u * 2) * Math.PI * 2);
      const fib = tnoise(u, v, 24, 6, 2);
      const k = 0.45 + 0.4 * val + 0.2 * fib;
      o[0] = 0.58 * k;
      o[1] = 0.46 * k;
      o[2] = 0.3 * k;
      o[3] = 1;
      const i = (Math.round(v * size) * size + Math.round(u * size)) * 4;
      const b = Math.max(0, Math.min(255, (val * 0.8 + fib * 0.2) * 255));
      if (i < bd.length) {
        bd[i] = bd[i + 1] = bd[i + 2] = b;
        bd[i + 3] = 255;
      }
    },
    true,
  );
  const bump = new THREE.DataTexture(bd, size, size, THREE.RGBAFormat);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.generateMipmaps = true;
  bump.needsUpdate = true;
  return { map, bump };
}

export function waterNormalTexture(size = 512) {
  const hgt = new Float32Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      hgt[j * size + i] =
        tfbm(u, v, 6, 5, 21) * 0.8 + (1 - Math.abs(2 * tfbm(u, v, 10, 3, 4) - 1)) * 0.5;
    }
  const d = new Uint8Array(size * size * 4);
  const S = 5.5;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const hl = hgt[j * size + ((i - 1 + size) % size)];
      const hr = hgt[j * size + ((i + 1) % size)];
      const hd = hgt[((j - 1 + size) % size) * size + i];
      const hu = hgt[((j + 1) % size) * size + i];
      let nx = (hl - hr) * S;
      let ny = (hd - hu) * S;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const k = (j * size + i) * 4;
      d[k] = (nx * 0.5 + 0.5) * 255;
      d[k + 1] = (ny * 0.5 + 0.5) * 255;
      d[k + 2] = (nz * 0.5 + 0.5) * 255;
      d[k + 3] = 255;
    }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// ---------- Canvas based alpha-cut foliage textures ----------
function canvasTex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function leafPath(ctx: CanvasRenderingContext2D, len: number, w: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(w, -len * 0.2, w * 0.9, -len * 0.7, 0, -len);
  ctx.bezierCurveTo(-w * 0.9, -len * 0.7, -w, -len * 0.2, 0, 0);
  ctx.closePath();
}

export function leafClusterTexture(seed = 3) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const r = rng(seed);
  for (let pass = 0; pass < 2; pass++) {
    const n = pass === 0 ? 55 : 70;
    for (let i = 0; i < n; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * 215;
      const cx = S / 2 + Math.cos(ang) * rad;
      const cy = S / 2 + Math.sin(ang) * rad;
      ctx.save();
      ctx.translate(cx, cy);
      // leaves point outward from cluster centre with variation
      ctx.rotate(ang + Math.PI / 2 + (r() - 0.5) * 1.6);
      const len = 70 + r() * 80;
      const w = 20 + r() * 22;
      const hue = 88 + r() * 40;
      const sat = 40 + r() * 28;
      const lig = pass === 0 ? 10 + r() * 8 : 17 + r() * 20;
      ctx.fillStyle = `hsl(${hue},${sat}%,${lig}%)`;
      leafPath(ctx, len, w);
      ctx.fill();
      ctx.strokeStyle = `hsla(${hue + 8},${sat}%,${lig + 12}%,0.65)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -len * 0.95);
      ctx.stroke();
      ctx.lineWidth = 0.8;
      for (let k = 1; k < 6; k++) {
        const y = -len * (k / 6.5);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w * 0.7 * (1 - k / 7), y - len * 0.1);
        ctx.moveTo(0, y);
        ctx.lineTo(-w * 0.7 * (1 - k / 7), y - len * 0.1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  return canvasTex(c);
}

export function frondTexture(seed = 9) {
  const W = 256;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const r = rng(seed);
  const pairs = 40;
  ctx.lineCap = 'round';
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < pairs; i++) {
      const t = 0.03 + (i / pairs) * 0.95;
      const y = H - 8 - t * (H - 22);
      const len = 112 * (1 - t * 0.78) + 8;
      const ang = ((60 - 30 * t) * Math.PI) / 180 + (r() - 0.5) * 0.1;
      const hue = 96 + r() * 24;
      const lig = 16 + r() * 16 + (1 - t) * 4;
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.rotate(side * ang);
      ctx.fillStyle = `hsl(${hue},${52 + r() * 14}%,${lig}%)`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(5, -len * 0.3, 7, -len * 0.75, 0, -len);
      ctx.bezierCurveTo(-4, -len * 0.7, -5, -len * 0.3, 0, 0);
      ctx.fill();
      ctx.strokeStyle = `hsla(${hue + 10},45%,${lig + 14}%,0.7)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -len * 0.92);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.strokeStyle = 'hsl(85,40%,22%)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(W / 2, H);
  ctx.lineTo(W / 2, 4);
  ctx.stroke();
  return canvasTex(c);
}

export function singleLeafTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.translate(S / 2, S - 6);
  const grad = ctx.createLinearGradient(0, 0, 0, -S);
  grad.addColorStop(0, 'hsl(110,50%,16%)');
  grad.addColorStop(1, 'hsl(95,55%,30%)');
  ctx.fillStyle = grad;
  leafPath(ctx, S - 12, 48);
  ctx.fill();
  ctx.strokeStyle = 'hsla(100,45%,45%,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -S * 0.85);
  ctx.stroke();
  ctx.lineWidth = 1;
  for (let k = 1; k < 6; k++) {
    const y = -S * (k / 7);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(30, y - 22);
    ctx.moveTo(0, y);
    ctx.lineTo(-30, y - 22);
    ctx.stroke();
  }
  return canvasTex(c);
}

export function cloudTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const r = rng(12);
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 70;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const rad = 28 + r() * 42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  ctx.globalCompositeOperation = 'destination-in';
  const m = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(0.7, 'rgba(0,0,0,0.6)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = m;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
