import * as THREE from 'three';
import { ABANDONED, HALF, VILLAGE } from './layout';
import { COAST_GLSL, coastUniforms } from './coast';
import { GRID, HG, N, finalHeight, groundY, outsideHeight } from './terrainField';
import { bakedColor, splatAt } from './ecology';
import type { TextureSet } from './textures';

const CH = 50; // cells per chunk
const NC = GRID / CH;
const CV = CH + 1;
const SKIRT = 9;

/** shared clock for the terrain shader (wet-sand shimmer) */
export const terrainTime = { value: 0 };

export interface TerrainChunk {
  mesh: THREE.Mesh;
  cx: number;
  cz: number;
  center: THREE.Vector3;
  lod: number;
  indices: THREE.BufferAttribute[];
}

export interface TerrainSystem {
  group: THREE.Group;
  chunks: TerrainChunk[];
  far: THREE.Mesh;
  collision: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  update(cam: THREE.Vector3): void;
}

export function createTerrainMaterial(tex: TextureSet) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.97,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.55,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tRock = { value: tex.rock };
    shader.uniforms.tRockN = { value: tex.rockN };
    shader.uniforms.tGrass = { value: tex.grass };
    shader.uniforms.tForest = { value: tex.forest };
    shader.uniforms.tGravel = { value: tex.gravel };
    shader.uniforms.tDirt = { value: tex.dirt };
    const cu = coastUniforms();
    shader.uniforms.tCoast = cu.tCoast;
    shader.uniforms.uCoastDom = cu.uCoastDom;
    shader.uniforms.uTime = terrainTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 splat;
varying vec4 vSplat;
varying vec3 vWPos;
varying vec3 vWNor;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSplat = splat;
vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
vWNor = normal;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D tRock; uniform sampler2D tRockN; uniform sampler2D tGrass; uniform sampler2D tForest; uniform sampler2D tGravel; uniform sampler2D tDirt; uniform float uTime;
${COAST_GLSL}
varying vec4 vSplat; varying vec3 vWPos; varying vec3 vWNor;
float th21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
vec3 triRock(vec3 p, vec3 n, float sc){
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return texture2D(tRock, p.zy*sc).rgb*w.x + texture2D(tRock, p.xz*sc).rgb*w.y + texture2D(tRock, p.xy*sc).rgb*w.z;
}
vec3 triRockN(vec3 p, vec3 N, float sc){
  vec3 w = pow(abs(N), vec3(4.0)); w /= (w.x + w.y + w.z);
  vec3 tx = texture2D(tRockN, p.zy*sc).xyz*2.0-1.0;
  vec3 ty = texture2D(tRockN, p.xz*sc).xyz*2.0-1.0;
  vec3 tz = texture2D(tRockN, p.xy*sc).xyz*2.0-1.0;
  vec3 nx = vec3(tx.xy + N.zy, abs(tx.z)*N.x).zyx;
  vec3 ny = vec3(ty.xy + N.xz, abs(ty.z)*N.y).xzy;
  vec3 nz = vec3(tz.xy + N.xy, abs(tz.z)*N.z);
  return normalize(nx*w.x + ny*w.y + nz*w.z);
}`
      )
      .replace(
        '#include <map_fragment>',
        `
