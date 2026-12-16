import { COAST_Z, groundY, rivers, roads, waterfalls } from '../world/terrainField';
import { BRIDGE, coastS } from '../world/coast';
import { BAMBOO, HALF, PEAKS, VIEWS } from '../world/layout';
import type { Place } from '../world/places';
import { drawAbandonedOnMap } from '../world/abandonedVillage';

/** 3 m per pixel. The map covers the mountain region, the village and the sea beyond the southern beach. */
export const MPP = 3;
export const MX0 = -1300,
  MX1 = 1300,
  MZ0 = -780,
  MZ1 = COAST_Z + 330;
export const MW = Math.ceil((MX1 - MX0) / MPP),
  MH = Math.ceil((MZ1 - MZ0) / MPP);
export const VIEW = 250; // small minimap canvas size in screen px (shows MINI_METRES metres)
export const MINI_METRES = 500;
export const MINI_K = (VIEW / MINI_METRES) * MPP; // map px -> minimap px
export const px = (x: number) => (x - MX0) / MPP;
export const pz = (z: number) => (z - MZ0) / MPP;

let baseCache: HTMLCanvasElement | null = null;

export function drawBase(): HTMLCanvasElement {
  if (baseCache) return baseCache;
  const cv = document.createElement('canvas');
  cv.width = MW;
  cv.height = MH;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(MW, MH);
  const hg = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) hg[j * MW + i] = groundY(MX0 + i * MPP, MZ0 + j * MPP);
  const H = (i: number, j: number) => hg[Math.min(MH - 1, Math.max(0, j)) * MW + Math.min(MW - 1, Math.max(0, i))];
  for (let j = 0; j < MH; j++)
    for (let i = 0; i < MW; i++) {
      const y = H(i, j);
      const z = MZ0 + j * MPP;
      const dx = H(i + 1, j) - H(i - 1, j),
        dz = H(i, j + 1) - H(i, j - 1);
      const shade = Math.max(0.35, Math.min(1.35, 0.9 + (-dx * 0.55 - dz * 0.3) * 0.05));
      let r: number, g: number, b: number;
      if (y < -0.05) {
        const d = Math.min(1, -y / 9); // sea / river water, darker with depth
        [r, g, b] = [70 - 40 * d, 150 - 70 * d, 200 - 60 * d];
        const sh = 1;
        img.data[(j * MW + i) * 4] = r * sh;
        img.data[(j * MW + i) * 4 + 1] = g * sh;
        img.data[(j * MW + i) * 4 + 2] = b * sh;
        img.data[(j * MW + i) * 4 + 3] = 255;
        continue;
      }
      if (y < 2.4 && coastS(MX0 + i * MPP, z) > -30) [r, g, b] = y < 0.5 ? [196, 180, 134] : [226, 210, 160]; // sandy beach (damp sand near the waterline)
      else {
        // smooth height palette: lowland green -> forest -> alpine -> rock -> snow
        const stops: [number, number, number, number][] = [
          [0, 76, 116, 62],
          [20, 62, 98, 52],
          [60, 96, 112, 74],
          [95, 128, 124, 118],
          [135, 236, 240, 246],
        ];
        let k0 = stops[0];
        let k1 = stops[stops.length - 1];
        for (let q = 0; q < stops.length - 1; q++) if (y >= stops[q][0] && y <= stops[q + 1][0]) [k0, k1] = [stops[q], stops[q + 1]];
        const t = y >= k1[0] ? 1 : y <= k0[0] ? 0 : (y - k0[0]) / (k1[0] - k0[0]);
        r = k0[1] + (k1[1] - k0[1]) * t;
        g = k0[2] + (k1[2] - k0[2]) * t;
        b = k0[3] + (k1[3] - k0[3]) * t;
      }
      const k = (j * MW + i) * 4;
      img.data[k] = r * shade;
      img.data[k + 1] = g * shade;
      img.data[k + 2] = b * shade;
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const P = (v: number) => (v + HALF) / MPP; // mountain-region coords -> pixels (before offset)
  ctx.save();
  ctx.translate(px(-HALF), pz(-HALF));
  // bamboo region
  ctx.strokeStyle = 'rgba(190,255,150,0.7)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(P(BAMBOO.x), P(BAMBOO.z), BAMBOO.inner / MPP, 0, 7);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.6;
  for (const r of rivers) {
    ctx.strokeStyle = '#59b7ff';
    ctx.beginPath();
    r.s.forEach((q, i) => (i % 3 === 0 ? (i ? ctx.lineTo(P(q.x), P(q.z)) : ctx.moveTo(P(q.x), P(q.z))) : 0));
    ctx.stroke();
  }
  for (const r of roads) {
    ctx.strokeStyle = r.def.kind === 'asphalt' ? (r.def.existing ? '#ffd27a' : '#ffffff') : r.def.kind === 'dirt' ? '#e0b070' : '#c9a27a';
    ctx.lineWidth = r.def.kind === 'asphalt' ? 1.8 : 1.1;
    ctx.beginPath();
    r.s.forEach((q, i) => (i % 3 === 0 ? (i ? ctx.lineTo(P(q.x), P(q.z)) : ctx.moveTo(P(q.x), P(q.z))) : 0));
    ctx.stroke();
  }
  ctx.fillStyle = '#9fe8ff';
  for (const w of waterfalls) {
    ctx.beginPath();
    ctx.arc(P(w.x), P(w.z), 2.6, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '8px sans-serif';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 3;
  for (const p of PEAKS.slice(0, 7)) if (p.type !== 'ridge') ctx.fillText('▲', P(p.x), P(p.z) + 3);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffec99';
  for (const v of VIEWS) {
    ctx.beginPath();
    ctx.arc(P(v.pos[0]), P(v.pos[2]), 2, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  drawAbandonedOnMap(ctx, px, pz, MPP);
  ctx.save();
  ctx.strokeStyle = '#d9472b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(px(BRIDGE.xI), pz(BRIDGE.z));
  ctx.lineTo(px(BRIDGE.xM), pz(BRIDGE.z));
  ctx.stroke();
  ctx.restore();
  baseCache = cv;
  return cv;
}


export const KIND_COLOR: Record<Place['kind'], string> = {
  peak: '#ff8a5c',
  falls: '#4cc9f0',
  forest: '#8ae65c',
  river: '#59b7ff',
  road: '#ffd27a',
  village: '#f0a8ff',
  coast: '#f7d98b',
};