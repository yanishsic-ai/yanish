import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { FALLS_SITE } from '../world/layout';
import { groundY, normalAt, waterfalls } from '../world/terrainField';
import { rng, smooth } from './noise';
import { cloudTexture, waterNormalTexture, woodTextures } from './fallTextures';

/**
 * Aiguille Falls, rebuilt with the tropical-waterfall look: layered water sheet, plunge pool with foam, spray, mist,
 * plus a stone terrace with benches beside the pool. Everything sits on the main map's own terrain (no new trees, no bridge).
 */
const wf = waterfalls[0];
const { wl: WL, pool: P, plaza: Q } = FALLS_SITE;
const toWorld = (s: number, t: number): [number, number] => [wf.x + wf.ux * s - wf.uz * t, wf.z + wf.uz * s + wf.ux * t];
const yaw = Math.atan2(wf.ux, wf.uz);

const NOISE_GLSL = /* glsl */ `
float pw_h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453123); }
float pw_n(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(pw_h(i),pw_h(i+vec2(1.0,0.0)),f.x), mix(pw_h(i+vec2(0.0,1.0)),pw_h(i+vec2(1.0,1.0)),f.x), f.y);
}
float pw_f(vec2 p){ return pw_n(p)*0.55 + pw_n(p*2.13+3.1)*0.3 + pw_n(p*4.4-7.3)*0.15; }
`;

export interface Falls {
  group: THREE.Group;
  update(t: number, viewportH: number): void;
}