vec3 tn = normalize(vWNor);
float sl = 1.0 - tn.y;
float hh = vWPos.y;
vec2 p = vWPos.xz;
float lowN = texture2D(tGrass, p*0.0043).g;
float midN = texture2D(tGrass, p*0.013+0.37).r;
float camD = length(vWPos - cameraPosition);
// grass
vec3 gA = texture2D(tGrass, p*0.23).rgb;
vec3 gB = texture2D(tGrass, p*0.041+0.5).rgb;
vec3 grassC = gA*gB*3.4;
float alp = smoothstep(50.0, 115.0, hh + (lowN-0.5)*34.0);
grassC = mix(grassC, grassC*vec3(0.98,1.12,0.80), alp*0.8);
grassC *= mix(0.78, 1.32, vSplat.z) * mix(0.88,1.12,midN);
// forest floor
vec3 fC = texture2D(tForest, p*0.17).rgb * texture2D(tForest, p*0.029+0.2).rgb * 3.6;
vec3 col = mix(grassC, fC, vSplat.w);
// dirt verge near roads
vec3 dC = texture2D(tDirt, p*0.22).rgb * texture2D(tDirt, p*0.037).rgb * 3.0;
col = mix(col, dC, vSplat.x*0.92);
// river gravel
vec3 gvC = texture2D(tGravel, p*0.27).rgb * texture2D(tGravel, p*0.05).rgb * 2.6;
col = mix(col, gvC*0.82, vSplat.y);
// rock (triplanar, two scales)
vec3 rC = triRock(vWPos, tn, 0.072) * triRock(vWPos, tn, 0.0115) * 1.9 * vec3(1.0,0.96,0.9);
float rockW = smoothstep(0.26, 0.5, sl + (lowN-0.5)*0.26 + (midN-0.5)*0.08);
rockW *= (1.0 - vSplat.x*0.8) ;
float mossy = (1.0 - smoothstep(35.0, 95.0, hh)) * (1.0 - smoothstep(0.48, 0.72, sl)) * 0.6 * smoothstep(0.3,0.6,midN);
rC = mix(rC, rC*vec3(0.62,0.95,0.5)+vec3(0.0,0.03,0.0), mossy);
col = mix(col, rC, rockW);
// snow
float snowLine = 160.0 + (lowN-0.5)*30.0 + (midN-0.5)*10.0;
float snowW = smoothstep(snowLine-8.0, snowLine+14.0, hh) * (1.0 - smoothstep(0.42, 0.78, sl + (midN-0.5)*0.25));
snowW = max(snowW, smoothstep(snowLine+10.0, snowLine+40.0, hh) * 0.55 * (1.0-smoothstep(0.7,0.95,sl)));
col = mix(col, vec3(0.9,0.93,0.98) * (0.92 + 0.1*midN), clamp(snowW,0.0,1.0));
// meadow flowers (procedural dots, near camera only)
vec2 fp = p*1.35; vec2 fid = floor(fp); vec2 ff = fract(fp)-0.5;
float fh = th21(fid);
vec2 foff = (vec2(th21(fid+3.1), th21(fid+7.7))-0.5)*0.55;
float fd = length(ff - foff);
float fcover = smoothstep(0.52, 0.8, vSplat.z) * (1.0 - vSplat.w) * (1.0 - rockW) * (1.0 - clamp(snowW,0.0,1.0)) * (1.0 - vSplat.x) * (1.0-vSplat.y) * (1.0 - smoothstep(60.0, 150.0, camD));
float dotM = (1.0 - smoothstep(0.06, 0.1, fd)) * step(0.7, fh) * fcover;
float cs = th21(fid + 11.3);
vec3 flc = cs < 0.25 ? vec3(0.62,0.38,0.9) : cs < 0.5 ? vec3(0.96,0.82,0.18) : cs < 0.75 ? vec3(0.97,0.97,0.94) : vec3(0.93,0.36,0.56);
col = mix(col, flc, dotM);
// beaches and shallow sea floor around the island: the same cross-section as the village coast (layout.ts)
float sB = coastTap(p).r;
float aboveSea = hh + 0.05;
float sandT = smoothstep(-70.0 + (lowN-0.5)*60.0, -8.0, sB);
// ragged grass / sand meeting line: noise breaks the soft gradient into patches, tongues and islands of each
float edgeN = texture2D(tGravel, p*0.11).r*0.5 + texture2D(tGrass, p*0.37+0.2).r*0.25 + texture2D(tGrass, p*0.9).r*0.1 + midN*0.15;
float sandPatch = smoothstep(0.47, 0.53, sandT + (edgeN-0.5)*1.1);
float sandW = sandPatch * (1.0 - smoothstep(4.0, 9.0, hh));
// sun-dried, yellowish grass fringe just before the sand starts
float fringe = smoothstep(0.08, 0.55, sandT) * (1.0 - sandPatch) * (1.0 - smoothstep(4.0, 9.0, hh));
col = mix(col, col*vec3(1.18,1.08,0.66) + vec3(0.05,0.04,0.0), fringe*0.65);
float grain = texture2D(tGravel, p*0.9).r;
vec3 sandC = vec3(0.84,0.78,0.58) * (0.93 + 0.12*lowN + 0.08*grain);
// damp sand around the waterline, pale green-grey sand under the shallows, murky teal in deeper water
float wetN = 0.5 + 0.5*sin(uTime*0.75 + sB*0.06 + lowN*7.0);
sandC = mix(sandC, vec3(0.60,0.53,0.38), (1.0 - smoothstep(0.08, 0.65 + 0.25*wetN, aboveSea)) * 0.9);
sandC = mix(sandC, vec3(0.56,0.66,0.56), 1.0 - smoothstep(-0.35, 0.05, aboveSea));
sandC = mix(sandC, vec3(0.30,0.48,0.46), smoothstep(-0.8, -4.5, aboveSea));
col = mix(col, sandC, clamp(sandW, 0.0, 1.0));
diffuseColor.rgb *= col;
vec3 rockNW = triRockN(vWPos, tn, 0.072);
`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec3 rnV = normalize((viewMatrix * vec4(rockNW, 0.0)).xyz);
normal = normalize(mix(normal, rnV, clamp(rockW*0.9 + 0.0, 0.0, 1.0)));`
      );
  };
  mat.customProgramCacheKey = () => 'terrain-splat-v4';
  return mat;
}

