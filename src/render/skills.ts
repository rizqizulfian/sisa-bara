// Efek tiga skill Raja Berkuda. Semuanya punya arah: dari penunggang ke lawannya.
// Tiap ledakan berlapis: asap gelap di luar, api merah lalu oranye, inti terang, bara, dan bekas hangus.
import * as THREE from 'three';
import { FLAMES, LAYERS, NOISE, PREMULTIPLIED, createFlame, fireClock } from './fire.ts';
import { clamp01, lerp, smooth, vec } from './hero-math.ts';
import type { Particle } from './particles.ts';
import { joint, add, riderPalette } from './rider-model.ts';
import { createArmy } from './skeletons.ts';
import { FRONT, loft } from './tube.ts';
import { RIDER } from '../sim/tuning.ts';
import type { Bout, Player, Point } from '../sim/types.ts';

const ARC = (RIDER.flame.arc * Math.PI) / 180;
const REACH = RIDER.flame.range;
const SWORDS = 8;

/** Warna yang boleh diganti tanpa ikut mengubah `FLAMES`. */
const dyes = () => ({ smoke: { value: FLAMES[0].smoke.value }, deep: { value: FLAMES[0].deep.value }, bright: { value: FLAMES[0].bright.value }, core: { value: FLAMES[0].core.value } });

const PLACE = 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const flatQuad = (w: number, d: number, z = 0) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0, z);

/** Kipas di lantai: panah yang mengisi selama ancang-ancang, lalu gelombang api, lalu tanah hangus. */
function createFan(owner: number) {
  const uniforms = { ...FLAMES[owner], time: fireClock, charge: { value: 0 }, age: { value: 9 } };
  const mesh = new THREE.Mesh(flatQuad(REACH * 2.4, REACH * 2.4), new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms, vertexShader: PLACE,
    fragmentShader: `varying vec2 vAt; uniform float time; uniform float charge; uniform float age;
      ${NOISE} ${LAYERS}
      void main() {
        float r = length(vAt);
        float a = atan(vAt.x, vAt.y);
        float k = r / ${REACH.toFixed(2)};
        float side = abs(a) / ${(ARC / 2).toFixed(4)};
        float rough = fbm(vAt * 1.7);
        vec4 color = vec4(0.0);
        if (charge > 0.0 && side < 1.0 && k < 1.0 && r > 0.6) {
          // Panah-panah kecil berlari keluar, jadi arah serangannya kebaca sebelum kena.
          float arrow = fract(k * 3.5 + abs(a) * 0.55 - time * 2.2);
          float mark = smoothstep(0.72, 0.9, arrow) * smoothstep(1.0, 0.94, arrow);
          float rim = smoothstep(0.93, 0.99, side) + smoothstep(0.97, 1.0, k);
          float filled = smoothstep(charge + 0.03, charge - 0.05, k);
          float glow = (mark * 0.5 + rim * 0.8 + 0.1) * filled * charge;
          color = vec4(bright * glow * 0.55, glow * 0.25);
        }
        if (age < 4.0) {
          float torn = smoothstep(1.06, 0.8, side + (rough - 0.5) * 0.5) * smoothstep(1.12, 0.85, k + (rough - 0.5) * 0.35) * smoothstep(0.35, 0.9, r);
          float front = age * 4.2;
          float passed = smoothstep(front, front - 0.2, k);
          float fire = fbm(vec2(a * 5.0, r * 2.0 - time * 3.4)) + 0.5 - age * 1.25 - k * 0.1;
          float veins = smoothstep(0.07, 0.0, abs(fbm(vAt * 2.3 + 4.0) - 0.5)) * exp(-age * 1.1);
          // Hangus menutup lantai, retakannya masih membara, apinya di atas.
          float soot = torn * passed * 0.78 * smoothstep(4.0, 2.2, age) * (0.6 + rough * 0.5);
          vec4 ground = vec4(vec3(0.008, 0.007, 0.01) * soot, soot);
          ground.rgb += bright * veins * torn * passed * 0.8;
          vec4 flame = burn(fire * torn * passed) ;
          // Garis depannya ikut robek oleh noise, jadi kebaca sebagai api, bukan kabut putih.
          float crest = smoothstep(0.16, 0.0, abs(k - front + (rough - 0.5) * 0.3)) * torn * step(age, 0.4);
          vec4 edge = burn(crest * (0.35 + rough * 0.9));
          ground = flame + ground * (1.0 - flame.a);
          ground = edge + ground * (1.0 - edge.a);
          color = ground + color * (1.0 - ground.a);
        }
        if (color.a < 0.003 && max(color.r, color.b) < 0.003) discard;
        gl_FragColor = color;
      }`,
  }));
  mesh.position.y = 0.055;
  mesh.renderOrder = 2;
  return { mesh, uniforms };
}

