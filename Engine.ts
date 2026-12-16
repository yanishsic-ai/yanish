import { buildCoastCarve } from './coastCarve';
import * as THREE from 'three';
import { Atmosphere } from './atmosphere';
import { CameraRig } from './cameraRig';
import { buildField, ext, groundY, HG, N, outsideHeight, rivers } from './terrainField';
import { createSea, type Sea } from './sea';
import { buildFalls, type Falls } from '../falls/falls';
import { buildGhatsPass, type GhatsPass } from '../ghats';
import { HALF, VIEWS, VILLAGE } from './layout';
import { RiverVillage } from './world';
import { AbandonedVillage } from './abandonedVillage';
import { buildIslandBridge } from './islandBridge';
import { buildIslandForest } from './islandForest';
import type { InstancedLODSystem } from './instancing';
import { setWorldVariants } from './villageVegetation';
import { setExtraPlaces, type Place } from './places';
import { LINK, River } from './terrain';
import { buildRoads, type RoadsSystem } from './roadsMesh';
import { buildTerrain, terrainTime, type TerrainSystem } from './terrainMesh';
import { makeTextures, type TextureSet } from './textures';
import { buildVegetation, type VegetationSystem } from './vegetation';
import { windUniforms } from './plants';
import { buildWater, type WaterSystem } from './waterMesh';
import { WaterReflection, type WaterAnchor } from './waterReflection';

export type Quality = 'low' | 'medium' | 'high';

const tick = () => new Promise<void>((r) => setTimeout(r, 16));

