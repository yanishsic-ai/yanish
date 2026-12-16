import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { BAMBOO, PEAKS, ROADS, VIEWS, WATERFALLS, WORLD } from './layout';
import { rivers, roads, waterfalls } from './terrainField';
import type { Engine } from './Engine';

function download(data: ArrayBuffer | string, name: string, mime: string) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

async function writeGLB(obj: THREE.Object3D, name: string) {
  const exporter = new GLTFExporter();
  const res = await exporter.parseAsync(obj, { binary: true, onlyVisible: false, maxTextureSize: 1024 });
  download(res as ArrayBuffer, name, 'model/gltf-binary');
}

function terrainExport(e: Engine) {
  const g = new THREE.Group();
  g.name = 'Terrain_Mountains';
  const mat = new THREE.MeshStandardMaterial({ name: 'Terrain_Baked_PBR', vertexColors: true, roughness: 0.95, metalness: 0 });
  for (const c of e.terrain.chunks) {
    const src = c.mesh.geometry;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', src.getAttribute('position'));
    geo.setAttribute('normal', src.getAttribute('normal'));
    geo.setAttribute('color', src.getAttribute('color'));
    geo.setIndex(c.indices[0]);
    const m = new THREE.Mesh(geo, mat);
    m.name = c.mesh.name;
    g.add(m);
  }
  const f = e.terrain.far.geometry;
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', f.getAttribute('position'));
  fg.setAttribute('normal', f.getAttribute('normal'));
  fg.setAttribute('color', f.getAttribute('color'));
  fg.setIndex(f.getIndex());
  const far = new THREE.Mesh(fg, mat);
  far.name = 'Terrain_Distant_Ranges_LOD';
  g.add(far);
  return g;
}

function waterExport(e: Engine) {
  const g = new THREE.Group();
  g.name = 'Water';
  const mat = new THREE.MeshStandardMaterial({ name: 'Water_PBR', color: 0x2f7b84, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.82 });
  const fmat = new THREE.MeshStandardMaterial({ name: 'Waterfall_PBR', color: 0xeaf4f8, roughness: 0.3, transparent: true, opacity: 0.7, side: THREE.DoubleSide });
  const walk = (src: THREE.Object3D, parent: THREE.Group) => {
    src.children.forEach((ch) => {
      if ((ch as THREE.Mesh).isMesh) {
        const sm = ch as THREE.Mesh;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', sm.geometry.getAttribute('position'));
        geo.setIndex(sm.geometry.getIndex());
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, ch.name.startsWith('Water_') ? mat : fmat);
        m.name = ch.name;
        parent.add(m);
      }
    });
  };
  const r = new THREE.Group();
  r.name = 'Rivers_Streams_Pools';
  const f = new THREE.Group();
  f.name = 'Waterfalls';
  walk(e.water.rivers, r);
  walk(e.water.falls, f);
  g.add(r, f);
  return g;
}

export type ExportKind = 'full' | 'terrain' | 'roads' | 'bridges' | 'vegetation' | 'bamboo' | 'rocks' | 'water' | 'collision' | 'manifest';

