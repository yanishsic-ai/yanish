import * as THREE from 'three';
import {
  makeWood,
  makeThatch,
  makeShingle,
  makeTin,
  makeBambooMat,
  makeBambooPole,
  makeBark,
  makeRock,
  makeCloth,
  makeDetail,
  makeNet,
  makeWaterNormal,
  makeFoliageAtlas,
  type TexPair,
  type Atlas,
} from './villageTextures';

export const wind = { uTime: { value: 0 } };

function std(t: TexPair, tile: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}, bump = 1.3) {
  for (const x of [t.map, t.bump]) x.repeat.set(1 / tile, 1 / tile);
  return new THREE.MeshStandardMaterial({
    map: t.map,
    bumpMap: t.bump,
    bumpScale: bump,
    roughness: 0.9,
    metalness: 0,
    vertexColors: true,
    ...o,
  });
}

function addWind(m: THREE.MeshStandardMaterial, amp: number, base: number, gain: number, freq: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 wp = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        #else
          vec2 wp = vec2(0.0);
        #endif
        float wph = uTime * ${freq.toFixed(2)} + wp.x * 0.21 + wp.y * 0.17 + position.x * 0.9 + position.z * 0.7;
        float wk = ${amp.toFixed(3)} * (${base.toFixed(2)} + clamp(position.y * ${gain.toFixed(3)}, 0.0, 1.0));
        transformed.x += sin(wph) * wk;
        transformed.z += cos(wph * 0.83) * wk * 0.8;
        transformed.y += sin(wph * 1.7) * wk * 0.12;`
      );
  };
  m.customProgramCacheKey = () => `wind${amp}${base}${gain}${freq}`;
}

export interface Assets {
  M: Record<string, THREE.Material>;
  atlas: Atlas;
  detail: THREE.Texture;
  waterNormal: THREE.DataTexture;
}

export function createMaterials(): Assets {
  const M: Record<string, THREE.Material> = {};
  M.wood_dark = std(makeWood({ base: [92, 64, 42], rows: 8, gray: 0.25, moss: 0.25, seed: 11 }), 2);
  M.wood_mid = std(makeWood({ base: [132, 94, 60], rows: 7, gray: 0.3, moss: 0.1, seed: 12 }), 2);
  M.wood_gray = std(makeWood({ base: [140, 128, 110], rows: 9, gray: 0.8, moss: 0.3, seed: 13 }), 2);
  M.wood_floor = std(makeWood({ base: [112, 82, 54], rows: 6, gray: 0.4, moss: 0.15, seed: 14 }), 2);
  M.beam = std(makeWood({ base: [78, 54, 36], rows: 3, gray: 0.35, moss: 0.2, seed: 15 }), 2);
  M.bamboo_mat = std(makeBambooMat(21), 1.5);
  M.bamboo_pole = std(makeBambooPole(22), 1, { roughness: 0.6 });
  M.thatch = std(makeThatch({ base: [160, 124, 68], seed: 31, moss: 0.2 }), 2, { roughness: 1 }, 2);
  M.thatch_dark = std(makeThatch({ base: [100, 80, 50], seed: 32, moss: 0.6 }), 2, { roughness: 1 }, 2);
  M.thatch_grey = std(makeThatch({ base: [128, 115, 86], seed: 33, moss: 0.4 }), 2, { roughness: 1 }, 2);
  M.shingle = std(makeShingle(41), 1.5, { roughness: 0.95 });
  M.tin = std(makeTin(42), 1.5, { roughness: 0.55, metalness: 0.5 });
  M.bark_teak = std(makeBark({ base: [118, 106, 92], seed: 51 }), 2, { roughness: 1 }, 2);
  M.bark_dark = std(makeBark({ base: [78, 62, 48], seed: 52 }), 2, { roughness: 1 }, 2);
  M.bark_palm = std(makeBark({ base: [138, 122, 100], seed: 53, rings: true }), 2, { roughness: 1 }, 2);
  M.rock = std(makeRock(61), 2, { roughness: 0.95 }, 2);
  M.cloth_red = std(makeCloth([140, 40, 32], 71), 1, { roughness: 1, side: THREE.DoubleSide });
  M.cloth_ochre = std(makeCloth([176, 130, 52], 72), 1, { roughness: 1, side: THREE.DoubleSide });
  M.cloth_blue = std(makeCloth([40, 62, 104], 73), 1, { roughness: 1, side: THREE.DoubleSide });
  M.cloth_cream = std(makeCloth([196, 184, 150], 74), 1, { roughness: 1, side: THREE.DoubleSide });
  M.clay = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.7 });
  M.iron = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.7 });
  M.rope = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1 });
  M.lamp = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.62, 0.25), emissiveIntensity: 2.2, vertexColors: false });
  M.proxy_wall = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  M.proxy_roof = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  M.glint = new THREE.MeshBasicMaterial({ color: 0xffd67a, transparent: true, opacity: 0.0, depthWrite: false });

  const net = makeNet();
  net.repeat.set(1, 1);
  M.net = new THREE.MeshStandardMaterial({ map: net, transparent: false, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true, roughness: 1 });
  M.net.alphaToCoverage = true;
  // The net texture has transparent background, so use its alpha
  (M.net as THREE.MeshStandardMaterial).alphaMap = null;

  const atlas = makeFoliageAtlas();
  const fol = (amp: number, base: number, gain: number, freq: number) => {
    const m = new THREE.MeshStandardMaterial({
      map: atlas.texture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0,
    });
    m.alphaToCoverage = true;
    addWind(m, amp, base, gain, freq);
    return m;
  };
  M.leaf = fol(0.22, 0.25, 0.08, 1.4);
  M.frond = fol(0.35, 0.3, 0.1, 1.9);
  M.plant = fol(0.14, 0.0, 0.9, 2.2);
  M.grass = fol(0.1, 0.0, 1.6, 2.6);
  M.lily = new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.5 });
  M.lily.alphaToCoverage = true;
  // Trunks / branches for vegetation use vertex-coloured bark
  M.trunk_teak = M.bark_teak;
  M.trunk_dark = M.bark_dark;
  M.trunk_palm = M.bark_palm;

  const detail = makeDetail();
  const waterNormal = makeWaterNormal();
  return { M, atlas, detail, waterNormal };
}
