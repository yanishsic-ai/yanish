import * as THREE from 'three';

export interface LodPart {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}
export interface LodDef {
  parts: LodPart[];
  maxDist: number;
  cast: boolean;
}

interface ChunkRec {
  cx: number;
  cz: number;
  meshes: THREE.InstancedMesh[][]; // [lod][part]
}

/**
 * Spatially chunked instancing with distance LOD. Each chunk owns its own InstancedMeshes so the
 * GPU frustum-culls whole chunks, and each chunk picks one LOD level per frame based on distance.
 */
export class ChunkedInstancer {
  private data = new Map<string, { x: number; z: number; m: number[]; c: number[] }>();
  chunks: ChunkRec[] = [];
  group = new THREE.Group();
  count = 0;
  private _m = new THREE.Matrix4();
  private _c = new THREE.Color();

  constructor(public lods: LodDef[], public chunkSize = 120, name = 'inst') {
    this.group.name = name;
  }

  add(m: THREE.Matrix4, color?: THREE.Color) {
    const e = m.elements;
    const x = e[12],
      z = e[14];
    const ix = Math.floor(x / this.chunkSize),
      iz = Math.floor(z / this.chunkSize);
    const k = ix + ',' + iz;
    let d = this.data.get(k);
    if (!d) {
      d = { x: ix, z: iz, m: [], c: [] };
      this.data.set(k, d);
    }
    for (let i = 0; i < 16; i++) d.m.push(e[i]);
    const c = color ?? this._c.setRGB(1, 1, 1);
    d.c.push(c.r, c.g, c.b);
    this.count++;
  }

  build(): THREE.Group {
    this.data.forEach((d) => {
      const n = d.m.length / 16;
      const meshes: THREE.InstancedMesh[][] = [];
      for (const lod of this.lods) {
        const row: THREE.InstancedMesh[] = [];
        for (const part of lod.parts) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, n);
          for (let i = 0; i < n; i++) {
            this._m.fromArray(d.m, i * 16);
            im.setMatrixAt(i, this._m);
            this._c.setRGB(d.c[i * 3], d.c[i * 3 + 1], d.c[i * 3 + 2]);
            im.setColorAt(i, this._c);
          }
          im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
          im.castShadow = lod.cast;
          im.receiveShadow = true;
          im.visible = false;
          im.computeBoundingSphere();
          this.group.add(im);
          row.push(im);
        }
        meshes.push(row);
      }
      this.chunks.push({ cx: (d.x + 0.5) * this.chunkSize, cz: (d.z + 0.5) * this.chunkSize, meshes });
    });
    this.data.clear();
    return this.group;
  }

  update(cam: THREE.Vector3) {
    const half = this.chunkSize * 0.72;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z) - half;
      let pick = -1;
      for (let i = 0; i < this.lods.length; i++) {
        if (d < this.lods[i].maxDist) {
          pick = i;
          break;
        }
      }
      for (let i = 0; i < c.meshes.length; i++) {
        const vis = i === pick;
        for (const m of c.meshes[i]) m.visible = vis;
      }
    }
  }
}
