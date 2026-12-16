import * as THREE from 'three';
import { clamp, mulberry32, noise2, smoothstep } from './noise';

type Ctx = CanvasRenderingContext2D;

function cv(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return { c, ctx };
}

function finish(c: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: boolean; aniso?: number } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat !== false) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = opts.aniso ?? 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** seamlessly tiling fbm in [0,1] */
function tileFbm(S: number, freq: number, oct: number, seed: number, ridge = false): Float32Array {
  const out = new Float32Array(S * S);
  const off = seed * 37.7;
  const sample = (x: number, y: number) => {
    let a = 1,
      f = freq,
      s = 0,
      n = 0;
    for (let o = 0; o < oct; o++) {
      let v = noise2(x * f + off + o * 11, y * f + off - o * 5);
      if (ridge) v = 1 - Math.abs(v) * 2 + 0.0;
      s += v * a;
      n += a;
      a *= 0.5;
      f *= 2;
    }
    return s / n;
  };
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S,
        v = y / S;
      const a = sample(u, v),
        b = sample(u - 1, v),
        c = sample(u, v - 1),
        d = sample(u - 1, v - 1);
      let val = a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
      val = ridge ? val : val * 0.5 + 0.5;
      out[y * S + x] = clamp(val, 0, 1);
    }
  return out;
}

