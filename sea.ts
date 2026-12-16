import * as THREE from 'three';
import { BEACH_KNOTS, BEACH_LOCAL_Z, HALF, SEA_LEVEL, VILLAGE } from './layout';
import { COAST_GLSL, coastUniforms } from './coast';

/** GLSL twin of layout.ts `beachRel`, generated from the same knots so the water depth always matches the real sea floor */
function beachRelGlsl(): string {
  const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
  const k = BEACH_KNOTS;
  let src = `float beachRelG(float s){\n  if (s <= ${f(k[0][0])}) return ${f(k[0][1])};\n`;
  for (let i = 1; i < k.length; i++) {
    src += `  if (s <= ${f(k[i][0])}) return mix(${f(k[i - 1][1])}, ${f(k[i][1])}, (s - ${f(k[i - 1][0])}) / ${f(k[i][0] - k[i - 1][0])});\n`;
  }
  src += `  return ${f(k[k.length - 1][1])};\n}\n`;
  return src;
}

export interface Sea {
  mesh: THREE.Mesh;
  update(t: number): void;
}

/**
 * The open sea on every side of the island: one huge plane (hole where the real terrain lies) with
 * - depth-based colour (sand-tinted turquoise shallows -> deep blue), computed from the analytic beach profile
 * - travelling swell + chop normals, damped in the shallows
 * - lace foam at the water's edge that pulses in and out (swash) plus breaking wave lines rolling toward the beach
 */