export function buildFalls(sun: THREE.Vector3): Falls {
  const uTime = { value: 0 };
  const group = new THREE.Group();
  group.name = 'Aiguille_Falls';
  const sprayScales: { value: number }[] = [];

  // plunge point (where the sheet meets the pool) and pool centre in world space
  const plungeS = P.s - P.rs * 0.55;
  const [plx, plz] = toWorld(plungeS, 0);
  const [pcx, pcz] = toWorld(P.s, P.t);

  // ---------------------------------------------------------------- pool
  const buildPool = () => {
    const ext = 20;
    const W = 256;
    const data = new Uint8Array(W * W);
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++) {
        const x = pcx - ext + ((i + 0.5) / W) * ext * 2;
        const z = pcz - ext + ((j + 0.5) / W) * ext * 2;
        data[j * W + i] = Math.min(255, (Math.max(0, WL - groundY(x, z)) / 6) * 255);
      }
    const depthTex = new THREE.DataTexture(data, W, W, THREE.RedFormat, THREE.UnsignedByteType);
    depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter;
    depthTex.wrapS = depthTex.wrapT = THREE.ClampToEdgeWrapping;
    depthTex.needsUpdate = true;

    const geo = new THREE.CircleGeometry(1, 96);
    geo.scale(P.rt * 1.45, P.rs * 1.45, 1);
    const water = new Water(geo, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: waterNormalTexture(),
      sunDirection: sun.clone().normalize(),
      sunColor: 0xfff1d6,
      waterColor: 0x07463f,
      distortionScale: 2.6,
      fog: true,
      alpha: 0.95,
      clipBias: 0.001,
    });
    water.rotation.order = 'YXZ';
    water.rotation.set(-Math.PI / 2, yaw, 0);
    water.position.set(pcx, WL, pcz);
    water.renderOrder = 1;
    const mat = water.material as THREE.ShaderMaterial;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.uniforms.size.value = 14;
    mat.uniforms.uDepthTex = { value: depthTex };
    mat.uniforms.uRect = { value: new THREE.Vector4(pcx - ext, pcz - ext, ext * 2, ext * 2) };
    mat.uniforms.uPlunge = { value: new THREE.Vector2(plx, plz) };
    mat.uniforms.uShallow = { value: new THREE.Color(0x2c8f78) };

    let fs = mat.fragmentShader;
    const rep = (a: string, b: string) => {
      if (!fs.includes(a)) console.warn('Water shader patch missed:', a);
      fs = fs.replace(a, b);
    };
    rep('uniform vec3 waterColor;', `uniform vec3 waterColor; uniform sampler2D uDepthTex; uniform vec4 uRect; uniform vec2 uPlunge; uniform vec3 uShallow;\n${NOISE_GLSL}`);
    rep(
      'vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor;',
      `vec2 dUV = (worldPosition.xz - uRect.xy) / uRect.zw;
       float wDepth = texture2D(uDepthTex, dUV).r * 6.0;
       vec3 scatter = (0.35 + 0.65*max( 0.0, dot( surfaceNormal, eyeDirection ) )) * mix(uShallow*0.8, waterColor, smoothstep(0.0, 2.6, wDepth));`,
    );
    rep('* getShadowMask(),', '* (0.4 + 0.6*getShadowMask()),');
    rep(
      'gl_FragColor = vec4( outgoingLight, alpha );',
      `
      float shoreN = pw_f(worldPosition.xz*1.7 + vec2(time*0.15, -time*0.1));
      float shore = 1.0 - smoothstep(0.02, 0.30 + shoreN*0.25, wDepth);
      vec2 pd = (worldPosition.xz - uPlunge) * vec2(0.62, 1.0);
      float d = length(pd);
      float zone = 1.0 - smoothstep(1.5, 12.0, d);
      float fa = pw_f(worldPosition.xz*0.95 + vec2(time*0.35, -time*0.6));
      float fb = pw_f(worldPosition.xz*2.9 - vec2(time*0.7, time*0.35));
      float plunge = zone * smoothstep(0.38, 0.72, fa*0.62 + fb*0.38 + zone*0.45 - 0.12);
      float core = 1.0 - smoothstep(1.2, 5.0, d);
      float foam = clamp(max(shore*0.85, plunge) + core, 0.0, 1.0);
      float trail = (1.0 - smoothstep(8.0, 22.0, d)) * smoothstep(0.62, 0.8, pw_f(vec2(worldPosition.x*1.4, worldPosition.z*0.45 - time*0.5)));
      foam = max(foam, trail*0.55*step(uPlunge.y, worldPosition.z));
      vec3 foamCol = vec3(0.86,0.93,0.92) * (0.55 + 0.45*getShadowMask());
      outgoingLight = mix(outgoingLight, foamCol, foam);
      float wa = alpha * smoothstep(0.0, 0.22, wDepth);
      wa = clamp(wa + foam*0.6*step(0.001, wDepth + 0.02), 0.0, 1.0);
      gl_FragColor = vec4( outgoingLight, wa );`,
    );
    mat.fragmentShader = fs;
    mat.needsUpdate = true;
    return water;
  };
  const pool = buildPool();
  group.add(pool);

  // ---------------------------------------------------------------- sheet of falling water (follows the real cliff)
  const fallMaterial = (seed: number, alpha: number, speed: number, drop: number) =>
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime, uSeed: { value: seed }, uAlpha: { value: alpha }, uSpeed: { value: speed }, uH: { value: drop } },
      ]),
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position,1.0);
          wp.xz += vec2(sin(wp.y*0.35 + wp.x*0.6), 0.0) * 0.05 * (1.0-uv.y);
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uSeed, uAlpha, uSpeed, uH;
        varying vec2 vUv; varying vec3 vW;
        ${NOISE_GLSL}
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          float fallM = vUv.y * uH;
          float t = uTime * uSpeed;
          float s1 = pw_n(vec2(vW.x*2.6 + uSeed, fallM*0.28 - t*7.0));
          float s2 = pw_n(vec2(vW.x*8.0 + uSeed*2.0, fallM*0.8 - t*10.5));
          float s3 = pw_n(vec2(vW.x*24.0 - uSeed, fallM*2.2 - t*16.0));
          float streak = s1*0.45 + s2*0.33 + s3*0.22;
          float aer = smoothstep(0.0, 0.85, vUv.y);
          vec3 deep = vec3(0.34,0.55,0.55);
          vec3 white = vec3(0.93,0.97,0.98);
          vec3 col = mix(deep, white, clamp(streak*0.55 + aer*0.85, 0.0, 1.0));
          col += vec3(1.0,0.93,0.8) * pow(s3, 3.0) * 0.35 * (0.3+aer);
          col *= 0.82 + 0.18*s2;
          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          edge *= 0.7 + 0.3*pw_n(vec2(vW.y*0.45 + uSeed, vUv.x*5.0));
          float a = edge * uAlpha * mix(0.72, 1.0, clamp(streak*0.6 + aer*0.6, 0.0, 1.0));
          a *= smoothstep(0.0, 0.03, vUv.y);
          a *= 1.0 - smoothstep(0.95, 1.0, vUv.y) * 0.5;
          gl_FragColor = vec4(col*0.95, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
    });

  const buildSheet = () => {
    // rows down the fall axis
    const rowsS: number[] = [];
    let s = -2.5;
    let lastY = groundY(...toWorld(s, 0));
    while (s < plungeS) {
      rowsS.push(s);
      const y = groundY(...toWorld(s, 0));
      const steep = Math.abs(y - lastY) > 0.35;
      lastY = y;
      s += steep ? 0.18 : 0.6;
    }
    rowsS.push(plungeS);
    const COLS = 17;
    const half = (r: number) => 4.4 + 2.6 * Math.pow(r, 1.1);
    // arc length per row (centre line)
    const arcs: number[] = [0];
    const centre = rowsS.map((rs) => {
      const [x, z] = toWorld(rs, 0);
      return new THREE.Vector3(x, groundY(x, z), z);
    });
    for (let i = 1; i < centre.length; i++) arcs.push(arcs[i - 1] + centre[i].distanceTo(centre[i - 1]));
    const total = arcs[arcs.length - 1];
    const build = (off: number, widthScale: number, flareScale: number) => {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const n = new THREE.Vector3();
      rowsS.forEach((rs, j) => {
        const r = arcs[j] / total;
        const hw = half(r) * widthScale;
        for (let k = 0; k < COLS; k++) {
          const c = k / (COLS - 1);
          const t = (c - 0.5) * 2 * hw;
          const [x, z] = toWorld(rs, t);
          const gy = groundY(x, z);
          normalAt(x, z, n);
          const flare = 0.18 * Math.sqrt(Math.max(0, wf.lipH - gy)) * flareScale * (1 - n.y);
          const o = off + flare;
          pos.push(x + n.x * o, gy + n.y * o + 0.05, z + n.z * o);
          uv.push(c, r);
        }
        if (j > 0)
          for (let k = 0; k < COLS - 1; k++) {
            const a = (j - 1) * COLS + k;
            idx.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1);
          }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    };
    const back = new THREE.Mesh(build(0.75, 1, 1), fallMaterial(1.3, 1.0, 1.0, total));
    const front = new THREE.Mesh(build(1.2, 0.92, 1.1), fallMaterial(7.9, 0.75, 1.18, total));
    back.renderOrder = 2;
    front.renderOrder = 3;
    back.name = 'Falls_sheet_back';
    front.name = 'Falls_sheet_front';
    return [back, front];
  };
  group.add(...buildSheet());

  // ---------------------------------------------------------------- spray
  const SPRAY_VERT = /* glsl */ `
    uniform float uTime, uScale, uPeriod, uSize, uFloor;
    attribute vec3 aVel; attribute float aSeed; attribute float aSz;
    varying float vA;
    void main(){
      float t = mod(uTime + aSeed*uPeriod, uPeriod);
      vec3 p = position + aVel*t;
      p.y -= 4.9*t*t;
      float alive = step(uFloor, p.y);
      vA = alive * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(uPeriod*0.8, uPeriod, t)*0.3);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = clamp(uSize*aSz*uScale/(-mv.z), 1.0, 48.0);
      gl_Position = projectionMatrix * mv;
    }`;
  const SPRAY_FRAG = /* glsl */ `
    uniform float uOpacity; uniform vec3 uColor; varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.05, d) * vA * uOpacity;
      if (a < 0.003) discard;
      gl_FragColor = vec4(uColor, a);
    }`;
  const sprayPoints = (
    count: number,
    period: number,
    size: number,
    opacity: number,
    floorY: number,
    gen: (r: () => number) => { p: [number, number, number]; v: [number, number, number] },
    seed: number,
  ) => {
    const r = rng(seed);
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const sd = new Float32Array(count);
    const sz = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const g = gen(r);
      pos.set(g.p, i * 3);
      vel.set(g.v, i * 3);
      sd[i] = r();
      sz[i] = 0.5 + r() * 1.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
    geo.setAttribute('aSz', new THREE.BufferAttribute(sz, 1));
    const uScale = { value: 600 };
    sprayScales.push(uScale);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uScale,
        uPeriod: { value: period },
        uSize: { value: size },
        uFloor: { value: floorY },
        uOpacity: { value: opacity },
        uColor: { value: new THREE.Color(0.92, 0.97, 1.0) },
      },
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const pts = new THREE.Points(mat ? geo : geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 4;
    return pts;
  };
  const [lx, lz] = toWorld(0.6, 0);
  const [px0, pz0] = [plx, plz];
  group.add(
    // veil of droplets peeling off the lip
    sprayPoints(2600, 3.4, 0.3, 0.38, WL + 0.1, (r) => {
      const c = r();
      return { p: [lx + (c - 0.5) * 11, wf.lipH - 0.3, lz + 0.9 + r() * 0.4], v: [(c - 0.5) * 1.6 + (r() - 0.5) * 0.4, -0.2, 1.1 + r() * 0.3] };
    }, 5),
    // splash at the plunge point
    sprayPoints(3000, 2.3, 0.26, 0.7, WL, (r) => {
      const dx = (r() + r() - 1) * 7;
      return { p: [px0 + dx, WL + 0.3, pz0 + (r() - 0.35) * 2.6], v: [dx * 0.28 + (r() - 0.5) * 2.5, 2.5 + Math.pow(r(), 1.6) * 9, 0.4 + r() * 3.2] };
    }, 9),
    sprayPoints(900, 4.2, 0.7, 0.1, WL, (r) => {
      const dx = (r() + r() - 1) * 8;
      return { p: [px0 + dx, WL + 0.6 + r() * 3, pz0 + r() * 4], v: [dx * 0.12 + (r() - 0.5), 0.4 + r() * 1.8, 0.8 + r() * 2.4] };
    }, 14),
  );

  // ---------------------------------------------------------------- mist
  const buildMist = () => {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    const r = rng(31);
    const items: number[][] = [];
    for (let i = 0; i < 70; i++) items.push([px0 + (r() - 0.5) * 16, WL + 0.5 + r() * 5, pz0 + (r() - 0.3) * 12, 0.12 + r() * 0.18, 9 + r() * 10, 0.05 + r() * 0.05, 1.2 + r() * 3, 0.8 + r() * 2.5]);
    for (let i = 0; i < 26; i++) items.push([px0 + (r() - 0.5) * 9, WL + 4 + r() * 30, pz0 - 4 - r() * 4, 0.08 + r() * 0.1, 10 + r() * 9, 0.04 + r() * 0.04, 0.8 + r() * 1.5, 0.5 + r() * 1.5]);
    for (let i = 0; i < 30; i++) {
      const a = r() * Math.PI * 2;
      const k = Math.sqrt(r());
      items.push([pcx + Math.cos(a) * 14 * k, WL + 0.6 + r() * 1.8, pcz + 3 + Math.sin(a) * 12 * k, 0.07 + r() * 0.08, 11 + r() * 12, 0.02 + r() * 0.02, 0.3 + r(), 0.2 + r() * 0.8]);
    }
    const n = items.length;
    const aPos = new Float32Array(n * 3);
    const aData = new Float32Array(n * 4);
    const aMove = new Float32Array(n * 4);
    items.forEach((it, i) => {
      aPos.set([it[0], it[1], it[2]], i * 3);
      aData.set([r(), it[4], it[5] * 6 + 0.015, it[3]], i * 4);
      aMove.set([it[6], it[7], 0.5 + r(), r() * 6.28], i * 4);
    });
    geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(aPos, 3));
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    geo.setAttribute('aMove', new THREE.InstancedBufferAttribute(aMove, 4));
    geo.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime, uMap: { value: cloudTexture() }, uColor: { value: new THREE.Color(0.9, 0.95, 0.96) } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec3 aPos; attribute vec4 aData; attribute vec4 aMove;
        varying vec2 vUv; varying float vA;
        void main(){
          float life = fract(uTime*aData.z + aData.x);
          vec3 c = aPos;
          c.y += life * aMove.x * 3.0;
          c.x += life * aMove.y * (aData.x - 0.5) * 6.0 + sin(uTime*0.2 + aMove.w)*1.0;
          c.z += life * aMove.y * 1.6 + cos(uTime*0.17 + aMove.w)*0.8;
          vec4 mv = modelViewMatrix * vec4(c, 1.0);
          float ang = aMove.w + uTime*0.03*(aData.x-0.5);
          float s = sin(ang), co = cos(ang);
          vec2 q = vec2(position.x*co - position.y*s, position.x*s + position.y*co);
          float size = aData.y * (0.7 + life*0.6);
          mv.xy += q * size;
          vUv = uv;
          vA = aData.w * 0.3 * sin(3.14159*life);
          vA *= smoothstep(4.0, 22.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec3 uColor; varying vec2 vUv; varying float vA;
        void main(){
          float a = texture2D(uMap, vUv).a * vA;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.name = 'Falls_mist';
    return mesh;
  };
  group.add(buildMist());

  // ---------------------------------------------------------------- seating terrace
  const buildSeating = () => {
    const g = new THREE.Group();
    g.name = 'Falls_seating';
    const wood = woodTextures(256);
    wood.map.wrapS = wood.map.wrapT = THREE.RepeatWrapping;
    const woodMat = new THREE.MeshStandardMaterial({ map: wood.map, bumpMap: wood.bump, bumpScale: 1.2, roughness: 0.88, color: 0xd9c4a6 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8c8a82, roughness: 0.95 });
    const stoneDark = new THREE.MeshStandardMaterial({ color: 0x6f6e68, roughness: 0.97 });
    const [cx, cz] = toWorld(Q.s, Q.t);
    const top = Q.y + 0.78; // paving top, a little above the highest ground under the terrace
    // paved disc + kerb ring
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(Q.r - 0.3, Q.r - 0.1, 1.2, 48), stoneMat);
    disc.position.set(cx, top - 0.6, cz);
    disc.receiveShadow = true;
    const kerb = new THREE.Mesh(new THREE.TorusGeometry(Q.r - 0.25, 0.22, 8, 64), stoneDark);
    kerb.rotation.x = Math.PI / 2;
    kerb.position.set(cx, top + 0.02, cz);
    kerb.castShadow = true;
    g.add(disc, kerb);
    // flagstone joints: a few darker slabs on the surface
    const r = rng(77);
    for (let i = 0; i < 14; i++) {
      const a = r() * 6.283;
      const d = Math.sqrt(r()) * (Q.r - 1);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.9 + r() * 0.9, 0.05, 0.7 + r() * 0.7), r() < 0.5 ? stoneDark : stoneMat);
      slab.position.set(cx + Math.cos(a) * d, top + 0.02, cz + Math.sin(a) * d);
      slab.rotation.y = r() * 3;
      slab.receiveShadow = true;
      g.add(slab);
    }
    // everybody looks toward the pool / fall
    const dir = new THREE.Vector2(plx - cx, plz - cz).normalize();
    const faceYaw = Math.atan2(dir.x, dir.y); // yaw that turns +Z toward the pool
    const perp = new THREE.Vector2(dir.y, -dir.x);
    const bench = () => {
      const b = new THREE.Group();
      const add = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat);
        m.position.set(x, y, z);
        m.rotation.x = rx;
        m.castShadow = m.receiveShadow = true;
        b.add(m);
      };
      for (let i = 0; i < 3; i++) add(2.0, 0.07, 0.15, 0, 0.47, -0.2 + i * 0.17); // seat slats
      for (let i = 0; i < 3; i++) add(2.0, 0.12, 0.05, 0, 0.72 + i * 0.16, -0.36 - i * 0.03, -0.18); // back slats
      for (const sx of [-0.85, 0.85]) {
        add(0.08, 0.47, 0.5, sx, 0.235, 0); // legs
        add(0.07, 0.62, 0.07, sx, 0.78, -0.37, -0.18); // back posts
        add(0.07, 0.07, 0.5, sx, 0.62, -0.1); // arm rests
      }
      return b;
    };
    const place = (obj: THREE.Object3D, along: number, back: number, rotY = faceYaw) => {
      obj.position.set(cx + perp.x * along - dir.x * back, top, cz + perp.y * along - dir.y * back);
      obj.rotation.y = rotY;
      g.add(obj);
    };
    // three benches in an arc behind the pool-facing edge
    place(bench(), 0, 2.6);
    place(bench(), -3.3, 1.5, faceYaw + 0.42);
    place(bench(), 3.3, 1.5, faceYaw - 0.42);
    // log stools and a flat boulder table in front
    const log = (along: number, fwd: number, h: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, h, 14), woodMat);
      m.position.set(cx + perp.x * along + dir.x * fwd, top + h / 2, cz + perp.y * along + dir.y * fwd);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    };
    log(-1.1, 1.3, 0.42);
    log(1.2, 1.5, 0.42);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.55, 9), stoneDark);
    table.position.set(cx + dir.x * 0.4, top + 0.27, cz + dir.y * 0.4);
    table.castShadow = table.receiveShadow = true;
    g.add(table);
    return g;
  };
  group.add(buildSeating());

  void smooth;
  return {
    group,
    update(t, viewportH) {
      uTime.value = t;
      const pu = (pool.material as THREE.ShaderMaterial).uniforms;
      pu.time.value = t;
      if (sun.lengthSq() > 0.01) pu.sunDirection.value.copy(sun).normalize();
      for (const s of sprayScales) s.value = viewportH * 0.9;
    },
  };
}
