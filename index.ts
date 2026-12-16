import * as THREE from 'three';
import { buildRoadMeshes, buildDirt } from './meshes';
import { buildVegetation } from './vegetation';
import { buildLamps, buildSigns, buildMirrors, buildBillboards, buildSettlementBuildings } from './props';
import { DY, K, RECT, TX, TZ, ghatsWorld, toMain } from './patch';

/**
 * The Western Ghats pass (road, hairpins, roadside shops and restaurant, lamps, signs, mirrors, billboards, forest and tea),
 * standing on the Whale mountain. No terrain mesh: the main terrain itself carries the pass heights (see patch.ts).
 * Everything is clipped to the pass rectangle.
 */
export interface GhatsPass {
  group: THREE.Group;
  update(t: number, cam: THREE.Vector3): void;
}

export function buildGhatsPass(): GhatsPass {
  const uTime = { value: 0 };
  const world = ghatsWorld();
  const group = new THREE.Group();
  group.name = 'Ghats_Pass';
  group.position.set(TX, DY, TZ);
  group.rotation.y = -Math.PI / 2;
  group.scale.setScalar(K);

  const keep = (x: number, z: number) => x >= RECT.x0 - 2 && x <= RECT.x1 + 2 && z >= RECT.z0 - 2 && z <= RECT.z1 + 2;
  group.add(buildRoadMeshes(world));
  group.add(buildDirt(world));
  const veg = buildVegetation(world, uTime, keep);
  group.add(veg.group);
  const b = buildSettlementBuildings(world);
  group.add(b.group, buildLamps(world), buildSigns(world), buildMirrors(world), buildBillboards(world));

  // clip everything outside the pass rectangle (planes in world space)
  const corner = (lx: number, lz: number) => new THREE.Vector3(...[toMain(lx, lz)[0], 0, toMain(lx, lz)[1]]);
  const c = [corner(RECT.x0, RECT.z0), corner(RECT.x1, RECT.z0), corner(RECT.x1, RECT.z1), corner(RECT.x0, RECT.z1)];
  const centre = new THREE.Vector3();
  c.forEach((p) => centre.add(p));
  centre.multiplyScalar(0.25);
  const planes: THREE.Plane[] = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i],
      d = c[(i + 1) % 4];
    const edge = new THREE.Vector3().subVectors(d, a);
    const n = new THREE.Vector3(-edge.z, 0, edge.x).normalize();
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, a);
    if (pl.distanceToPoint(centre) < 0) pl.negate();
    planes.push(pl);
  }
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      mat.clippingPlanes = planes;
      mat.clipShadows = true;
      mat.needsUpdate = true;
    }
  });

  const local = new THREE.Vector3();
  return {
    group,
    update(t, cam) {
      uTime.value = t;
      group.updateMatrixWorld();
      veg.update(group.worldToLocal(local.copy(cam)));
    },
  };
}
