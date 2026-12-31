// Semua butiran (percikan, debu, tetes air, bara) dalam satu draw call. CPU cuma
// menulis sekali saat butir lahir, lintasannya dihitung GPU.
import * as THREE from 'three';

export interface Particle {
  at: THREE.Vector3Like;
  velocity: THREE.Vector3Like;
  life: number;
  size: number;
  color: THREE.Color;
  alpha?: number;
  /** Memanjang searah gerak; 0 = bulat. */
  stretch?: number;
  gravity?: number;
  drag?: number;
  /** 1 = cahaya, 0 = debu yang menutupi. */
  glow?: number;
  grow?: number;
  sway?: number;
}

const vertexShader = `
  uniform float time;
  attribute vec4 birth;
  attribute vec4 launch;
  attribute vec4 look;
  attribute vec4 tint;
  attribute vec4 more;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vGlow;
  varying float vSeed;
  void main() {
    float age = time - birth.w;
    float k = age / launch.w;
    vUv = position.xy;
    vGlow = more.x;
    vSeed = fract(birth.w * 7.31 + birth.x);
    if (age < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vColor = vec4(0.0); return; }
    float drag = max(look.w, 0.001);
    vec3 at = birth.xyz + launch.xyz * (1.0 - exp(-drag * age)) / drag;
    at.y = max(0.04, at.y - 0.5 * look.z * age * age);
    float phase = vSeed * 40.0;
    at.xz += more.z * vec2(sin(age * 2.6 + phase) - sin(phase), cos(age * 2.1 + phase) - cos(phase));
    vec3 speed = launch.xyz * exp(-drag * age) - vec3(0.0, look.z * age, 0.0);
    vec4 view = viewMatrix * vec4(at, 1.0);
    vec2 heading = (viewMatrix * vec4(speed, 0.0)).xy;
    float pace = length(heading);
    vec2 along = pace > 0.01 ? heading / pace : vec2(0.0, 1.0);
    float size = look.x * (1.0 + more.y * k);
    float reach = size * (1.0 + look.y * pace);
    view.xy += along * position.y * reach + vec2(along.y, -along.x) * position.x * size;
    gl_Position = projectionMatrix * view;
    vColor = vec4(tint.rgb, tint.a * (1.0 - k * k));
  }`;

const fragmentShader = `
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vGlow;
  varying float vSeed;
  void main() {
    float edge = max(0.0, 1.0 - length(vUv));
    // Debu dibuat bergumpal supaya tidak jadi bola mulus.
    float clump = 0.75 + 0.25 * sin(vUv.x * 5.0 + vSeed * 30.0) * sin(vUv.y * 6.0 + vSeed * 17.0);
    float alpha = vColor.a * mix(edge * edge * (3.0 - 2.0 * edge) * clump, edge * edge * 1.6, vGlow);
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(vColor.rgb * alpha, alpha * (1.0 - vGlow));
  }`;

export function createParticles(scene: THREE.Scene, capacity = 1200) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const slot = (name: string) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const [birth, launch, look, tint, more] = ['birth', 'launch', 'look', 'tint', 'more'].map(slot);
  for (let i = 0; i < capacity; i++) birth.setW(i, -1e3);
  const uniforms = { time: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    // Warna sudah dikali alpha, jadi debu dan cahaya bisa sekali gambar.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  let next = 0;

  function emit({ at, velocity, life, size, color, alpha = 1, stretch = 0, gravity = 0, drag = 0, glow = 0, grow = 0, sway = 0 }: Particle) {
    birth.setXYZW(next, at.x, at.y, at.z, uniforms.time.value);
    launch.setXYZW(next, velocity.x, velocity.y, velocity.z, life);
    look.setXYZW(next, size, stretch, gravity, drag);
    tint.setXYZW(next, color.r, color.g, color.b, alpha);
    more.setXYZW(next, glow, grow, sway, 0);
    for (const attribute of [birth, launch, look, tint, more]) attribute.needsUpdate = true;
    next = (next + 1) % capacity;
  }

  return { emit, update: (dt: number) => void (uniforms.time.value += dt) };
}
