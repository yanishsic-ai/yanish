import * as THREE from 'three';

/** Small indexed-geometry accumulator used for procedural trees, roads, rails and bridges. */
export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  wind: number[] = [];
  idx: number[] = [];

  get count() {
    return this.pos.length / 3;
  }

  vert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    r = 1,
    g = 1,
    b = 1,
    w = 0
  ) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(r, g, b);
    this.wind.push(w);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  /** flat-shaded quad from four points (ccw seen from the front) */
  flatQuad(
    p: THREE.Vector3[],
    uvs: [number, number][],
    c: [number, number, number] = [1, 1, 1],
    w: number[] = [0, 0, 0, 0]
  ) {
    const e1 = new THREE.Vector3().subVectors(p[1], p[0]);
    const e2 = new THREE.Vector3().subVectors(p[3], p[0]);
    const n = e1.cross(e2).normalize();
    const ids = p.map((q, i) => this.vert(q.x, q.y, q.z, n.x, n.y, n.z, uvs[i][0], uvs[i][1], c[0], c[1], c[2], w[i]));
    this.quad(ids[0], ids[1], ids[2], ids[3]);
  }

  append(other: GeoBuilder) {
    const o = this.count;
    this.pos.push(...other.pos);
    this.nor.push(...other.nor);
    this.uv.push(...other.uv);
    this.col.push(...other.col);
    this.wind.push(...other.wind);
    for (const i of other.idx) this.idx.push(i + o);
  }

  /** transform all vertices added since `from` by the matrix */
  transformFrom(from: number, m: THREE.Matrix4) {
    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = from; i < this.count; i++) {
      v.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]).applyMatrix4(m);
      this.pos[i * 3] = v.x;
      this.pos[i * 3 + 1] = v.y;
      this.pos[i * 3 + 2] = v.z;
      v.set(this.nor[i * 3], this.nor[i * 3 + 1], this.nor[i * 3 + 2]).applyMatrix3(nm).normalize();
      this.nor[i * 3] = v.x;
      this.nor[i * 3 + 1] = v.y;
      this.nor[i * 3 + 2] = v.z;
    }
  }

  build(opts: { color?: boolean; wind?: boolean } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (opts.color) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (opts.wind) g.setAttribute('wind', new THREE.Float32BufferAttribute(this.wind, 1));
    g.setIndex(this.idx.length > 65000 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