export class Engine {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.4, 9000);
  rig!: CameraRig;
  atmosphere!: Atmosphere;
  terrain!: TerrainSystem;
  roadsSys!: RoadsSystem;
  water!: WaterSystem;
  village?: RiverVillage;
  abandoned?: AbandonedVillage;
  islandForest!: InstancedLODSystem;
  reflection!: WaterReflection;
  private vCam = new THREE.Vector3();
  private vFocus = new THREE.Vector3();
  vegetation!: VegetationSystem;
  tex!: TextureSet;
  world = new THREE.Group();
  collisionGroup = new THREE.Group();
  quality: Quality = 'medium';
  sea!: Sea;
  stats = { fps: 0, tris: 0, calls: 0, drawn: 0, instances: 0 };
  private raf = 0;
  falls?: Falls;
  ghats?: GhatsPass;
  private basePR = 1;
  private warm = 0;
  private prCool = 0;
  private clock = new THREE.Clock();
  private fpsAcc = 0;
  private fpsN = 0;
  private running = false;
  onStats?: () => void;

  constructor(private canvas: HTMLCanvasElement) {}

  async init(progress: (p: number, label: string) => void) {
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.info.autoReset = false;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.68;
    this.world.name = 'World_500x500';
    this.scene.add(this.world);

    progress(0.04, 'Generating PBR textures');
    await tick();
    this.tex = makeTextures();

    progress(0.14, 'Raising mountains, carving valleys & rivers');
    await tick();
    buildField();
    // where the River Village joins: directly downstream of the mountain river's end
    {
      const end = rivers[0].s[rivers[0].s.length - 1];
      VILLAGE.oy = end.L;
      VILLAGE.ox = end.x - new River(5).cx(-VILLAGE.half);
      buildCoastCarve(); // the shore now follows the forest edge
      LINK.enabled = true;
      LINK.coastH = (xl: number, zl: number) => outsideHeight(xl + VILLAGE.ox, zl + VILLAGE.oz) - VILLAGE.oy;
      LINK.riverHW = Math.max(6, end.hw * 1.15);
      LINK.edgeH = (xl: number) => groundY(THREE.MathUtils.clamp(xl + VILLAGE.ox, -HALF + 1, HALF - 1), HALF - 1) - VILLAGE.oy;
    }

    progress(0.3, 'Building terrain chunks & distant ranges');
    await tick();
    this.terrain = buildTerrain(this.tex);
    this.world.add(this.terrain.group, this.terrain.far);
    // open sea on every side: one huge animated plane with a hole where the real terrain (mountains + village) lies
    this.sea = createSea();
    this.world.add(this.sea.mesh);

    progress(0.45, 'Laying roads, hairpins, guardrails & bridges');
    await tick();
    this.roadsSys = buildRoads(this.tex);
    this.world.add(this.roadsSys.roads, this.roadsSys.guardrails, this.roadsSys.bridges, this.roadsSys.viewpoints);

    progress(0.56, 'Flowing rivers & waterfalls');
    await tick();
    this.water = buildWater(this.tex);
    this.world.add(this.water.group);

    progress(0.66, 'Growing forests, bamboo & undergrowth');
    await tick();
    this.vegetation = buildVegetation(this.tex);
    this.world.add(this.vegetation.plants.group, this.vegetation.rocks.group);

    this.collisionGroup.name = 'Collision';
    this.collisionGroup.add(this.terrain.collision, this.roadsSys.collision);
    this.collisionGroup.visible = false;
    this.world.add(this.collisionGroup);

    progress(0.9, 'Lighting the morning sky');
    await tick();
    this.camera.position.set(0, 20, 0);
    this.atmosphere = new Atmosphere(this.scene, renderer, this.camera, this.tex);
    this.falls = buildFalls(this.atmosphere.sunDir);
    this.world.add(this.falls.group);
    renderer.localClippingEnabled = true;
    // the Western Ghats pass, standing on the Whale mountain where the old Whale Hairpins were
    this.ghats = buildGhatsPass();
    this.world.add(this.ghats.group);
    progress(0.92, 'Building the River Village downstream');
    await tick();
    setWorldVariants(this.vegetation.variants);
    this.village = await RiverVillage.create(this.scene, null, (f) => progress(0.92 + f * 0.04, 'Building the River Village downstream'));
    this.village.root.position.set(VILLAGE.ox, VILLAGE.oy, VILLAGE.oz);
    // second map: the abandoned village, placed on the western plain where the pin was dropped
    this.abandoned = await AbandonedVillage.create(this.world, (f, msg) => progress(0.96 + f * 0.035, msg), this.quality === 'low');
    {
      const V = this.village;
      const gx = (x: number) => x + VILLAGE.ox,
        gz = (z: number) => z + VILLAGE.oz;
      const rx = (z: number) => V.river.cx(z);
      const extra: Omit<Place, 'n'>[] = [];
      for (const sp of V.spots) extra.push({ name: sp.name, kind: 'village', x: gx(sp.x), z: gz(sp.z), radius: 40 });
      const area = (name: string, x: number, z: number, radius: number, kind: Place['kind'] = 'village') => extra.push({ name, kind, x: gx(x), z: gz(z), radius });
      area('Village Gate', rx(-560), -560, 90);
      area('Rope Bridge', rx(-285), -285, 40);
      area('Upper Village', rx(-200), -200, 110);
      area('Trestle Bridge', rx(185), 185, 40);
      area('Village Waterfront', rx(60), 60, 100);
      area('Farm Meadows', rx(260) + 140, 260, 110);
      area('Far Trestle Bridge', rx(330), 330, 40);
      area('Lower Village', rx(380), 400, 110);
      area('River Mouth', rx(520), 520, 70, 'coast');
      area('Sandy Beach', 0, 510, 150, 'coast');
      area('East Hills', 420, 0, 150, 'village');
      area('West Hills', -420, 0, 150, 'village');
      area('Open Sea', 0, 740, 220, 'coast');
      extra.push({ name: 'North Beach', kind: 'coast', x: 0, z: -330, radius: 120 });
      extra.push({ name: 'East Beach', kind: 'coast', x: 330, z: 0, radius: 120 });
      extra.push({ name: 'West Beach', kind: 'coast', x: -330, z: 0, radius: 120 });
      extra.push({ name: 'Island Bridge', kind: 'road', x: -462, z: -212.5, radius: 60 });
      extra.push({ name: 'Island Beach', kind: 'coast', x: -800 + 215, z: -212.5, radius: 60 });
      extra.push(...this.abandoned.places());
      setExtraPlaces(extra);
    }
    const vt = this.village.terrain;
    const av = this.abandoned;
    ext.ground = (x, z) =>
      Math.abs(x - VILLAGE.ox) <= VILLAGE.half && Math.abs(z - VILLAGE.oz) <= VILLAGE.half ? vt.h(x - VILLAGE.ox, z - VILLAGE.oz) + VILLAGE.oy : av.ground(x, z);
    this.world.add(buildIslandBridge());
    this.islandForest = buildIslandForest(this.vegetation.variants);
    this.world.add(this.islandForest.group);
    this.atmosphere.waterUniforms = this.water.uniforms;
    this.atmosphere.syncWater();

    // planar reflections for both rivers: surroundings (trees, banks, houses, sky) mirror in the water
    this.reflection = new WaterReflection();
    const anchors: WaterAnchor[] = [];
    for (const r of rivers) for (let i = 0; i < r.s.length; i += 2) anchors.push({ x: r.s[i].x, z: r.s[i].z, y: r.s[i].L + 0.02 });
    this.reflection.setAnchors(anchors);
    this.reflection.setVillage({
      x0: VILLAGE.ox - VILLAGE.half,
      x1: VILLAGE.ox + VILLAGE.half,
      z0: VILLAGE.oz - VILLAGE.half,
      z1: VILLAGE.oz + VILLAGE.half,
      y: VILLAGE.oy + 0.02,
    });
    this.reflection.hide = [this.water.group, this.village.water.group];

    this.rig = new CameraRig(this.camera, this.canvas);
    const sx = -12,
      sz = 80;
    this.rig.setView(new THREE.Vector3(sx, groundY(sx, sz) + 10, sz), new THREE.Vector3(26, 78, -170));
    this.setQuality('medium');
    this.resize();
    window.addEventListener('resize', this.resize);
    this.vegetation.plants.update(this.camera, 0, true);
    this.vegetation.rocks.update(this.camera, 0, true);
    this.islandForest.update(this.camera, 0, true);
    this.vegetation.plants.group.traverse(() => {});
    progress(1, 'Ready');
  }

  setQuality(q: Quality) {
    this.quality = q;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pr = q === 'low' ? Math.min(dpr, 0.85) : q === 'medium' ? Math.min(dpr, 1) : Math.min(dpr, 1.75);
    this.basePR = pr;
    this.renderer.setPixelRatio(pr);
    if (q === 'low') this.atmosphere.setShadowQuality(1024, 110);
    else if (q === 'medium') this.atmosphere.setShadowQuality(2048, 150);
    else this.atmosphere.setShadowQuality(4096, 220);
    const ds = q === 'low' ? 0.6 : q === 'medium' ? 0.85 : 1.35;
    this.vegetation.plants.distScale = ds;
    if (this.islandForest) this.islandForest.distScale = ds;
    this.vegetation.rocks.distScale = ds;
    this.atmosphere.bloom.enabled = q !== 'low';
    this.reflection.setScale(q === 'low' ? 0.3 : q === 'medium' ? 0.45 : 0.65);
    this.resize();
    this.vegetation.plants.update(this.camera, 0, true);
    this.vegetation.rocks.update(this.camera, 0, true);
  }

  resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth,
      h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.atmosphere?.resize(w, h, this.renderer.getPixelRatio());
    this.reflection?.resize(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
  };

  setCollisionVisible(v: boolean) {
    this.collisionGroup.visible = v;
    this.terrain.collision.visible = v;
    this.roadsSys.collision.visible = v;
  }

  flyToMap(x: number, z: number) {
    const g = groundY(x, z);
    const from = this.camera.position;
    const dir = new THREE.Vector3(x - from.x, 0, z - from.z);
    if (dir.lengthSq() < 1) dir.set(0, 0, -1);
    dir.normalize();
    const pos = new THREE.Vector3(x - dir.x * 40, g + 38, z - dir.z * 40);
    const look = new THREE.Vector3(x + dir.x * 80, g + 20, z + dir.z * 80);
    this.rig.flyTo(pos, look, 6);
  }

  flyToView(i: number) {
    const v = VIEWS[i];
    this.rig.flyToView(v.pos, v.look, 7);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (this.paused) {
        this.clock.getDelta(); // swallow the time so nothing jumps on resume
        return;
      }
      this.frame();
    };
    loop();
  }

  /** freeze / unfreeze the world (the last rendered frame stays on screen) */
  paused = false;
  setPaused(v: boolean) {
    this.paused = v;
    if (!v) this.clock.getDelta();
  }

  private forward = new THREE.Vector3();
  private focus = new THREE.Vector3();
  frame(dtOverride?: number) {
    const dt = dtOverride ?? Math.min(0.1, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.renderer.info.reset();
    this.rig.update(dt);
    windUniforms.uTime.value = t;
    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.terrain.update(this.camera.position);
    this.vegetation.plants.update(this.camera, t);
    this.islandForest.update(this.camera, t);
    this.vegetation.rocks.update(this.camera, t);
    this.water.update(t, this.camera.position);
    this.sea.update(t);
    this.ghats?.update(t, this.camera.position);
    this.falls?.update(t, this.canvas.clientHeight || window.innerHeight);
    terrainTime.value = t;
    this.camera.getWorldDirection(this.forward);
    this.focus.copy(this.camera.position).addScaledVector(this.forward, 45);
    this.focus.y = groundY(this.focus.x, this.focus.z);
    if (this.village) {
      const off = this.village.root.position;
      this.vCam.copy(this.camera.position).sub(off);
      this.vFocus.copy(this.focus).sub(off);
      this.village.update(this.vCam, this.vFocus, t);
    }
    this.abandoned?.update(this.camera.position, t);
    this.atmosphere.update(t, this.focus);
    this.reflection.render(this.renderer, this.scene, this.camera);
    this.atmosphere.composer.render(dt);
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.stats.fps = Math.round(this.fpsN / this.fpsAcc);
      this.stats.tris = this.renderer.info.render.triangles;
      this.stats.calls = this.renderer.info.render.calls;
      this.stats.drawn = this.vegetation.plants.stats.drawn + this.vegetation.rocks.stats.drawn;
      this.stats.instances = this.vegetation.plants.stats.instances + this.vegetation.rocks.stats.instances;
      // adaptive resolution: drop render scale when the GPU struggles, recover when it has headroom
      this.warm += this.fpsAcc;
      this.prCool -= this.fpsAcc;
      if (this.warm > 3 && this.prCool <= 0) {
        const cur = this.renderer.getPixelRatio();
        const fps = this.stats.fps;
        let next = cur;
        if (fps < 30 && cur > 0.5) next = Math.max(0.5, cur - (fps < 18 ? 0.15 : 0.08));
        else if (fps > 56 && cur < this.basePR) next = Math.min(this.basePR, cur + 0.05);
        if (Math.abs(next - cur) > 0.001) {
          this.renderer.setPixelRatio(next);
          this.resize();
          this.prCool = 1.2;
        }
      }
      this.fpsAcc = 0;
      this.fpsN = 0;
      this.onStats?.();
    }
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.rig?.dispose();
    this.renderer?.dispose();
  }

  heightGrid() {
    return { HG, N };
  }
}