export function createSea(): Sea {
  const R = 9000;
  const zS = VILLAGE.oz + BEACH_LOCAL_Z + 96; // inside the beach, below the sand, so the estuary water and the sea overlap cleanly
  const vx0 = VILLAGE.ox - VILLAGE.half,
    vx1 = VILLAGE.ox + VILLAGE.half;
  const shape = new THREE.Shape();
  shape.moveTo(-R, R);
  shape.lineTo(R, R);
  shape.lineTo(R, -(VILLAGE.oz + VILLAGE.half + R));
  shape.lineTo(-R, -(VILLAGE.oz + VILLAGE.half + R));
  shape.closePath();
  // the sea plane only leaves out the real land (mountain region + River Village, one T-shaped hole, y is mirrored by the rotation);
  // the old bare plains around them are open water now
  // inner part of the village only: the winding east / west / north coast of the village is open water for the sea plane
  const ix0 = vx0 + 200,
    ix1 = vx1 - 200,
    zTop = HALF + 200;
  const hole = new THREE.Path();
  hole.moveTo(-HALF, HALF);
  hole.lineTo(HALF, HALF);
  hole.lineTo(HALF, -zTop);
  hole.lineTo(ix1, -zTop);
  hole.lineTo(ix1, -zS);
  hole.lineTo(ix0, -zS);
  hole.lineTo(ix0, -zTop);
  hole.lineTo(-HALF, -zTop);
  hole.closePath();
  shape.holes.push(hole);

  const uniforms = {
    uTime: { value: 0 },
    ...coastUniforms(),
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.11,
    metalness: 0.0,
    transparent: true,
    envMapIntensity: 1.25,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.tCoast = uniforms.tCoast;
    sh.uniforms.uCoastDom = uniforms.uCoastDom;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWP;
uniform float uTime;
${COAST_GLSL}
${beachRelGlsl()}
float sh21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float svn(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(sh21(i), sh21(i+vec2(1.0,0.0)), f.x), mix(sh21(i+vec2(0.0,1.0)), sh21(i+vec2(1.0,1.0)), f.x), f.y);
}
float sfbm(vec2 p){ return svn(p)*0.55 + svn(p*2.03+7.1)*0.3 + svn(p*4.1+13.7)*0.15; }
// slope contribution of one travelling swell
vec2 swell(vec2 wp, vec2 d, float L, float a, float t){
  float k = 6.2831853 / L;
  float ph = dot(d, wp) * k - t * sqrt(9.81 * k) * 0.55;
  return d * (cos(ph) * a * k);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 wp = vWP.xz;
float tt = uTime;
vec4 cst = coastTap(wp);
float sS = cst.r;
// analytic water depth (metres) over the sea floor of the shared beach profile
float dd = max(-beachRelG(sS), 0.0);
// seaward direction -> swells travel toward the beach, bending a little so crests are never perfectly straight
vec2 sg = cst.gb;
vec2 toShore = -sg / max(length(sg), 1e-3);
if (length(sg) < 1e-3) toShore = vec2(0.0, -1.0);
vec2 perp = vec2(-toShore.y, toShore.x);
float shallowDamp = 0.25 + 0.75 * smoothstep(0.0, 3.0, dd);
vec2 grad = vec2(0.0);
grad += swell(wp, normalize(toShore + perp*0.10), 26.0, 0.30, tt);
grad += swell(wp, normalize(toShore - perp*0.22), 13.0, 0.16, tt);
float camDist = length(vWP - cameraPosition);
float detailFade = 1.0 - smoothstep(18.0, 110.0, camDist); // small waves would alias into moire far away
grad += swell(wp, normalize(toShore + perp*0.55), 6.5, 0.07, tt) * (0.25 + 0.75 * detailFade);
grad += swell(wp, normalize(toShore - perp*0.80), 3.1, 0.035, tt) * detailFade;
grad *= shallowDamp;
// wind chop: two scrolling noise layers (finite difference gradient)
{
  vec2 q = wp * 0.55 + vec2(tt * 0.10, tt * 0.06);
  float e = 0.12;
  vec2 g1 = vec2(svn(q + vec2(e,0.0)) - svn(q - vec2(e,0.0)), svn(q + vec2(0.0,e)) - svn(q - vec2(0.0,e))) / (2.0*e);
  vec2 q2 = wp * 1.7 - vec2(tt * 0.16, -tt * 0.09);
  vec2 g2 = vec2(svn(q2 + vec2(e,0.0)) - svn(q2 - vec2(e,0.0)), svn(q2 + vec2(0.0,e)) - svn(q2 - vec2(0.0,e))) / (2.0*e);
  grad += (g1 * 0.05 * (0.12 + 0.88 * detailFade) + g2 * 0.028 * detailFade) * (0.35 + 0.65 * shallowDamp);
}
// colour: sand-tinted turquoise shallows -> deep blue
vec3 cShallow = vec3(0.34, 0.74, 0.66);
vec3 cMid = vec3(0.04, 0.40, 0.55);
vec3 cDeep = vec3(0.012, 0.13, 0.28);
vec3 wc = mix(cShallow, cMid, smoothstep(0.2, 5.0, dd));
wc = mix(wc, cDeep, smoothstep(4.0, 17.0, dd));
wc = mix(wc, vec3(0.66, 0.62, 0.44), (1.0 - smoothstep(0.0, 0.9, dd)) * 0.5);
wc *= 0.92 + 0.16 * sfbm(wp * 0.04 + tt * 0.01);
// swash: the water's edge pulses up and down the sand
float lace = sfbm(wp * 0.9 + vec2(tt * 0.05, -tt * 0.03));
float swashPulse = 0.5 + 0.5 * sin(tt * 0.75 + sS * 0.06 + sfbm(wp * 0.03) * 7.0);
float edge = dd - swashPulse * 0.30;
float edgeFoam = (1.0 - smoothstep(0.0, 0.32, edge)) * smoothstep(0.34, 0.62, lace + 0.15);
float edgeThin = (1.0 - smoothstep(0.0, 0.9, edge)) * smoothstep(0.55, 0.8, lace) * 0.5;
// breaking wave lines rolling in
float ph = sS * 0.034 + tt * 0.15 + sfbm(wp * 0.02) * 1.6;
float band = fract(ph);
float crest = smoothstep(0.0, 0.07, band) * (1.0 - smoothstep(0.07, 0.38, band));
float breakZone = smoothstep(0.15, 0.7, dd) * (1.0 - smoothstep(1.4, 4.0, dd));
float breaker = crest * breakZone * smoothstep(0.38, 0.72, sfbm(wp * 0.33 + vec2(tt * 0.04, 0.0)));
float caps = smoothstep(0.80, 0.93, sfbm(wp * 0.11 + tt * 0.03)) * 0.4 * smoothstep(3.0, 9.0, dd);
float foam = clamp(max(max(edgeFoam, edgeThin), max(breaker, caps)), 0.0, 1.0);
float seaA = mix(0.30, 0.94, smoothstep(0.0, 2.2, dd));
seaA *= smoothstep(0.0, 0.26, edge + 0.04);
vec3 foamC = vec3(0.95, 0.97, 0.98);
diffuseColor = vec4(mix(wc, foamC, foam), max(seaA, foam * smoothstep(0.0, 0.05, dd)));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.9, foam);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 nW = normalize(vec3(-grad.x * (1.0 - 0.7*foam), 1.0, -grad.y * (1.0 - 0.7*foam)));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`
      );
  };
  mat.customProgramCacheKey = () => 'open-sea-v2';

  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, SEA_LEVEL, 0);
  mesh.name = 'Ocean';
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    update(t: number) {
      uniforms.uTime.value = t;
    },
  };
}