/** Sabit api yang meluncur dari bilah. Tepi depannya inti putih, di belakangnya ekor api dan asap. */
function createCrescent(owner: number, seed: number) {
  const uniforms = { ...FLAMES[owner], time: fireClock, fade: { value: 0 }, seed: { value: seed } };
  const [across, along] = [48, 8];
  const geometry = new THREE.PlaneGeometry(1, 1, across, along);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i) * 2;
    const v = position.getY(i) + 0.5;
    const angle = u * ARC * 0.52;
    const r = lerp(0.45, 1, v) - (1 - v) * 0.12 * u * u;
    // Penampangnya cekung, jadi dari samping pun kelihatan tebal.
    position.setXYZ(i, Math.sin(angle) * r, Math.sin(v * Math.PI) * 0.1 - (1 - v) * 0.06, Math.cos(angle) * r);
  }
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float fade; uniform float seed;
      ${NOISE} ${LAYERS}
      void main() {
        float side = abs(vUv.x * 2.0 - 1.0);
        float trail = 1.0 - vUv.y;
        float lick = fbm(vec2(vUv.x * 11.0 + seed, trail * 2.6 + time * 4.5));
        float taper = 1.0 - side * side * side;
        float heat = (1.12 - trail * (0.95 + lick * 1.1)) * taper + (lick - 0.5) * 0.55 * smoothstep(0.02, 0.25, trail);
        heat -= fade * (0.9 + lick * 0.5) + smoothstep(0.96, 1.0, side);
        heat *= smoothstep(0.0, 0.03, trail);
        gl_FragColor = burn(heat);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  return { mesh, uniforms, age: 9, delay: 0, roll: 0, height: 1, size: 1, from: vec(), facing: 0 };
}

/** Retakan membara yang merambat lurus dari `a` ke `b`. */
function createFissure(owner: number, seed: number) {
  const uniforms = { ...FLAMES[owner], time: fireClock, age: { value: 9 }, span: { value: 1 }, seed: { value: seed } };
  const mesh = new THREE.Mesh(flatQuad(1.5, 1, 0.5), new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms, vertexShader: PLACE,
    fragmentShader: `varying vec2 vAt; uniform float time; uniform float age; uniform float span; uniform float seed;
      ${NOISE} ${LAYERS}
      void main() {
        float z = vAt.y * span;
        float path = (fbm(vec2(z * 1.7, seed * 9.0)) - 0.5) * 0.7 + (noise(vec2(z * 7.0, seed * 5.0)) - 0.5) * 0.14;
        float d = abs(vAt.x - path * smoothstep(0.0, 0.15, vAt.y) * smoothstep(1.0, 0.85, vAt.y));
        float front = age * 3.2;
        float open = smoothstep(front, front - 0.08, vAt.y) * smoothstep(0.0, 0.05, vAt.y) * smoothstep(1.0, 0.94, vAt.y);
        float wide = 0.05 + 0.07 * noise(vec2(z * 3.0, seed));
        float cool = smoothstep(2.6, 0.5, age);
        float soot = smoothstep(wide * 4.5, wide, d + fbm(vAt * vec2(5.0, span * 5.0)) * 0.1) * open * smoothstep(3.2, 1.8, age) * 0.8;
        float heat = (1.15 - d / wide * 0.75) * cool * (0.75 + 0.25 * noise(vec2(z * 4.0 - time * 5.0, seed)));
        vec4 glow = burn(heat * step(d, wide * 1.6)) * open;
        vec4 ground = vec4(vec3(0.008) * soot, soot);
        gl_FragColor = glow + ground * (1.0 - glow.a);
      }`,
  }));
  mesh.position.y = 0.06;
  mesh.renderOrder = 2;
  mesh.visible = false;
  return { mesh, uniforms };
}

