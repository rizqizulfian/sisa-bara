// Api berlapis: asap gelap di tepi, merah, oranye, lalu inti yang nyaris putih.
// Warnanya sudah dikali alpha, jadi lapisan gelapnya benar-benar menutupi yang di belakang.
import * as THREE from 'three';

export const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 1.9) * 0.15; }`;

/** `heat`: di bawah 0 kosong, 0 asap, 1 inti paling panas. */
export const LAYERS = `
  uniform vec3 smoke; uniform vec3 deep; uniform vec3 bright; uniform vec3 core;
  vec4 burn(float heat) {
    float haze = smoothstep(0.0, 0.16, heat);
    float flame = smoothstep(0.14, 0.24, heat);
    vec3 color = mix(smoke, deep, flame);
    color = mix(color, bright, smoothstep(0.34, 0.5, heat));
    color = mix(color, core, smoothstep(0.66, 0.88, heat));
    float alpha = haze * mix(0.5, 0.94, flame);
    return vec4(color * alpha, alpha);
  }`;

const rgb = (r: number, g: number, b: number) => ({ value: new THREE.Color().setRGB(r, g, b) });
/** Api Pemain 1 dan Pemain 2. */
export const FLAMES = [
  { smoke: rgb(0.035, 0.008, 0.006), deep: rgb(1.0, 0.09, 0.015), bright: rgb(2.7, 0.72, 0.06), core: rgb(3.6, 2.6, 1.0) },
  { smoke: rgb(0.006, 0.01, 0.04), deep: rgb(0.03, 0.2, 1.1), bright: rgb(0.15, 1.1, 2.9), core: rgb(1.6, 3.0, 3.8) },
];

export const PREMULTIPLIED = {
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

const quad = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
/** Semua lidah api memakai jam yang sama. */
export const fireClock = { value: 0 };

/** Lidah api yang selalu menghadap kamera, memanjang dari `from` ke `to` (titik dunia). */
export function createFlame(owner: number, seed: number) {
  const uniforms = {
    ...FLAMES[owner], time: fireClock, from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() },
    width: { value: 0.2 }, power: { value: 0 }, seed: { value: seed },
  };
  const mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms,
    vertexShader: `uniform vec3 from; uniform vec3 to; uniform float width; varying vec2 vUv;
      void main() {
        vUv = vec2(position.x, position.y);
        vec3 a = (viewMatrix * vec4(from, 1.0)).xyz;
        vec3 b = (viewMatrix * vec4(to, 1.0)).xyz;
        vec2 along = b.xy - a.xy;
        along = length(along) > 0.001 ? normalize(along) : vec2(0.0, 1.0);
        vec3 at = mix(a, b, position.y);
        at.xy += vec2(along.y, -along.x) * position.x * width + along * (position.y - 0.5) * width * 0.4;
        gl_Position = projectionMatrix * vec4(at, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float power; uniform float seed;
      ${NOISE} ${LAYERS}
      void main() {
        float y = vUv.y;
        float lick = fbm(vec2(vUv.x * 1.6 + seed * 9.0, y * 2.4 - time * 2.7 + seed * 3.0));
        float x = vUv.x + (lick - 0.5) * 1.3 * y;
        float wide = smoothstep(0.0, 0.16, y) * pow(1.0 - y, 0.65) * 0.9 + 0.001;
        float heat = (1.0 - abs(x) / wide) * 0.95 + (lick - 0.5) * 0.9 - y * 0.25;
        heat = heat * step(abs(vUv.x), 0.99) - (1.0 - power) * 0.9;
        gl_FragColor = burn(heat) * smoothstep(0.0, 0.25, power);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;
  mesh.userData.effect = true;
  function set(power: number, width: number) {
    uniforms.power.value = power;
    uniforms.width.value = width;
    mesh.visible = power > 0.01;
  }
  return { mesh, from: uniforms.from.value, to: uniforms.to.value, set };
}