function fromField(S: number, fn: (i: number, x: number, y: number) => [number, number, number]) {
  const { c, ctx } = cv(S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const [r, g, b] = fn(i, x, y);
      img.data[i * 4] = clamp(r, 0, 255);
      img.data[i * 4 + 1] = clamp(g, 0, 255);
      img.data[i * 4 + 2] = clamp(b, 0, 255);
      img.data[i * 4 + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

function normalFromHeight(S: number, h: Float32Array, strength: number) {
  const { c, ctx } = cv(S);
  const img = ctx.createImageData(S, S);
  const H = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx / l) * 127.5 + 127.5;
      img.data[i + 1] = (-dy / l) * 127.5 + 127.5;
      img.data[i + 2] = (1 / l) * 127.5 + 127.5;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// ---------------------------------------------------------------------------------------------

export interface TextureSet {
  rock: THREE.CanvasTexture;
  rockN: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  forest: THREE.CanvasTexture;
  gravel: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  asphaltN: THREE.CanvasTexture;
  dirtRoad: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  barkN: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  pineSpray: THREE.CanvasTexture;
  firSpray: THREE.CanvasTexture;
  pineBillboard: THREE.CanvasTexture;
  broadleaf: THREE.CanvasTexture;
  broadleafBillboard: THREE.CanvasTexture;
  bambooLeaf: THREE.CanvasTexture;
  bambooBillboard: THREE.CanvasTexture;
  culm: THREE.CanvasTexture;
  grassBlade: THREE.CanvasTexture;
  fern: THREE.CanvasTexture;
  bushLeaf: THREE.CanvasTexture;
  flowers: THREE.CanvasTexture[];
  cloud: THREE.CanvasTexture;
  fog: THREE.CanvasTexture;
  soft: THREE.CanvasTexture;
  beam: THREE.CanvasTexture;
}

export function makeTextures(): TextureSet {
  const S = 256;
  // ---- rock
  const rockH = tileFbm(S, 3, 5, 1);
  const crackH = tileFbm(S, 4, 4, 2, true);
  const strata = tileFbm(S, 2, 3, 3);
  const rockHeight = new Float32Array(S * S);
  const rockC = fromField(S, (i, _x, y) => {
    const crack = smoothstep(0.78, 0.95, crackH[i]);
    const st = Math.sin(y * 0.08 + strata[i] * 9) * 0.5 + 0.5;
    const hgt = rockH[i] * 0.7 + st * 0.18 - crack * 0.5 + 0.2;
    rockHeight[i] = hgt;
    const v = 0.34 + rockH[i] * 0.45 + st * 0.08;
    const warm = strata[i] - 0.5;
    const k = (1 - crack * 0.75) * v;
    return [(k + warm * 0.12 + 0.04) * 255, (k + warm * 0.04) * 255, (k - warm * 0.1 - 0.02) * 255];
  });
  const rock = finish(rockC);
  const rockN = finish(normalFromHeight(S, rockHeight, 5), { srgb: false });

  // ---- grass
  const g1 = tileFbm(S, 8, 4, 4);
  const g2 = tileFbm(S, 22, 3, 5);
  const grass = finish(
    fromField(S, (i) => {
      const v = g1[i] * 0.6 + g2[i] * 0.4;
      return [40 + v * 70, 78 + v * 85, 22 + v * 32];
    })
  );
  // ---- forest floor (needles, moss, soil)
  const f1 = tileFbm(S, 7, 4, 6);
  const f2 = tileFbm(S, 26, 3, 7);
  const forest = finish(
    fromField(S, (i) => {
      const v = f1[i];
      const n = f2[i];
      const moss = smoothstep(0.55, 0.75, v);
      return [34 + n * 26 - moss * 10, 62 + n * 40 + moss * 24, 22 + n * 14 - moss * 2];
    })
  );
  // ---- gravel
  const gv = tileFbm(S, 30, 3, 8);
  const gv2 = tileFbm(S, 9, 3, 9);
  const gravel = finish(
    fromField(S, (i) => {
      const v = gv[i] * 0.7 + gv2[i] * 0.3;
      return [100 + v * 80, 96 + v * 74, 88 + v * 66];
    })
  );
  // ---- dirt
  const d1 = tileFbm(S, 10, 4, 10);
  const d2 = tileFbm(S, 34, 3, 11);
  const dirt = finish(
    fromField(S, (i) => {
      const v = d1[i] * 0.65 + d2[i] * 0.35;
      return [96 + v * 70, 72 + v * 52, 46 + v * 34];
    })
  );
  // ---- asphalt (u across the road, v along)
  const as1 = tileFbm(S, 40, 3, 12);
  const as2 = tileFbm(S, 6, 3, 13);
  const asCrack = tileFbm(S, 7, 3, 14, true);
  const asH = new Float32Array(S * S);
  const asphaltC = fromField(S, (i, x) => {
    const u = x / S;
    const wear = Math.exp(-Math.pow((u - 0.3) / 0.09, 2)) + Math.exp(-Math.pow((u - 0.7) / 0.09, 2));
    const crack = smoothstep(0.9, 0.98, asCrack[i]);
    const v = 0.2 + as1[i] * 0.16 + as2[i] * 0.08 - wear * 0.035 - crack * 0.09;
    asH[i] = as1[i] - crack;
    return [v * 255 * 0.98, v * 255, v * 255 * 1.03];
  });
  // road markings painted on a separate pass: centre dashes + edge lines
  {
    const ctx = asphaltC.getContext('2d')!;
    ctx.fillStyle = 'rgba(230,226,205,0.88)';
    ctx.fillRect(S * 0.035, 0, S * 0.018, S);
    ctx.fillRect(S * 0.947, 0, S * 0.018, S);
    ctx.fillStyle = 'rgba(235,190,50,0.9)';
    ctx.fillRect(S * 0.492, 0, S * 0.016, S * 0.3);
  }
  const asphalt = finish(asphaltC);
  const asphaltN = finish(normalFromHeight(S, asH, 2), { srgb: false });
  // ---- dirt road with ruts
  const dr1 = tileFbm(S, 9, 4, 15);
  const dr2 = tileFbm(S, 40, 3, 16);
  const dirtRoad = finish(
    fromField(S, (i, x) => {
      const u = x / S;
      const rut = Math.exp(-Math.pow((u - 0.28) / 0.07, 2)) + Math.exp(-Math.pow((u - 0.72) / 0.07, 2));
      const grassMid = Math.exp(-Math.pow((u - 0.5) / 0.08, 2)) * 0.7;
      const edge = smoothstep(0.1, 0.0, u) + smoothstep(0.9, 1.0, u);
      const v = dr1[i] * 0.6 + dr2[i] * 0.4;
      const r = 130 + v * 55 - rut * 28;
      const g = 104 + v * 42 - rut * 24;
      const b = 72 + v * 28 - rut * 18;
      return [
        r * (1 - grassMid) + 70 * grassMid + (edge * 20 - 0) * -1,
        g * (1 - grassMid) + 98 * grassMid - edge * 20,
        b * (1 - grassMid) + 40 * grassMid - edge * 20,
      ];
    })
  );
  dirtRoad.anisotropy = 8;

  // ---- bark (u around trunk, v along)
  const BW = 128,
    BH = 256;
  const barkField = new Float32Array(BW * BH);
  const barkRGB = cv(BW, BH);
  {
    const img = barkRGB.ctx.createImageData(BW, BH);
    const sample = (x: number, y: number) => {
      let a = 1,
        s = 0,
        n = 0,
        f = 1;
      for (let o = 0; o < 4; o++) {
        s += a * noise2(x * 0.09 * f + o * 4.1, y * 0.007 * f + o * 2.9);
        n += a;
        a *= 0.55;
        f *= 2.2;
      }
      return s / n;
    };
    for (let y = 0; y < BH; y++)
      for (let x = 0; x < BW; x++) {
        const u = x / BW;
        const v = sample(x, y) * (1 - u) + sample(x - BW, y) * u;
        const plate = Math.sin((y + v * 80) * 0.11) * 0.5 + 0.5;
        const furrow = smoothstep(0.1, -0.35, v);
        const h = v * 0.5 + 0.5 + plate * 0.1 - furrow * 0.5;
        barkField[y * BW + x] = h;
        const k = 0.55 + v * 0.55 - furrow * 0.5;
        const i = (y * BW + x) * 4;
        img.data[i] = clamp((96 + 30 * plate) * k, 0, 255);
        img.data[i + 1] = clamp((66 + 18 * plate) * k, 0, 255);
        img.data[i + 2] = clamp((46 + 10 * plate) * k, 0, 255);
        img.data[i + 3] = 255;
      }
    barkRGB.ctx.putImageData(img, 0, 0);
  }
  const bark = finish(barkRGB.c);
  // normal for bark (non-square)
  const barkNc = cv(BW, BH);
  {
    const img = barkNc.ctx.createImageData(BW, BH);
    const H = (x: number, y: number) => barkField[clamp(y, 0, BH - 1) * BW + ((x + BW) % BW)];
    for (let y = 0; y < BH; y++)
      for (let x = 0; x < BW; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * 6;
        const dy = (H(x, y + 1) - H(x, y - 1)) * 6;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * BW + x) * 4;
        img.data[i] = (-dx / l) * 127.5 + 127.5;
        img.data[i + 1] = (-dy / l) * 127.5 + 127.5;
        img.data[i + 2] = (1 / l) * 127.5 + 127.5;
        img.data[i + 3] = 255;
      }
    barkNc.ctx.putImageData(img, 0, 0);
  }
  const barkN = finish(barkNc.c, { srgb: false });

  // ---- wood planks
  const woodC = cv(256);
  {
    const ctx = woodC.ctx;
    const r = mulberry32(21);
    for (let p = 0; p < 8; p++) {
      const y0 = (p * 256) / 8;
      const base = 0.7 + r() * 0.35;
      ctx.fillStyle = rgb(120 * base, 88 * base, 56 * base);
      ctx.fillRect(0, y0, 256, 256 / 8 - 1.5);
      for (let k = 0; k < 40; k++) {
        ctx.strokeStyle = rgb(70 * base, 48 * base, 30 * base, 0.35);
        ctx.lineWidth = 0.6 + r();
        ctx.beginPath();
        const yy = y0 + r() * 30;
        ctx.moveTo(0, yy);
        ctx.bezierCurveTo(80, yy + (r() - 0.5) * 4, 170, yy + (r() - 0.5) * 4, 256, yy + (r() - 0.5) * 3);
        ctx.stroke();
      }
    }
  }
  const wood = finish(woodC.c);

  // ---- alpha card helpers
  const rr = mulberry32(77);
  const needleLine = (ctx: Ctx, x: number, y: number, ang: number, len: number, w: number, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  };

  const makeSpray = (dense: boolean, hueShift: number) => {
    const { c, ctx } = cv(256);
    ctx.lineCap = 'round';
    // twig
    ctx.strokeStyle = rgb(70, 50, 34);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(4, 128);
    ctx.quadraticCurveTo(128, 124, 252, 128);
    ctx.stroke();
    const count = dense ? 220 : 170;
    for (let i = 0; i < count; i++) {
      const t = rr();
      const x = 6 + t * 240;
      const taper = 0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15 + 0.1) * Math.PI * 0.9 + 0.2);
      const side = rr() < 0.5 ? -1 : 1;
      const spread = dense ? 0.9 : 1.15;
      const ang = side * (spread + (rr() - 0.5) * 0.7);
      const len = (dense ? 34 : 52) * taper * (0.6 + rr() * 0.55);
      const dark = 0.55 + rr() * 0.55;
      const col = rgb((30 + hueShift) * dark, (74 + hueShift * 0.6) * dark + 18 * rr(), 34 * dark + 6, 0.98);
      needleLine(ctx, x, 128 + (rr() - 0.5) * 3, ang, len, dense ? 2.4 : 1.7, col);
    }
    return finish(c, { repeat: false });
  };
  const pineSpray = makeSpray(false, 0);
  const firSpray = makeSpray(true, -4);

  // pine billboard impostor (128x256)
  const pbC = cv(128, 256);
  {
    const ctx = pbC.ctx;
    ctx.strokeStyle = rgb(60, 44, 32);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(64, 255);
    ctx.lineTo(64, 60);
    ctx.stroke();
    const r = mulberry32(5);
    for (let tier = 0; tier < 14; tier++) {
      const t = tier / 13;
      const y = 235 - t * 215;
      const w = 52 * (1 - t * 0.9) + 8;
      for (let k = 0; k < 60; k++) {
        const side = r() < 0.5 ? -1 : 1;
        const x = 64 + side * r() * w;
        const len = 10 + r() * 20;
        const d = 0.55 + r() * 0.6;
        ctx.strokeStyle = rgb(28 * d, 70 * d + 12, 34 * d, 1);
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(64, y - 4);
        ctx.lineTo(x, y + len * 0.5 + (Math.abs(x - 64) / w) * 14);
        ctx.stroke();
      }
    }
  }
  const pineBillboard = finish(pbC.c, { repeat: false });

  // broadleaf card
  const makeLeafCard = (cols: [number, number, number][], leafN: number, size: [number, number]) => {
    const { c, ctx } = cv(256);
    const r = mulberry32(31 + leafN);
    for (let i = 0; i < leafN; i++) {
      const x = 14 + r() * 228,
        y = 14 + r() * 228;
      const col = cols[(r() * cols.length) | 0];
      const k = 0.75 + r() * 0.45;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r() * Math.PI * 2);
      ctx.fillStyle = rgb(col[0] * k, col[1] * k, col[2] * k);
      ctx.beginPath();
      const lw = size[0] * (0.7 + r() * 0.6),
        lh = size[1] * (0.7 + r() * 0.6);
      ctx.moveTo(0, -lh);
      ctx.bezierCurveTo(lw, -lh * 0.5, lw, lh * 0.4, 0, lh);
      ctx.bezierCurveTo(-lw, lh * 0.4, -lw, -lh * 0.5, 0, -lh);
      ctx.fill();
      ctx.strokeStyle = rgb(col[0] * k * 1.3, col[1] * k * 1.25, col[2] * k * 1.1, 0.55);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -lh);
      ctx.lineTo(0, lh);
      ctx.stroke();
      ctx.restore();
    }
    return finish(c, { repeat: false });
  };
  const broadleaf = makeLeafCard(
    [
      [40, 96, 30],
      [58, 118, 36],
      [30, 80, 28],
      [76, 128, 40],
    ],
    130,
    [11, 21]
  );
  const bushLeaf = makeLeafCard(
    [
      [52, 104, 34],
      [70, 128, 40],
      [38, 86, 30],
      [96, 140, 48],
    ],
    240,
    [6.5, 11]
  );
  // broadleaf billboard (crown blob)
  const bbC = cv(256);
  {
    const ctx = bbC.ctx;
    ctx.strokeStyle = rgb(70, 52, 38);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(128, 255);
    ctx.lineTo(128, 150);
    ctx.stroke();
    const r = mulberry32(12);
    for (let i = 0; i < 420; i++) {
      const a = r() * Math.PI * 2,
        d = Math.sqrt(r());
      const x = 128 + Math.cos(a) * d * 112,
        y = 108 + Math.sin(a) * d * 84;
      const k = 0.6 + r() * 0.5 + (1 - (y - 24) / 168) * 0.18;
      ctx.fillStyle = rgb(40 * k, 98 * k, 34 * k);
      ctx.beginPath();
      ctx.arc(x, y, 7 + r() * 8, 0, 7);
      ctx.fill();
    }
  }
  const broadleafBillboard = finish(bbC.c, { repeat: false });

  // bamboo leaves: thin lanceolate leaves on twigs
  const bamC = cv(256);
  {
    const ctx = bamC.ctx;
    const r = mulberry32(44);
    for (let b = 0; b < 7; b++) {
      const ang = -Math.PI / 2 + (b - 3) * 0.34;
      const bx = 128,
        by = 246;
      const L = 150 + r() * 70;
      ctx.strokeStyle = rgb(100, 120, 60);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ang) * L, by + Math.sin(ang) * L);
      ctx.stroke();
      for (let k = 0; k < 16; k++) {
        const t = 0.25 + (k / 16) * 0.75;
        const px = bx + Math.cos(ang) * L * t,
          py = by + Math.sin(ang) * L * t;
        for (const side of [-1, 1]) {
          const la = ang + side * (0.75 + r() * 0.35);
          const ll = 34 + r() * 22;
          const shade = 0.8 + r() * 0.4;
          ctx.fillStyle = rgb(92 * shade, 148 * shade, 48 * shade);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(la);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(ll * 0.5, -5.5, ll, 0);
          ctx.quadraticCurveTo(ll * 0.5, 5.5, 0, 0);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }
  const bambooLeaf = finish(bamC.c, { repeat: false });
  const bbmC = cv(128, 256);
  {
    const ctx = bbmC.ctx;
    const r = mulberry32(45);
    for (let i = 0; i < 9; i++) {
      const x = 64 + (r() - 0.5) * 34;
      ctx.strokeStyle = rgb(108, 138, 56);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + (r() - 0.5) * 8, 255);
      ctx.lineTo(x + (r() - 0.5) * 30, 90);
      ctx.stroke();
    }
    for (let i = 0; i < 160; i++) {
      const x = 64 + (r() - 0.5) * 100 * (1 - Math.abs(0.5 - r()) * 0.3);
      const y = 20 + r() * 120;
      const s = 0.8 + r() * 0.4;
      ctx.fillStyle = rgb(86 * s, 142 * s, 44 * s);
      ctx.beginPath();
      ctx.ellipse(x, y, 3, 12, (r() - 0.5) * 2.2, 0, 7);
      ctx.fill();
    }
  }
  const bambooBillboard = finish(bbmC.c, { repeat: false });

  // culm: green/yellow stalk texture (v along stalk, with nodes)
  const culmC = cv(64, 256);
  {
    const ctx = culmC.ctx;
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, rgb(70, 108, 44));
    g.addColorStop(0.35, rgb(132, 166, 72));
    g.addColorStop(0.7, rgb(104, 142, 56));
    g.addColorStop(1, rgb(66, 100, 42));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    const r = mulberry32(8);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rgb(60 + r() * 60, 90 + r() * 60, 30 + r() * 30, 0.14);
      ctx.fillRect(r() * 64, r() * 256, 1 + r() * 2, 4 + r() * 18);
    }
    ctx.fillStyle = rgb(60, 70, 34, 0.9);
    ctx.fillRect(0, 0, 64, 6);
    ctx.fillRect(0, 250, 64, 6);
    ctx.fillStyle = rgb(190, 205, 150, 0.45);
    ctx.fillRect(0, 7, 64, 3);
  }
  const culm = finish(culmC.c);

  // grass blades
  const grC = cv(128);
  {
    const ctx = grC.ctx;
    const r = mulberry32(9);
    for (let i = 0; i < 46; i++) {
      const x = 14 + r() * 100;
      const h = 55 + r() * 70;
      const lean = (r() - 0.5) * 55;
      const w = 2.4 + r() * 2.8;
      const g = ctx.createLinearGradient(0, 128, 0, 128 - h);
      const dark = 0.7 + r() * 0.5;
      g.addColorStop(0, rgb(60 * dark, 100 * dark, 34 * dark));
      g.addColorStop(0.6, rgb(104 * dark, 150 * dark, 50 * dark));
      g.addColorStop(1, rgb(170 * dark, 190 * dark, 84 * dark));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - w, 128);
      ctx.quadraticCurveTo(x - w * 0.5 + lean * 0.3, 128 - h * 0.55, x + lean, 128 - h);
      ctx.quadraticCurveTo(x + w * 0.5 + lean * 0.3, 128 - h * 0.55, x + w, 128);
      ctx.fill();
    }
  }
  const grassBlade = finish(grC.c, { repeat: false });

  // fern frond
  const fnC = cv(256);
  {
    const ctx = fnC.ctx;
    const r = mulberry32(33);
    for (let f = 0; f < 3; f++) {
      const baseAng = -Math.PI / 2 + (f - 1) * 0.65;
      const L = 190 - Math.abs(f - 1) * 25;
      let px = 128,
        py = 250;
      const pts: [number, number, number][] = [];
      for (let k = 0; k <= 30; k++) {
        const t = k / 30;
        const a = baseAng + t * t * 0.7 * (f === 1 ? 0 : f - 1);
        px += Math.cos(a) * (L / 30);
        py += Math.sin(a) * (L / 30) + t * 1.8;
        pts.push([px, py, a]);
      }
      ctx.strokeStyle = rgb(70, 100, 44);
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      pts.forEach(([x, y, a], i) => {
        if (i < 4) return;
        const t = i / 30;
        const len = 34 * Math.sin(Math.min(1, t * 1.2 + 0.1) * Math.PI * 0.75 + 0.15) + 3;
        for (const side of [-1, 1]) {
          const la = a + side * 1.15;
          const shade = 0.8 + r() * 0.35;
          ctx.fillStyle = rgb(52 * shade, 118 * shade, 38 * shade);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(la);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(len * 0.5, -4, len, 0);
          ctx.quadraticCurveTo(len * 0.5, 4, 0, 0);
          ctx.fill();
          ctx.restore();
        }
      });
    }
  }
  const fern = finish(fnC.c, { repeat: false });

  // flowers
  const flowerCols: [number, number, number][] = [
    [150, 90, 215],
    [240, 205, 50],
    [245, 245, 238],
    [235, 105, 150],
  ];
  const flowers = flowerCols.map((col, ci) => {
    const { c, ctx } = cv(128);
    const r = mulberry32(60 + ci);
    for (let i = 0; i < 12; i++) {
      const x = 16 + r() * 96;
      const h = 40 + r() * 70;
      ctx.strokeStyle = rgb(56, 100, 36);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + (r() - 0.5) * 10, 127);
      ctx.quadraticCurveTo(x, 127 - h * 0.5, x + (r() - 0.5) * 12, 127 - h);
      ctx.stroke();
    }
    // leaves
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = rgb(52 + r() * 25, 110 + r() * 30, 36);
      ctx.save();
      ctx.translate(18 + r() * 92, 126);
      ctx.rotate(-Math.PI / 2 + (r() - 0.5) * 1.6);
      ctx.beginPath();
      ctx.ellipse(10, 0, 12, 2.6, 0, 0, 7);
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < 20; i++) {
      const x = 16 + r() * 96;
      const y = 14 + r() * 62;
      const k = 0.85 + r() * 0.3;
      ctx.fillStyle = rgb(col[0] * k, col[1] * k, col[2] * k);
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + i;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 3.2, y + Math.sin(a) * 3.2, 2.7, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = rgb(250, 220, 90);
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, 7);
      ctx.fill();
    }
    return finish(c, { repeat: false });
  });

  // soft round sprite
  const softC = cv(128);
  {
    const ctx = softC.ctx;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const soft = finish(softC.c, { repeat: false });
  // cloud-puff / fog texture (cloudy noise on alpha)
  const fogN = tileFbm(256, 3, 5, 20);
  const fogC = cv(256);
  {
    const ctx = fogC.ctx;
    const img = ctx.createImageData(256, 256);
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const dx = (x - 128) / 128,
          dy = (y - 128) / 128;
        const rad = Math.max(0, 1 - Math.hypot(dx, dy));
        const a = smoothstep(0.25, 0.8, fogN[y * 256 + x]) * smoothstep(0, 0.5, rad);
        const i = (y * 256 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = a * 255;
      }
    ctx.putImageData(img, 0, 0);
  }
  const fog = finish(fogC.c, { repeat: false });
  const cloud = fog;
  // light beam gradient
  const beamC = cv(64, 256);
  {
    const ctx = beamC.ctx;
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(255,240,200,0)');
    g.addColorStop(0.5, 'rgba(255,240,200,1)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    ctx.globalCompositeOperation = 'destination-in';
    const g2 = ctx.createLinearGradient(0, 0, 0, 256);
    g2.addColorStop(0, 'rgba(0,0,0,0)');
    g2.addColorStop(0.2, 'rgba(0,0,0,1)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, 64, 256);
  }
  const beam = finish(beamC.c, { repeat: false });

  return {
    rock,
    rockN,
    grass,
    forest,
    gravel,
    dirt,
    asphalt,
    asphaltN,
    dirtRoad,
    bark,
    barkN,
    wood,
    pineSpray,
    firSpray,
    pineBillboard,
    broadleaf,
    broadleafBillboard,
    bambooLeaf,
    bambooBillboard,
    culm,
    grassBlade,
    fern,
    bushLeaf,
    flowers,
    cloud,
    fog,
    soft,
    beam,
  };
}