/** Gelombang api ultimate: melebar dari kuku kuda, paling tebal ke arah hadap penunggang. */
function createShock(owner: number) {
  const uniforms = { ...FLAMES[owner], time: fireClock, age: { value: 9 } };
  const mesh = new THREE.Mesh(flatQuad(2, 2), new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms, vertexShader: PLACE,
    fragmentShader: `varying vec2 vAt; uniform float time; uniform float age;
      ${NOISE} ${LAYERS}
      void main() {
        float r = length(vAt);
        float ahead = 0.5 + 0.5 * vAt.y / max(r, 0.001);
        float rough = fbm(vAt * 7.0 - vAt / max(r, 0.001) * time * 1.5);
        float k = age / 0.85;
        float front = 0.94 * (1.0 - pow(1.0 - clamp(k, 0.0, 1.0), 2.6));
        float behind = front - r + (rough - 0.5) * 0.16;
        float body = smoothstep(0.0, 0.03, behind) * smoothstep(0.16 + 0.22 * ahead, 0.0, behind);
        float heat = body * (0.55 + rough * 0.9) * (0.6 + 0.55 * ahead) - k * k * 0.9;
        gl_FragColor = burn(heat) * step(r, 1.0);
      }`,
  }));
  mesh.position.y = 0.065;
  mesh.scale.set(7, 1, 7);
  mesh.renderOrder = 2;
  mesh.visible = false;
  return { mesh, uniforms };
}