function computeNormal(hf: (ix: number, iz: number) => number, ix: number, iz: number, out: number[]) {
  const hl = hf(ix - 1, iz),
    hr = hf(ix + 1, iz),
    hu = hf(ix, iz - 1),
    hd = hf(ix, iz + 1);
  const dx = (hl - hr) / 2,
    dz = (hu - hd) / 2;
  const l = Math.hypot(dx, 1, dz);
  out[0] = dx / l;
  out[1] = 1 / l;
  out[2] = dz / l;
  out[3] = Math.hypot((hr - hl) / 2, (hd - hu) / 2); // slope
}

function chunkIndices(step: number): THREE.BufferAttribute {
  const idx: number[] = [];
  for (let iz = 0; iz < CH; iz += step)
    for (let ix = 0; ix < CH; ix += step) {
      const a = iz * CV + ix,
        b = a + step,
        c = (iz + step) * CV + ix,
        d = c + step;
      idx.push(a, c, b, b, c, d);
    }
  const base = CV * CV;
  for (let e = 0; e < 4; e++)
    for (let i = 0; i < CH; i += step) {
      const loc = (k: number): number => {
        switch (e) {
          case 0:
            return k;
          case 1:
            return k * CV + CH;
          case 2:
            return CH * CV + k;
          default:
            return k * CV;
        }
      };
      const p0 = loc(i),
        p1 = loc(i + step);
      const s0 = base + e * CV + i,
        s1 = base + e * CV + i + step;
      idx.push(p0, p1, s0, p1, s1, s0);
    }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

export function buildTerrain(tex: TextureSet): TerrainSystem {
  const material = createTerrainMaterial(tex);
  const group = new THREE.Group();
  group.name = 'Terrain_Mountains';
  const idxSets = [1, 2, 5].map(chunkIndices);
  const chunks: TerrainChunk[] = [];
  const hf = (ix: number, iz: number) => HG[Math.min(GRID, Math.max(0, iz)) * N + Math.min(GRID, Math.max(0, ix))];
  const nrm = [0, 0, 0, 0];

  for (let cz = 0; cz < NC; cz++)
    for (let cx = 0; cx < NC; cx++) {
      const nv = CV * CV + 4 * CV;
      const pos = new Float32Array(nv * 3),
        nor = new Float32Array(nv * 3),
        spl = new Float32Array(nv * 4),
        col = new Float32Array(nv * 3);
      for (let iz = 0; iz < CV; iz++)
        for (let ix = 0; ix < CV; ix++) {
          const gx = cx * CH + ix,
            gz = cz * CH + iz;
          const x = gx - HALF,
            z = gz - HALF,
            y = hf(gx, gz);
          computeNormal(hf, gx, gz, nrm);
          const v = iz * CV + ix;
          pos.set([x, y, z], v * 3);
          nor.set([nrm[0], nrm[1], nrm[2]], v * 3);
          const s = splatAt(x, z, y, nrm[3], true);
          spl.set([s.road, s.river, s.meadow, s.forest], v * 4);
          col.set(bakedColor(x, z, y, nrm[3], s), v * 3);
        }
      // skirts
      for (let e = 0; e < 4; e++)
        for (let i = 0; i < CV; i++) {
          const src = e === 0 ? i : e === 1 ? i * CV + CH : e === 2 ? CH * CV + i : i * CV;
          const dst = CV * CV + e * CV + i;
          pos.set([pos[src * 3], pos[src * 3 + 1] - SKIRT, pos[src * 3 + 2]], dst * 3);
          nor.copyWithin(dst * 3, src * 3, src * 3 + 3);
          spl.copyWithin(dst * 4, src * 4, src * 4 + 4);
          col.copyWithin(dst * 3, src * 3, src * 3 + 3);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('splat', new THREE.BufferAttribute(spl, 4));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idxSets[0]);
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `Terrain_Chunk_${cx}_${cz}`;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      group.add(mesh);
      const center = new THREE.Vector3(cx * CH + CH / 2 - HALF, groundY(cx * CH + CH / 2 - HALF, cz * CH + CH / 2 - HALF), cz * CH + CH / 2 - HALF);
      chunks.push({ mesh, cx, cz, center, lod: 0, indices: idxSets });
    }

  // ---- far ring (distant overlapping mountain ranges, lower resolution)
  const FS = 3200,
    FC = 256,
    FV = FC + 1,
    cell = FS / FC;
  const fh = new Float32Array(FV * FV);
  for (let iz = 0; iz < FV; iz++)
    for (let ix = 0; ix < FV; ix++) {
      const x = -FS / 2 + ix * cell,
        z = -FS / 2 + iz * cell;
      fh[iz * FV + ix] = Math.abs(x) <= HALF + 13 && Math.abs(z) <= HALF + 13 ? finalHeight(x, z) : outsideHeight(x, z);
    }
  const fpos = new Float32Array(FV * FV * 3),
    fnor = new Float32Array(FV * FV * 3),
    fspl = new Float32Array(FV * FV * 4),
    fcol = new Float32Array(FV * FV * 3);
  const fget = (ix: number, iz: number) => fh[Math.min(FC, Math.max(0, iz)) * FV + Math.min(FC, Math.max(0, ix))];
  for (let iz = 0; iz < FV; iz++)
    for (let ix = 0; ix < FV; ix++) {
      const x = -FS / 2 + ix * cell,
        z = -FS / 2 + iz * cell,
        y = fh[iz * FV + ix];
      const dx = (fget(ix - 1, iz) - fget(ix + 1, iz)) / (2 * cell),
        dz = (fget(ix, iz - 1) - fget(ix, iz + 1)) / (2 * cell);
      const l = Math.hypot(dx, 1, dz);
      const i = iz * FV + ix;
      fpos.set([x, y, z], i * 3);
      fnor.set([dx / l, 1 / l, dz / l], i * 3);
      const slope = Math.hypot(dx, dz);
      const s = splatAt(x, z, y, slope, false);
      fspl.set([0, 0, s.meadow, s.forest], i * 4);
      fcol.set(bakedColor(x, z, y, slope, s), i * 3);
    }
  const fidx: number[] = [];
  const innerCells = (HALF * 2) / cell;
  const start = (FC - innerCells) / 2;
  for (let iz = 0; iz < FC; iz++)
    for (let ix = 0; ix < FC; ix++) {
      if (ix >= start && ix < start + innerCells && iz >= start && iz < start + innerCells) continue;
      // the River Village has its own terrain: leave a hole where it sits
      const ccx = -FS / 2 + (ix + 0.5) * cell,
        ccz = -FS / 2 + (iz + 0.5) * cell;
      if (Math.abs(ccx - VILLAGE.ox) < VILLAGE.half + cell * 0.2 && ccz > HALF - cell && ccz < VILLAGE.oz + VILLAGE.half + cell * 0.2) continue;
      // the Abandoned Village plot has its own terrain mesh: leave a hole where it sits (edges are aligned to this grid)
      if (Math.abs(ccx - ABANDONED.x) < ABANDONED.half && Math.abs(ccz - ABANDONED.z) < ABANDONED.half) continue;
      const a = iz * FV + ix,
        b = a + 1,
        c = a + FV,
        d = c + 1;
      fidx.push(a, c, b, b, c, d);
    }
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  fgeo.setAttribute('normal', new THREE.BufferAttribute(fnor, 3));
  fgeo.setAttribute('splat', new THREE.BufferAttribute(fspl, 4));
  fgeo.setAttribute('color', new THREE.BufferAttribute(fcol, 3));
  fgeo.setIndex(new THREE.BufferAttribute(new Uint32Array(fidx), 1));
  fgeo.computeBoundingSphere();
  const far = new THREE.Mesh(fgeo, material);
  far.name = 'Terrain_Distant_Ranges_LOD';
  far.receiveShadow = false;
  far.frustumCulled = false;

  // ---- collision (4 m grid, hidden)
  const CS = 4,
    CN = GRID / CS + 1;
  const cpos = new Float32Array(CN * CN * 3);
  for (let iz = 0; iz < CN; iz++)
    for (let ix = 0; ix < CN; ix++) {
      const x = -HALF + ix * CS,
        z = -HALF + iz * CS;
      cpos.set([x, groundY(x, z), z], (iz * CN + ix) * 3);
    }
  const cidx: number[] = [];
  for (let iz = 0; iz < CN - 1; iz++)
    for (let ix = 0; ix < CN - 1; ix++) {
      const a = iz * CN + ix,
        b = a + 1,
        c = a + CN,
        d = c + 1;
      cidx.push(a, c, b, b, c, d);
    }
  const cgeo = new THREE.BufferGeometry();
  cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
  cgeo.setIndex(new THREE.BufferAttribute(new Uint32Array(cidx), 1));
  cgeo.computeVertexNormals();
  const collision = new THREE.Mesh(cgeo, new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true }));
  collision.name = 'COL_Terrain';
  collision.visible = false;
  collision.userData.collision = true;

  const update = (cam: THREE.Vector3) => {
    for (const c of chunks) {
      const d = Math.hypot(c.center.x - cam.x, c.center.z - cam.z) - 35;
      const lod = d < 150 ? 0 : d < 380 ? 1 : 2;
      if (lod !== c.lod) {
        c.lod = lod;
        c.mesh.geometry.setIndex(c.indices[lod]);
      }
    }
  };

  return { group, chunks, far, collision, material, update };
}