export async function exportWorld(e: Engine, kind: ExportKind) {
  if (kind === 'manifest') {
    download(JSON.stringify(manifest(e), null, 2), 'mountain_region_manifest.json', 'application/json');
    return;
  }
  const veg = () => e.vegetation.plants.buildExportGroup('Vegetation', (v) => v.group !== 'Bamboo');
  const bamboo = () => e.vegetation.plants.buildExportGroup('Bamboo_Forest_Existing', (v) => v.group === 'Bamboo');
  const rocks = () => e.vegetation.rocks.buildExportGroup('Rocks');
  const collision = () => {
    const g = new THREE.Group();
    g.name = 'Collision';
    const t = e.terrain.collision.clone();
    const r = e.roadsSys.collision.clone();
    t.visible = r.visible = true;
    g.add(t, r);
    return g;
  };
  switch (kind) {
    case 'terrain':
      return writeGLB(terrainExport(e), 'terrain_mountains_500m.glb');
    case 'roads': {
      const g = new THREE.Group();
      g.name = 'Roads_Network';
      g.add(e.roadsSys.roads.clone(), e.roadsSys.guardrails.clone(), e.roadsSys.viewpoints.clone());
      return writeGLB(g, 'roads_network.glb');
    }
    case 'bridges':
      return writeGLB(e.roadsSys.bridges.clone(), 'bridges.glb');
    case 'vegetation':
      return writeGLB(veg(), 'vegetation_instanced.glb');
    case 'bamboo':
      return writeGLB(bamboo(), 'bamboo_forest_existing.glb');
    case 'rocks':
      return writeGLB(rocks(), 'rocks_instanced.glb');
    case 'water':
      return writeGLB(waterExport(e), 'water_waterfalls_rivers.glb');
    case 'collision':
      return writeGLB(collision(), 'collision_terrain_roads.glb');
    case 'full': {
      const w = new THREE.Group();
      w.name = 'World_500x500';
      w.userData = { sizeMeters: WORLD, origin: 'centre', axes: '+X east, +Z south, +Y up' };
      const t = terrainExport(e);
      const rd = new THREE.Group();
      rd.name = 'Roads_Network';
      rd.add(e.roadsSys.roads.clone(), e.roadsSys.guardrails.clone(), e.roadsSys.viewpoints.clone());
      const br = e.roadsSys.bridges.clone();
      w.add(t, rd, br, waterExport(e), veg(), bamboo(), rocks(), collision());
      return writeGLB(w, 'mountain_region_full_scene.glb');
    }
  }
}

export function manifest(e: Engine) {
  return {
    name: 'Massive Realistic Mountain Ranges',
    world: { sizeMeters: [WORLD, WORLD], origin: 'centre (0,0)', axes: '+X east, +Z south, +Y up', units: 'metres' },
    notes: [
      'Environment only: no vehicles, characters, NPCs or player models.',
      'Bamboo forest region is exported separately (bamboo_forest_existing.glb) so the original assets can replace it 1:1.',
      'Roads, bridges, terrain, vegetation, rocks and water are separate modules; collision meshes are in collision_terrain_roads.glb.',
      'Vegetation uses EXT_mesh_gpu_instancing; each species exports LOD0/LOD1/LOD2 meshes (see userData.maxDistance).',
    ],
    bamboo: BAMBOO,
    peaks: PEAKS.map((p) => ({ id: p.id, name: p.name, type: p.type, x: p.x, z: p.z, heightM: p.h })),
    roads: roads.map((r) => ({
      id: r.def.id,
      name: r.def.name,
      category: r.def.category,
      kind: r.def.kind,
      widthM: r.def.width,
      lengthM: Math.round(r.s.length),
      existingNetwork: !!r.def.existing,
      start: [r.s[0].x, r.s[0].h, r.s[0].z].map((v) => +v.toFixed(1)),
      end: [r.s[r.s.length - 1].x, r.s[r.s.length - 1].h, r.s[r.s.length - 1].z].map((v) => +v.toFixed(1)),
      bridges: r.bridges.length,
      centreline: r.s.filter((_, i) => i % 4 === 0).map((q) => [+q.x.toFixed(1), +q.h.toFixed(2), +q.z.toFixed(1)]),
    })),
    rivers: rivers.map((r) => ({ id: r.def.id, name: r.def.name, centreline: r.s.filter((_, i) => i % 6 === 0).map((q) => [+q.x.toFixed(1), +q.L.toFixed(2), +q.z.toFixed(1)]) })),
    waterfalls: waterfalls.map((w, i) => ({ id: WATERFALLS[i].id, name: w.name, lip: [w.x, +w.lipH.toFixed(1), w.z], dropM: w.drop })),
    roadDefinitions: ROADS.length,
    viewpoints: VIEWS,
    counts: e.vegetation.counts,
  };
}
