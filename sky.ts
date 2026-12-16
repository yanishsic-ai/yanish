import * as THREE from 'three';

export const FOG_COLOR = new THREE.Color(0xaabdb6);
const ZENITH = new THREE.Color(0x6a97c4);

const vert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
}`;

const frag = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunColor;
uniform float uMode; uniform float uTime;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*vn(p); p = p*2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float t = pow(clamp(h, 0.0, 1.0), 0.5);
  vec3 col = mix(uHorizon, uZenith, t);
  float s = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(s, 6.0) * 0.10 + pow(s, 64.0) * 0.25 + pow(s, 1800.0) * 6.0);
  col = mix(col, uHorizon, exp(-max(h,0.0) * 7.0) * 0.55);
  if (h > 0.0) {
    vec2 p = d.xz / (h + 0.28) * 1.7 + vec2(uTime * 0.004, 0.0);
    float c = fbm(p);
    float cov = smoothstep(0.5, 0.8, c) * smoothstep(0.02, 0.3, h);
    vec3 cc = mix(vec3(0.62, 0.66, 0.70), vec3(1.0, 0.99, 0.96), smoothstep(0.45, 0.85, fbm(p*1.7 + 3.0)));
    cc *= 0.85 + 0.3 * pow(s, 3.0);
    col = mix(col, cc, cov * 0.85);
  } else {
    col = mix(uHorizon, uHorizon * 0.55, smoothstep(0.0, -0.4, h));
  }
  if (uMode > 0.5) {
    // distant treeline silhouette + ground bounce, baked only into the reflection environment
    float az = atan(d.z, d.x);
    float th = 0.035 + 0.07 * vn(vec2(az * 9.0, 1.0)) + 0.035 * vn(vec2(az * 33.0, 5.0));
    float m = 1.0 - smoothstep(th - 0.012, th + 0.012, h);
    vec3 tree = vec3(0.016, 0.05, 0.018) + uSunColor * 0.01;
    col = mix(col, tree, m);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkyLighting {
  dome: THREE.Mesh;
  sunDir: THREE.Vector3;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  private uniforms: Record<string, THREE.IUniform>;
  shadowRadius = 85;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, mapSize = 4096) {
    const el = THREE.MathUtils.degToRad(41),
      az = THREE.MathUtils.degToRad(205);
    this.sunDir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    this.uniforms = {
      uSunDir: { value: this.sunDir },
      uHorizon: { value: FOG_COLOR.clone() },
      uZenith: { value: ZENITH.clone() },
      uSunColor: { value: new THREE.Color(1.0, 0.9, 0.72) },
      uMode: { value: 0 },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;
    scene.add(this.dome);

    // Environment map (IBL) from the same sky + treeline
    const envMat = mat.clone();
    envMat.uniforms = THREE.UniformsUtils.clone(this.uniforms);
    envMat.uniforms.uSunDir = { value: this.sunDir };
    envMat.uniforms.uMode.value = 1;
    envMat.depthTest = true;
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), envMat));
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(envScene, 0, 0.1, 500);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.85;
    pm.dispose();
    envMat.dispose();

    scene.fog = new THREE.FogExp2(FOG_COLOR.getHex(), 0.0038);
    (scene.fog as THREE.FogExp2).color.copy(FOG_COLOR);
    scene.background = FOG_COLOR.clone();

    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.1);
    this.sun.castShadow = true;
    const R = this.shadowRadius;
    const sc = this.sun.shadow.camera;
    sc.left = -R;
    sc.right = R;
    sc.top = R;
    sc.bottom = -R;
    sc.near = 1;
    sc.far = 520;
    this.sun.shadow.mapSize.set(mapSize, mapSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.5;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xcfe0ee, 0x4a4a2c, 0.35);
    scene.add(this.hemi);
  }

  private _r = new THREE.Vector3();
  private _u = new THREE.Vector3();
  private _t = new THREE.Vector3();

  update(camPos: THREE.Vector3, focus: THREE.Vector3, time: number) {
    this.dome.position.copy(camPos);
    this.uniforms.uTime.value = time;
    // texel-snapped shadow rig that follows the player
    const dir = this.sunDir;
    this._r.crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    this._u.crossVectors(dir, this._r).normalize();
    const texel = (2 * this.shadowRadius) / this.sun.shadow.mapSize.x;
    let a = focus.dot(this._r),
      b = focus.dot(this._u);
    const c = focus.dot(dir);
    a = Math.round(a / texel) * texel;
    b = Math.round(b / texel) * texel;
    this._t.copy(this._r).multiplyScalar(a).addScaledVector(this._u, b).addScaledVector(dir, c);
    this.sun.target.position.copy(this._t);
    this.sun.position.copy(this._t).addScaledVector(dir, 260);
    this.sun.target.updateMatrixWorld();
  }
}
