import * as THREE from 'three';
import { World, SIZE, SEGS, CELL, HALF, Inf } from './world';
import { noise2, fbm, smoothstep, clamp, lerp } from './noise';
import { asphaltTextures, wallTexture, detailTexture, lotTexture } from './textures';

export interface TerrainBundle {
  mesh: THREE.Mesh;
}

export function buildTerrainMesh(world: World, uTime: { value: number }): THREE.Mesh {
  const n = SEGS + 1;
  const pos = new Float32Array(n * n * 3);
  const nor = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const col = new Float32Array(n * n * 3);
  const tea = new Float32Array(n * n);
  const H = world.heights;
  const c = new THREE.Color();
  const forest = new THREE.Color(0.07, 0.125, 0.045);
  const forest2 = new THREE.Color(0.11, 0.18, 0.055);
  const grass = new THREE.Color(0.2, 0.34, 0.08);
  const teaC = new THREE.Color(0.2, 0.43, 0.06);
  const rock = new THREE.Color(0.3, 0.28, 0.24);
  const soil = new THREE.Color(0.27, 0.22, 0.15);
  const verge = new THREE.Color(0.17, 0.27, 0.08);

  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix;
      const x = -HALF + ix * CELL;
      const z = -HALF + iz * CELL;
      const h = H[i];
      pos[i * 3] = x;
      pos[i * 3 + 1] = h;
      pos[i * 3 + 2] = z;
      const hl = H[iz * n + Math.max(0, ix - 1)];
      const hr = H[iz * n + Math.min(n - 1, ix + 1)];
      const hd = H[Math.max(0, iz - 1) * n + ix];
      const hu = H[Math.min(n - 1, iz + 1) * n + ix];
      const nx = (hl - hr) / (2 * CELL);
      const nz = (hd - hu) / (2 * CELL);
      const l = Math.hypot(nx, 1, nz);
      nor[i * 3] = nx / l;
      nor[i * 3 + 1] = 1 / l;
      nor[i * 3 + 2] = nz / l;
      uv[i * 2] = x / 9;
      uv[i * 2 + 1] = z / 9;
      const slope = Math.hypot(nx, nz);
      const t = world.teaMask(x, z);
      tea[i] = t;
      const nn = noise2(x * 0.03, z * 0.03) * 0.5 + 0.5;
      const mm = fbm(x * 0.008 + 11, z * 0.008, 3) * 0.5 + 0.5;
      c.copy(forest).lerp(forest2, nn);
      // high open alpine grass
      c.lerp(grass, smoothstep(240, 310, h + mm * 40) * 0.8);
      c.lerp(teaC, t * smoothstep(0.1, 0.5, t + (nn - 0.5) * 0.2));
      c.lerp(rock, smoothstep(0.8, 1.5, slope) * 0.85);
      const clr = world.clearance(x, z);
      if (clr < 14) {
        const k = smoothstep(14, 1, clr);
        c.lerp(clr < 4 ? soil : verge, k * 0.65);
      }
      // ambient occlusion-ish: darken steep valleys
      const ao = 1 - 0.18 * smoothstep(0.7, 1.6, slope);
      col[i * 3] = c.r * ao;
      col[i * 3 + 1] = c.g * ao;
      col[i * 3 + 2] = c.b * ao;
    }
  }
  const idx = new Uint32Array(SEGS * SEGS * 6);
  let k = 0;
  for (let iz = 0; iz < SEGS; iz++)
    for (let ix = 0; ix < SEGS; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const d = a + n;
      const e = d + 1;
      idx[k++] = a;
      idx[k++] = d;
      idx[k++] = b;
      idx[k++] = b;
      idx[k++] = d;
      idx[k++] = e;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aTea', new THREE.BufferAttribute(tea, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();

  const detail = detailTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detail,
    roughness: 0.96,
    metalness: 0,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTea;\nvarying float vTea;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTea = aTea; vWPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTea;\nvarying vec3 vWPos;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec4 d2 = texture2D(map, vMapUv * 0.137 + vec2(0.37));
        vec4 d3 = texture2D(map, vMapUv * 0.031 + vec2(0.11));
        diffuseColor.rgb *= mix(vec3(1.0), d2.rgb * 1.25, 0.6) * mix(vec3(1.0), d3.rgb * 1.3, 0.5);
        float rowY = vWPos.y / 1.45 + sin(vWPos.x * 0.19) * 0.08 + sin(vWPos.z * 0.23) * 0.08;
        float rf = fract(rowY);
        float fw = fwidth(rowY);
        float band = smoothstep(0.05, 0.3, rf) * (1.0 - smoothstep(0.55, 0.9, rf));
        vec3 teaRow = mix(vec3(0.42, 0.46, 0.3), vec3(1.18, 1.22, 0.9), band);
        teaRow = mix(vec3(0.86), teaRow, 1.0 - smoothstep(0.22, 0.6, fw));
        diffuseColor.rgb *= mix(vec3(1.0), teaRow, smoothstep(0.1, 0.6, vTea));`
      );
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- geometry
class Builder {
  pos: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  vert(x: number, y: number, z: number, u: number, v: number) {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, b, d, c);
  }
  build(normals = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    if (normals) g.computeVertexNormals();
    return g;
  }
}

function pointAt(p: { x: number; z: number; rx: number; rz: number }, lat: number) {
  return [p.x + p.rx * lat, p.z + p.rz * lat] as const;
}

export function buildRoadMeshes(world: World) {
  const S = world.samples;
  const N = S.length;
  const group = new THREE.Group();
  const tex = asphaltTextures();
  const roadMat = new THREE.MeshStandardMaterial({
    map: tex.albedo,
    bumpMap: tex.bump,
    bumpScale: 0.9,
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  tex.bump.repeat.set(4, 4);

  // road surface
  const rb = new Builder();
  for (let i = 0; i < N; i++) {
    const p = S[i];
    const [lx, lz] = pointAt(p, -p.sw);
    const [rx, rz] = pointAt(p, p.sw);
    const v = p.s / 10;
    rb.vert(lx, p.y + 0.01, lz, 0, v);
    rb.vert(rx, p.y + 0.01, rz, 1, v);
    if (i > 0) {
      const a = (i - 1) * 2;
      rb.quad(a, a + 1, a + 2, a + 3);
    }
  }
  const road = new THREE.Mesh(rb.build(), roadMat);
  road.receiveShadow = true;
  group.add(road);

  // retaining walls + parapets
  const wallTex = wallTexture();
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.93,
    side: THREE.DoubleSide,
    color: new THREE.Color(0.85, 0.85, 0.82),
  });
  const wb = new Builder();
  const railPts: { x: number; y: number; z: number; ang: number }[] = [];
  const rail = new Builder();
  for (const sd of [-1, 1]) {
    for (let i = 0; i < N - 1; i++) {
      const p = S[i];
      const q = S[i + 1];
      const flagP = sd > 0 ? p.wallR : p.wallL;
      const flagQ = sd > 0 ? q.wallR : q.wallL;
      if (!flagP || !flagQ) continue;
      const topP = sd > 0 ? p.topR : p.topL;
      const topQ = sd > 0 ? q.topR : q.topL;
      const botP = sd > 0 ? p.botR : p.botL;
      const botQ = sd > 0 ? q.botR : q.botL;
      const inP = p.sw * sd;
      const inQ = q.sw * sd;
      const outP = (p.sw + 0.65) * sd;
      const outQ = (q.sw + 0.65) * sd;
      const u0 = p.s / 5;
      const u1 = q.s / 5;
      const add = (la: number, ya: number, lb: number, yb: number, lc: number, yc: number, ld: number, yd: number, va: number, vb: number, vc: number, vd: number) => {
        // quad between edge P (la,ya)-(lb,yb) and edge Q (lc,yc)-(ld,yd)
        const [x0, z0] = pointAt(p, la);
        const [x1, z1] = pointAt(p, lb);
        const [x2, z2] = pointAt(q, lc);
        const [x3, z3] = pointAt(q, ld);
        const a = wb.vert(x0, ya, z0, u0, va);
        const b = wb.vert(x1, yb, z1, u0, vb);
        const c = wb.vert(x2, yc, z2, u1, vc);
        const d = wb.vert(x3, yd, z3, u1, vd);
        wb.quad(a, b, c, d);
      };
      // inner face (towards road)
      add(inP, p.y, inP, topP, inQ, q.y, inQ, topQ, 0, 0.18, 0, 0.18);
      // top cap
      add(inP, topP, outP, topP, inQ, topQ, outQ, topQ, 0.5, 0.5, 0.5, 0.5);
      // outer face
      add(outP, topP, outP, botP, outQ, topQ, outQ, botQ, 0, (topP - botP) / 3, 0, (topQ - botQ) / 3);

      // guard rail on exposed drops
      const lvl = sd > 0 ? p.lvlR : p.lvlL;
      if (lvl < p.y - 1.6) {
        const rl = (p.sw + 0.32) * sd;
        const rl2 = (q.sw + 0.32) * sd;
        const [a0, b0] = pointAt(p, rl);
        const [a1, b1] = pointAt(q, rl2);
        const y0 = topP + 0.1;
        const y1 = topQ + 0.1;
        const v0 = rail.vert(a0, y0 + 0.36, b0, 0, 1);
        const v1 = rail.vert(a0, y0 + 0.02, b0, 0, 0);
        const v2 = rail.vert(a1, y1 + 0.36, b1, 1, 1);
        const v3 = rail.vert(a1, y1 + 0.02, b1, 1, 0);
        rail.quad(v0, v1, v2, v3);
        if (i % 2 === 0) railPts.push({ x: a0, y: topP, z: b0, ang: Math.atan2(p.tx, p.tz) });
      }
    }
  }
  const walls = new THREE.Mesh(wb.build(), wallMat);
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xb9bec2,
    metalness: 0.85,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const railMesh = new THREE.Mesh(rail.build(), railMat);
  railMesh.castShadow = true;
  group.add(railMesh);
  if (railPts.length) {
    const postGeo = new THREE.BoxGeometry(0.09, 0.62, 0.09);
    postGeo.translate(0, 0.31 + 0.1, 0);
    const posts = new THREE.InstancedMesh(postGeo, railMat, railPts.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    railPts.forEach((r, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.ang);
      m.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(1, 1, 1));
      posts.setMatrixAt(i, m);
    });
    posts.castShadow = true;
    group.add(posts);
  }

  // parking and lot strips
  const lotTex = lotTexture(true);
  const lotTex2 = lotTexture(false);
  const parkMat = new THREE.MeshStandardMaterial({ map: lotTex, roughness: 0.9, side: THREE.DoubleSide });
  const rowMat = new THREE.MeshStandardMaterial({ map: lotTex2, roughness: 0.95, side: THREE.DoubleSide });
  const stripMesh = (arr: Inf[], mat: THREE.Material, uScale: number) => {
    const b = new Builder();
    arr.forEach((p, i) => {
      const [lx, lz] = pointAt(p, -p.hw);
      const [rx, rz] = pointAt(p, p.hw);
      b.vert(lx, p.surfY, lz, 0, i * 0.4);
      b.vert(rx, p.surfY, rz, uScale, i * 0.4);
      if (i > 0) {
        const a = (i - 1) * 2;
        b.quad(a, a + 1, a + 2, a + 3);
      }
    });
    const m = new THREE.Mesh(b.build(), mat);
    m.receiveShadow = true;
    return m;
  };
  for (const st of world.settlements) {
    group.add(stripMesh(st.parking, parkMat, 2));
    group.add(stripMesh(st.row, rowMat, 2.5));
  }
  return group;
}

/** Dirt patch + trail draped on the terraced tea hill */
export function buildDirt(world: World): THREE.Group {
  const group = new THREE.Group();
  const det = detailTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.55, 0.33, 0.19),
    map: det,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  // patch
  const cx = world.patch.x;
  const cz = world.patch.z;
  const R = world.patchR;
  const ring = 44;
  const rings = 5;
  const b = new Builder();
  for (let r = 0; r <= rings; r++) {
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      const rad = R * (r / rings) * (1 + 0.28 * noise2(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6));
      const x = cx + Math.cos(a) * rad * 1.15;
      const z = cz + Math.sin(a) * rad * 0.8;
      b.vert(x, world.groundHeight(x, z) + 0.22, z, x / 6, z / 6);
    }
  }
  for (let r = 0; r < rings; r++)
    for (let k = 0; k < ring; k++) {
      const a = r * ring + k;
      const bb = r * ring + ((k + 1) % ring);
      const c = (r + 1) * ring + k;
      const d = (r + 1) * ring + ((k + 1) % ring);
      b.idx.push(a, c, bb, bb, c, d);
    }
  const patch = new THREE.Mesh(b.build(), mat);
  patch.receiveShadow = true;
  group.add(patch);

  // trail
  const curve = new THREE.CatmullRomCurve3(world.trail.map((p) => new THREE.Vector3(p.x, 0, p.y)), false, 'catmullrom', 0.5);
  const pts = curve.getSpacedPoints(70);
  const tb = new Builder();
  pts.forEach((p, i) => {
    const nx = pts[Math.min(pts.length - 1, i + 1)];
    const pv = pts[Math.max(0, i - 1)];
    const tx = nx.x - pv.x;
    const tz = nx.z - pv.z;
    const l = Math.hypot(tx, tz) || 1;
    const rx = -tz / l;
    const rz = tx / l;
    const w = 1.5 + 0.2 * Math.sin(i * 0.5);
    const lx = p.x - rx * w;
    const lz = p.z - rz * w;
    const ex = p.x + rx * w;
    const ez = p.z + rz * w;
    tb.vert(lx, world.groundHeight(lx, lz) + 0.28, lz, 0, i * 0.3);
    tb.vert(ex, world.groundHeight(ex, ez) + 0.28, ez, 1, i * 0.3);
    if (i > 0) {
      const a = (i - 1) * 2;
      tb.quad(a, a + 1, a + 2, a + 3);
    }
  });
  const trail = new THREE.Mesh(tb.build(), mat);
  trail.receiveShadow = true;
  group.add(trail);
  return group;
}

export { smoothstep, clamp, lerp, SIZE };