/** Dinding api arena. `reveal` merambat dua arah dari penantang sampai bertemu di belakang lawan. */
function createWall(taller: number, dim: number) {
  const uniforms = {
    ...dyes(), time: fireClock, power: { value: 0 }, reveal: { value: 0 }, bearing: { value: 0 }, radius: { value: 1 },
    dim: { value: dim }, seed: { value: taller * 7 },
  };
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms,
    vertexShader: `varying float vAngle; varying float vY; varying float vNear; varying vec2 vWay;
      void main() {
        vWay = position.xz; vY = position.y;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 middle = modelMatrix[3].xyz;
        vNear = dot(normalize(world.xz - middle.xz), normalize(cameraPosition.xz - middle.xz));
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `varying float vY; varying float vNear; varying vec2 vWay;
      uniform float time; uniform float power; uniform float reveal; uniform float bearing; uniform float radius; uniform float dim; uniform float seed;
      ${NOISE} ${LAYERS}
      void main() {
        float a = atan(vWay.x, vWay.y);
        float turn = abs(atan(sin(a - bearing), cos(a - bearing))) / 3.14159;
        float lit = smoothstep(reveal, reveal - 0.06, turn);
        // Noise dibaca dari titik di lingkaran, jadi ga ada sambungan.
        vec2 at = vWay * radius;
        float lick = fbm(at * 1.5 + vec2(seed, -time * 0.5)) * 0.55 + fbm(vec2(at.x * 2.6 + at.y * 1.9, vY * 2.6 - time * 2.9) + seed) * 0.6;
        // Sisi dekat kamera dipendekkan supaya petarungnya ga ketutup.
        float near = smoothstep(0.05, 0.6, vNear);
        float tall = mix(1.0, 0.3, near) * (0.55 + 0.45 * power) + smoothstep(0.05, 0.0, abs(turn - reveal)) * 0.5 * step(reveal, 1.0);
        float heat = 1.0 - vY / tall * 1.05 + (lick - 0.55) * 1.35;
        heat = heat * power * lit - dim;
        gl_FragColor = burn(heat) * mix(1.0, 0.7, near);
      }`,
  }));
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return { mesh, uniforms, taller };
}

/** Lambang di lantai arena. Cincin luarnya habis seiring sisa waktu. */
function createSigil() {
  const uniforms = { ...dyes(), time: fireClock, power: { value: 0 }, left: { value: 1 }, reveal: { value: 0 }, bearing: { value: 0 } };
  const mesh = new THREE.Mesh(flatQuad(2.3, 2.3), new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms, vertexShader: PLACE,
    fragmentShader: `varying vec2 vAt; uniform float time; uniform float power; uniform float left; uniform float reveal; uniform float bearing;
      ${NOISE} ${LAYERS}
      float line(float d, float w) { return smoothstep(w, w * 0.3, abs(d)); }
      void main() {
        float r = length(vAt);
        if (r > 1.12) discard;
        float a = atan(vAt.x, vAt.y);
        float way = atan(sin(a - bearing), cos(a - bearing));
        float turn = abs(way) / 3.14159;
        float seen = smoothstep(reveal, reveal - 0.1, turn);
        float spin = a + time * 0.12;
        float rune = step(0.45, noise(vec2(floor(spin * 11.46) * 3.7, floor(r * 42.0)))) * step(0.82, r) * step(r, 0.9) * step(0.16, fract(spin * 11.46));
        float ring = line(r - 0.8, 0.008) + line(r - 0.92, 0.008) + line(r - 0.34, 0.007);
        float teeth = line(r - 0.58 - 0.16 * abs(fract((a - time * 0.08) * 1.9099) * 2.0 - 1.0), 0.011);
        // Garis tantangan: dari penantang lurus ke lawan, di tengahnya mata.
        vec2 p = vec2(vAt.x * cos(bearing) - vAt.y * sin(bearing), vAt.x * sin(bearing) + vAt.y * cos(bearing));
        float eye = line(abs(p.x) - 0.15 * (1.0 - pow(abs(p.y) / 0.3, 2.0)), 0.014) * step(abs(p.y), 0.3) + smoothstep(0.05, 0.03, length(p * vec2(1.6, 0.7)));
        float lane = line(p.x, 0.008) * step(0.34, abs(p.y)) * step(abs(p.y), 0.8);
        float timer = line(r - 0.965, 0.02) * step(turn, left);
        float worn = 0.55 + 0.6 * fbm(vAt * 5.0 + time * 0.15);
        float glow = (ring * 0.7 + rune * 0.5 + teeth * 0.55 + eye + lane * 0.8) * worn * seen + timer * 1.5;
        float shade = smoothstep(1.1, 0.75, r) * 0.42 * seen;
        float soot = smoothstep(0.1, 0.0, abs(r - 1.0)) * 0.7 * fbm(vAt * 9.0) * seen;
        vec3 color = mix(deep, bright, clamp(glow, 0.0, 1.0)) * glow * 0.6;
        gl_FragColor = vec4(color, max(shade, soot)) * power;
      }`,
  }));
  mesh.position.y = 0.05;
  mesh.renderOrder = 1;
  return { mesh, uniforms };
}

/** Pedang raksasa berpanji yang jatuh dari langit ke tepi arena. */
function createStandard(crest: 'sun' | 'moon', i: number) {
  const m = riderPalette(crest);
  const root = new THREE.Group();
  const node = joint(root);
  add(node, loft([[0, -0.35, 0, 0.002, 0.002, 0.002], [0, 0, 0, 0.07, 0.022, 0.022], [0, 0.7, 0, 0.085, 0.024, 0.024], [0, 1.15, 0, 0.07, 0.024, 0.024]], 14, 4, FRONT), m.blade);
  add(node, loft([[-0.27, 1.27, 0, 0.004, 0.004, 0.004], [-0.15, 1.17, 0, 0.03, 0.03, 0.03], [0, 1.17, 0, 0.045, 0.045, 0.045], [0.15, 1.17, 0, 0.03, 0.03, 0.03], [0.27, 1.27, 0, 0.004, 0.004, 0.004]], 15, 8), m.gold);
  add(node, loft([[0, 1.18, 0, 0.025, 0.025, 0.025], [0, 1.5, 0, 0.022, 0.022, 0.022]], 4, 8, FRONT), m.trim);
  add(node, new THREE.OctahedronGeometry(0.055), m.ember, 0, 1.56, 0);
  const flag = new THREE.PlaneGeometry(1, 1, 12, 6);
  const cloth = add(node, flag, m.cape, 0, 1.0, 0.035);
  cloth.frustumCulled = false;
  const rest = Float32Array.from(flag.attributes.position.array);
  root.visible = false;
  function wave() {
    const { position } = flag.attributes;
    for (let k = 0; k < position.count; k++) {
      const u = rest[k * 3] + 0.5;
      const v = rest[k * 3 + 1];
      const t = fireClock.value * 4 + i;
      position.setXYZ(k, u * 0.72, v * (0.42 + u * 0.1) - u * u * 0.14 + Math.sin(t - u * 5) * 0.035 * u, Math.sin(t * 0.9 - u * 6 + v * 3) * 0.09 * u);
    }
    position.needsUpdate = true;
    flag.computeVertexNormals();
  }
  return { root, node, wave };
}

export function createSkills(scene: THREE.Scene, emit: (particle: Particle) => void) {
  // Satu induk: disembunyikan kalau ga ada yang punya skill, termasuk lampunya.
  const stage = new THREE.Group();
  stage.visible = false;
  scene.add(stage);
  const march = createArmy(stage);
  const fans = [0, 1].map(createFan);
  const crescents = [0, 1].map((owner) => [0, 1, 2].map((i) => createCrescent(owner, i * 3.1 + owner)));
  const shocks = [0, 1].map(createShock);
  const fissures = [0, 1].map((owner) => Array.from({ length: RIDER.army.count + 1 }, (_, i) => createFissure(owner, i * 0.77 + 0.3)));
  const tongues = [0, 1].map((owner) => Array.from({ length: 34 }, (_, i) => ({ flame: createFlame(owner, i * 0.618), age: 9, delay: 0, life: 1, width: 0.3, from: vec(), lean: vec() })));
  const walls = [createWall(2.5, 0.16), createWall(1.55, 0)];
  const sigil = createSigil();
  const standards = (['sun', 'moon'] as const).map((crest) => Array.from({ length: SWORDS }, (_, i) => createStandard(crest, i)));
  // Lampunya selalu ada; jumlah lampu yang berubah bikin semua shader dibuat ulang.
  const blaze = new THREE.PointLight(0xffffff, 0, 16, 1.6);
  const hearth = new THREE.PointLight(0xffffff, 0, 18, 1.5);
  stage.add(blaze, hearth, sigil.mesh, ...walls.map(({ mesh }) => mesh), ...fans.map(({ mesh }) => mesh), ...crescents.flat().map(({ mesh }) => mesh),
    ...[...fissures.flat(), ...shocks].map(({ mesh }) => mesh), ...tongues.flat().map(({ flame }) => flame.mesh), ...standards.flat().map(({ root }) => root));

  const LIGHT = [new THREE.Color(0xff7a2a), new THREE.Color(0x3f9bff)];
  const tint = new THREE.Color();
  const at = vec();
  const velocity = vec();
  const spread = (range: number) => (Math.random() - 0.5) * range;
  const nextTongue = [0, 0];
  const ring = { owner: 0, power: 0, age: 9, bearing: 0, x: 0, z: 0, radius: 1, total: 1, landed: 0 };
  let last: Bout | null = null;
  let emberClock = 0;

  const hot = (owner: number, gain: number) => tint.copy(FLAMES[owner].bright.value).lerp(FLAMES[owner].core.value, Math.random() * 0.5).multiplyScalar(gain);
  function ember(owner: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life = 0.8, size = 0.022) {
    emit({ at: at.set(x, y, z), velocity: velocity.set(vx, vy, vz), life: life * (0.7 + Math.random() * 0.6), size, stretch: 0.35, drag: 1.6, gravity: 1.5, sway: 0.16, glow: 1, color: hot(owner, 1.2) });
  }
  function smoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 0.3) {
    emit({ at: at.set(x, y, z), velocity: velocity.set(vx, vy, vz), life: 1.1 + Math.random() * 0.9, size, grow: 2.6, drag: 1.7, alpha: 0.42, color: tint.setRGB(0.018, 0.015, 0.02) });
  }
  function tongue(owner: number, x: number, z: number, lean: Point, height: number, width: number, delay: number, life = 0.5) {
    const item = tongues[owner][nextTongue[owner]++ % tongues[owner].length];
    item.from.set(x, 0, z);
    item.lean.set(lean.x * height * 0.5, height, lean.z * height * 0.5);
    Object.assign(item, { age: 0, delay, life, width });
  }
  function glow(light: THREE.PointLight, owner: number, x: number, y: number, z: number, power: number) {
    light.color.copy(LIGHT[owner]);
    light.position.set(x, y, z);
    light.intensity = Math.max(light.intensity, power);
  }
  function crack(owner: number, slot: number, a: Point, b: Point, delay = 0) {
    const { mesh, uniforms } = fissures[owner][slot];
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    mesh.position.set(a.x, mesh.position.y, a.z);
    mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    mesh.scale.z = long;
    uniforms.span.value = long;
    uniforms.age.value = -delay;
  }

  /** Skill 1: sabit api menyapu ke depan, lidah api meletus beruntun menjauhi penunggang. */
  function flame(p: Player) {
    const owner = p.id;
    fans[owner].uniforms.age.value = 0;
    fans[owner].mesh.position.set(p.x, 0.055, p.z);
    fans[owner].mesh.rotation.y = p.facing;
    crescents[owner].forEach((wave, i) => {
      // Sabit utama, lalu dua susulan yang silang dan lebih redup.
      Object.assign(wave, { age: 0, delay: i * 0.075, roll: [0.34, -0.3, 0.06][i], height: [1.15, 0.95, 0.5][i], size: [1, 0.86, 1.08][i], facing: p.facing });
      wave.from.set(p.x, 0, p.z);
    });
    for (let row = 0; row < 4; row++) {
      const r = 1.5 + row * 0.95;
      const count = 3 + row;
      for (let i = 0; i < count; i++) {
        const a = p.facing + ((i + 0.5) / count - 0.5) * ARC * 0.92 + spread(0.12);
        const out = { x: Math.sin(a), z: Math.cos(a) };
        tongue(owner, p.x + out.x * r, p.z + out.z * r, out, 0.85 + row * 0.28 + Math.random() * 0.4, 0.34 + row * 0.06, 0.02 + row * 0.07, 0.42 + Math.random() * 0.25);
      }
    }
    for (let i = 0; i < 90; i++) {
      const a = p.facing + spread(ARC);
      const [sx, sz] = [Math.sin(a), Math.cos(a)];
      const pace = 5 + Math.random() * 11;
      ember(owner, p.x + sx * 1.1, 0.5 + Math.random() * 1.1, p.z + sz * 1.1, sx * pace, 0.6 + Math.random() * 3.2, sz * pace, 0.8, 0.018 + Math.random() * 0.02);
      if (i % 4 === 0) smoke(p.x + sx * 2, 0.5 + Math.random(), p.z + sz * 2, sx * pace * 0.55, 0.7 + Math.random(), sz * pace * 0.55, 0.26);
    }
    glow(blaze, owner, p.x + Math.sin(p.facing) * 2.2, 1.5, p.z + Math.cos(p.facing) * 2.2, 50);
  }

  /** Skill 2: retakan melesat ke lawan, lalu lingkarannya menutup dari dua sisi dan pedang-pedang jatuh. */
  function enclose({ arena }: Bout, p: Player, foe: Point) {
    if (!arena) return;
    const bearing = Math.atan2(p.x - arena.x, p.z - arena.z);
    Object.assign(ring, { owner: p.id, age: 0, bearing, x: arena.x, z: arena.z, radius: arena.radius, total: arena.left, landed: 0 });
    for (const { uniforms } of [...walls, sigil]) for (const key of ['smoke', 'deep', 'bright', 'core'] as const) uniforms[key].value = FLAMES[p.id][key].value;
    crack(p.id, 0, p, { x: foe.x + (foe.x - p.x) * 0.25, z: foe.z + (foe.z - p.z) * 0.25 });
    const gap = Math.hypot(foe.x - p.x, foe.z - p.z) || 1;
    const way = { x: (foe.x - p.x) / gap, z: (foe.z - p.z) / gap };
    for (let i = 1; i < 7; i++) tongue(p.id, lerp(p.x, foe.x, i / 7), lerp(p.z, foe.z, i / 7), way, 0.5 + i * 0.1, 0.24, i * 0.035, 0.35);
    glow(blaze, p.id, p.x, 2, p.z, 50);
  }

  /** Skill 3: retakan menjalar ke tiap kubur, lalu pilar api membuka jalan buat tengkoraknya. */
  function raise({ army }: Bout, p: Player) {
    const shock = shocks[p.id];
    shock.uniforms.age.value = 0;
    shock.mesh.position.set(p.x, shock.mesh.position.y, p.z);
    shock.mesh.rotation.y = p.facing;
    army.filter(({ owner }) => owner === p.id).forEach((bones, i) => {
      const delay = Math.max(0, -bones.time);
      crack(p.id, i + 1, p, bones, delay * 0.6);
      const gap = Math.hypot(bones.x - p.x, bones.z - p.z) || 1;
      const way = { x: (bones.x - p.x) / gap * 0.35, z: (bones.z - p.z) / gap * 0.35 };
      tongue(p.id, bones.x, bones.z, way, 2.5, 0.55, delay + 0.12, 0.75);
      tongue(p.id, bones.x + 0.2, bones.z - 0.15, way, 1.3, 0.4, delay + 0.2, 0.65);
      for (let k = 0; k < 14; k++) ember(p.id, bones.x, 0.1, bones.z, spread(3), 2 + Math.random() * 5, spread(3), 1.3);
      for (let k = 0; k < 5; k++) smoke(bones.x + spread(0.6), 0.15, bones.z + spread(0.6), spread(1.6), 0.8 + Math.random(), spread(1.6), 0.34);
    });
    // Tiang api di belakang raja.
    const behind = { x: p.x - Math.sin(p.facing) * 0.9, z: p.z - Math.cos(p.facing) * 0.9 };
    tongue(p.id, behind.x, behind.z, { x: 0, z: 0 }, 6, 1.5, 0, 0.9);
    tongue(p.id, behind.x, behind.z, { x: 0, z: 0 }, 4.2, 0.8, 0.06, 0.8);
    glow(blaze, p.id, p.x, 2.5, p.z, 150);
  }

  /** Tengkorak roboh. */
  function shatter(owner: number, x: number, z: number, way: Point) {
    for (let i = 0; i < 16; i++) emit({ at: at.set(x + spread(0.3), 0.5 + Math.random(), z + spread(0.3)), velocity: velocity.set(way.x * 4 + spread(4), 1.5 + Math.random() * 3.5, way.z * 4 + spread(4)), life: 0.9, size: 0.03 + Math.random() * 0.025, gravity: 11, alpha: 0.95, color: tint.set(0xcfc3a0) });
    for (let i = 0; i < 12; i++) ember(1 - owner, x, 1, z, way.x * 2 + spread(3), 1 + Math.random() * 3, way.z * 2 + spread(3));
    for (let i = 0; i < 4; i++) smoke(x, 0.5, z, way.x + spread(1), 0.6, way.z + spread(1), 0.25);
  }

  /** Selama merapal: bara dari segala arah tersedot ke ujung pedang. */
  function gather(p: Player, tip: THREE.Vector3, dt: number) {
    const k = clamp01(p.time / RIDER.skills[p.skill].release);
    emberClock += dt * (40 + 90 * k) * (p.skill === 2 ? 1.6 : 1);
    for (; emberClock >= 1; emberClock--) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.9 + Math.random() * 1.3;
      const life = 0.28 + Math.random() * 0.14;
      const [x, y, z] = [tip.x + Math.sin(a) * r, Math.max(0.1, tip.y + spread(2)), tip.z + Math.cos(a) * r];
      emit({ at: at.set(x, y, z), velocity: velocity.set((tip.x - x) / life, (tip.y - y) / life, (tip.z - z) / life), life, size: 0.02, stretch: 0.22, glow: 1, color: hot(p.id, 1.1) });
    }
    glow(blaze, p.id, tip.x, tip.y, tip.z, 8 + 22 * k);
  }

  function clear() {
    for (const { uniforms } of fans) Object.assign(uniforms.age, { value: 9 });
    for (const { uniforms } of [...fissures.flat(), ...shocks]) uniforms.age.value = 9;
    for (const item of [...crescents.flat(), ...tongues.flat()]) item.age = 99;
    ring.power = 0;
    ring.age = 9;
    blaze.intensity = hearth.intensity = 0;
  }

  function update(bout: Bout | null, fighters: readonly Player[], tips: readonly THREE.Vector3[], dt: number) {
    stage.visible = bout !== null;
    if (bout !== last) clear();
    last = bout;
    fireClock.value += dt;
    if (!bout) return;
    blaze.intensity *= Math.exp(-dt * 6);

    fighters.forEach((p, owner) => {
      const { mesh, uniforms } = fans[owner];
      const aiming = p.state === 'cast' && p.skill !== 1 && !p.hitDone;
      uniforms.age.value += dt;
      if (aiming) {
        uniforms.charge.value = smooth(p.time / RIDER.skills[p.skill].release);
        if (uniforms.age.value > 0.5) {
          mesh.position.set(p.x, 0.055, p.z);
          mesh.rotation.y = p.facing;
        }
      } else uniforms.charge.value = p.state === 'cast' ? 0 : Math.max(0, uniforms.charge.value - dt * 5);
      mesh.visible = uniforms.charge.value > 0.01 || uniforms.age.value < 4;
      if (p.state === 'cast' && !p.hitDone && dt > 0) gather(p, tips[owner], dt);
    });

    for (const wave of crescents.flat()) {
      wave.age += dt;
      const t = (wave.age - wave.delay) / 0.46;
      wave.mesh.visible = t > 0 && t < 1;
      if (!wave.mesh.visible) continue;
      const out = 1 - (1 - t) ** 2.4;
      wave.mesh.position.set(wave.from.x, wave.height * (1 - out * 0.35), wave.from.z);
      wave.mesh.rotation.set(0, wave.facing, wave.roll, 'YXZ');
      wave.mesh.scale.setScalar(lerp(1.3, REACH * 1.08, out) * wave.size);
      wave.uniforms.fade.value = smooth((t - 0.35) / 0.65);
    }
    for (const item of tongues.flat()) {
      item.age += dt;
      const t = (item.age - item.delay) / item.life;
      if (t <= 0 || t >= 1) {
        item.flame.set(0, item.width);
        continue;
      }
      const grown = smooth(t / 0.28);
      item.flame.from.copy(item.from);
      item.flame.to.copy(item.from).addScaledVector(item.lean, 0.25 + 0.75 * grown + t * 0.25);
      item.flame.set(Math.min(1, grown * 1.1) * (1 - smooth((t - 0.45) / 0.55) * 0.95), item.width * (0.6 + 0.5 * grown));
    }
    for (const { mesh, uniforms } of [...fissures.flat(), ...shocks]) {
      uniforms.age.value += dt;
      mesh.visible = uniforms.age.value > 0 && uniforms.age.value < 3.2;
    }

    // --- Arena ---
    const { arena } = bout;
    ring.age += dt;
    ring.power += ((arena ? 1 : 0) - ring.power) * (1 - Math.exp(-dt * (arena ? 12 : 3.5)));
    const shown = ring.power > 0.02;
    const reveal = smooth(ring.age / 0.55) * 1.1;
    for (const { mesh, uniforms, taller } of walls) {
      mesh.visible = shown;
      mesh.position.set(ring.x, 0, ring.z);
      mesh.scale.set(ring.radius * (taller > 2 ? 1.025 : 1), taller, ring.radius * (taller > 2 ? 1.025 : 1));
      uniforms.power.value = ring.power;
      uniforms.reveal.value = reveal;
      uniforms.bearing.value = ring.bearing;
      uniforms.radius.value = ring.radius;
    }
    sigil.mesh.visible = shown;
    sigil.mesh.position.set(ring.x, 0.05, ring.z);
    sigil.mesh.scale.set(ring.radius, 1, ring.radius);
    sigil.uniforms.power.value = ring.power;
    sigil.uniforms.reveal.value = reveal;
    sigil.uniforms.bearing.value = ring.bearing;
    sigil.uniforms.left.value = arena ? arena.left / ring.total : 0;
    hearth.color.copy(LIGHT[ring.owner]);
    hearth.position.set(ring.x, 2.2, ring.z);
    hearth.intensity = ring.power * (16 + Math.sin(fireClock.value * 13) * 1.5 + Math.sin(fireClock.value * 7.3) * 1.5);

    standards.forEach((set, owner) => set.forEach(({ root, node, wave }, i) => {
      // Jatuh berpasangan dari sisi penantang, mengejar api yang sedang menutup.
      const pair = Math.floor(i / 2);
      const way = ring.bearing + (i % 2 ? 1 : -1) * ((pair + 0.5) / (SWORDS / 2)) * Math.PI;
      const fall = clamp01((ring.age - 0.12 - pair * 0.11) / 0.2);
      root.visible = shown && owner === ring.owner && ring.age > 0.12 + pair * 0.11;
      if (!root.visible) return;
      const [x, z] = [ring.x + Math.sin(way) * ring.radius * 1.04, ring.z + Math.cos(way) * ring.radius * 1.04];
      root.position.set(x, (1 - fall * fall) * 7 - (1 - smooth(ring.power * 1.4)) * 2.2, z);
      root.rotation.y = way + 0.5;
      const shiver = Math.exp(-Math.max(0, ring.age - 0.32 - pair * 0.11) * 7);
      node.rotation.set(Math.sin(i * 2.1) * 0.12, 0, Math.cos(i * 1.7) * 0.15 + Math.sin(ring.age * 55) * 0.07 * shiver * fall);
      wave();
      if (fall >= 1 && !(ring.landed & (1 << i))) {
        ring.landed |= 1 << i;
        tongue(owner, x, z, { x: 0, z: 0 }, 1.7, 0.4, 0, 0.45);
        for (let k = 0; k < 9; k++) ember(owner, x, 0.2, z, spread(5), 1.5 + Math.random() * 4, spread(5));
        for (let k = 0; k < 3; k++) smoke(x, 0.2, z, spread(2), 0.5, spread(2), 0.3);
      }
    }));
    if (arena && dt > 0) for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      ember(ring.owner, ring.x + Math.sin(a) * ring.radius, 0.3 + Math.random(), ring.z + Math.cos(a) * ring.radius, spread(0.6), 1 + Math.random() * 1.6, spread(0.6), 1.5, 0.018);
    }
    march(bout.army);
  }

  return { update, flame, enclose, raise, shatter };
}
