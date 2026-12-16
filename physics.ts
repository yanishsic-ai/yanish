import * as THREE from 'three';

export interface Collider {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  y0: number;
  y1: number;
  circle: boolean;
  mark: number;
  step: number;
}
export interface Surface {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  y0: number;
  y1: number;
  mark: number;
}

const CELL = 12;
const key = (i: number, j: number) => i * 4096 + j;

/** Lightweight spatial-hash collision world: oriented boxes, circles and walkable surfaces (floors, ramps, stairs, bridges). */
export class Physics {
  private cols = new Map<number, Collider[]>();
  private surfs = new Map<number, Surface[]>();
  private stamp = 1;
  colliderCount = 0;
  surfaceCount = 0;

  private cells(cx: number, cz: number, r: number, fn: (k: number) => void) {
    const i0 = Math.floor((cx - r) / CELL) + 100,
      i1 = Math.floor((cx + r) / CELL) + 100;
    const j0 = Math.floor((cz - r) / CELL) + 100,
      j1 = Math.floor((cz + r) / CELL) + 100;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) fn(key(i, j));
  }

  addCircle(x: number, z: number, r: number, y0: number, y1: number) {
    const c: Collider = { cx: x, cz: z, hx: r, hz: r, c: 1, s: 0, y0, y1, circle: true, mark: 0, step: 0.38 };
    this.cells(x, z, r, (k) => {
      let a = this.cols.get(k);
      if (!a) this.cols.set(k, (a = []));
      a.push(c);
    });
    this.colliderCount++;
  }

  /** rot = rotation about Y (three.js convention) */
  addBox(cx: number, cz: number, hx: number, hz: number, rot: number, y0: number, y1: number, step = 0.38) {
    const c: Collider = { cx, cz, hx, hz, c: Math.cos(rot), s: Math.sin(rot), y0, y1, circle: false, mark: 0, step };
    this.cells(cx, cz, Math.hypot(hx, hz), (k) => {
      let a = this.cols.get(k);
      if (!a) this.cols.set(k, (a = []));
      a.push(c);
    });
    this.colliderCount++;
  }

  addSurface(cx: number, cz: number, hx: number, hz: number, rot: number, y0: number, y1: number) {
    hx += 0.09; // walkable surfaces overlap slightly so there are no seams between decks, stairs and floors
    hz += 0.09;
    const s: Surface = { cx, cz, hx, hz, c: Math.cos(rot), s: Math.sin(rot), y0, y1, mark: 0 };
    this.cells(cx, cz, Math.hypot(hx, hz), (k) => {
      let a = this.surfs.get(k);
      if (!a) this.surfs.set(k, (a = []));
      a.push(s);
    });
    this.surfaceCount++;
  }

  /** Ramp between two world points (stairs / bridge segments). Local X runs a -> b. */
  addRamp(ax: number, az: number, ay: number, bx: number, bz: number, by: number, width: number) {
    const dx = bx - ax,
      dz = bz - az;
    const L = Math.hypot(dx, dz);
    if (L < 1e-3) return;
    // local x axis in world = (cos r, -sin r)  => r = atan2(-dz, dx)
    const rot = Math.atan2(-dz, dx);
    this.addSurface((ax + bx) / 2, (az + bz) / 2, L / 2, width / 2, rot, ay, by);
  }

  /** Highest walkable surface under (x,z) whose top is not above feetY + stepUp. */
  surfaceHeight(x: number, z: number, feetY: number, stepUp: number): number {
    let best = -Infinity;
    const k = key(Math.floor(x / CELL) + 100, Math.floor(z / CELL) + 100);
    const a = this.surfs.get(k);
    if (!a) return best;
    for (let i = 0; i < a.length; i++) {
      const s = a[i];
      const dx = x - s.cx,
        dz = z - s.cz;
      const lx = dx * s.c - dz * s.s;
      const lz = dx * s.s + dz * s.c;
      if (lx < -s.hx || lx > s.hx || lz < -s.hz || lz > s.hz) continue;
      const y = s.y0 + ((lx + s.hx) / (2 * s.hx)) * (s.y1 - s.y0);
      if (y <= feetY + stepUp && y > best) best = y;
    }
    return best;
  }

  /** Push a character cylinder out of solid colliders (modifies pos.x/z). */
  resolve(pos: THREE.Vector3, rad: number, height: number): boolean {
    let hit = false;
    for (let it = 0; it < 3; it++) {
      const stamp = ++this.stamp;
      const i0 = Math.floor((pos.x - rad) / CELL) + 100,
        i1 = Math.floor((pos.x + rad) / CELL) + 100;
      const j0 = Math.floor((pos.z - rad) / CELL) + 100,
        j1 = Math.floor((pos.z + rad) / CELL) + 100;
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const a = this.cols.get(key(i, j));
          if (!a) continue;
          for (let q = 0; q < a.length; q++) {
            const c = a[q];
            if (c.mark === stamp) continue;
            c.mark = stamp;
            if (pos.y >= c.y1 - c.step || pos.y + height <= c.y0) continue;
            if (c.circle) {
              const dx = pos.x - c.cx,
                dz = pos.z - c.cz;
              const d = Math.hypot(dx, dz);
              const m = rad + c.hx;
              if (d < m) {
                const f = d > 1e-5 ? (m - d) / d : 0;
                pos.x += d > 1e-5 ? dx * f : m;
                pos.z += d > 1e-5 ? dz * f : 0;
                hit = true;
              }
            } else {
              const dx = pos.x - c.cx,
                dz = pos.z - c.cz;
              const lx = dx * c.c - dz * c.s;
              const lz = dx * c.s + dz * c.c;
              const px = Math.max(-c.hx, Math.min(c.hx, lx));
              const pz = Math.max(-c.hz, Math.min(c.hz, lz));
              let ox = lx - px,
                oz = lz - pz;
              const d = Math.hypot(ox, oz);
              let pushx = 0,
                pushz = 0;
              if (d > 1e-5) {
                if (d < rad) {
                  pushx = (ox / d) * (rad - d);
                  pushz = (oz / d) * (rad - d);
                } else continue;
              } else {
                // centre inside the box: exit via the nearest face
                const ex = c.hx - Math.abs(lx),
                  ez = c.hz - Math.abs(lz);
                if (ex < ez) pushx = Math.sign(lx || 1) * (ex + rad);
                else pushz = Math.sign(lz || 1) * (ez + rad);
              }
              pos.x += pushx * c.c - pushz * c.s;
              pos.z += pushx * c.s + pushz * c.c;
              hit = true;
              ox = 0;
              oz = 0;
            }
          }
        }
      if (!hit) break;
    }
    return hit;
  }

  /** Does a circle at (x,z) overlap a solid collider between yLow..yHigh (used by boats vs posts/pillars) */
  blocked(x: number, z: number, rad: number, yLow: number, yHigh: number): boolean {
    const i0 = Math.floor((x - rad) / CELL) + 100,
      i1 = Math.floor((x + rad) / CELL) + 100;
    const j0 = Math.floor((z - rad) / CELL) + 100,
      j1 = Math.floor((z + rad) / CELL) + 100;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const a = this.cols.get(key(i, j));
        if (!a) continue;
        for (const c of a) {
          if (c.y1 < yLow || c.y0 > yHigh) continue;
          if (c.circle) {
            if (Math.hypot(x - c.cx, z - c.cz) < rad + c.hx) return true;
          } else {
            const dx = x - c.cx,
              dz = z - c.cz;
            const lx = dx * c.c - dz * c.s,
              lz = dx * c.s + dz * c.c;
            const px = Math.max(-c.hx, Math.min(c.hx, lx)),
              pz = Math.max(-c.hz, Math.min(c.hz, lz));
            if (Math.hypot(lx - px, lz - pz) < rad) return true;
          }
        }
      }
    return false;
  }
}
