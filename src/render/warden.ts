// Penjaga Abu: rig dan animasinya. Semua gerak diturunkan dari state di sim,
// jadi aba-aba dan lintasan senjata selalu seirama dengan area kenanya.
import { batchJoints, withoutShadow } from './batch.ts';
import * as THREE from 'three';
import { BOSS_ATTACKS } from '../sim/tuning.ts';
import type { AttackName, Boss, Point } from '../sim/types.ts';
import {
  createPalette, group, buildHead, buildTorso, buildShoulders, buildHips, buildArm, buildLeg, buildWeapon,
} from './warden-model.ts';
import { createGlowFactory, createCape, createChain, createMotes, createTrail } from './warden-fx.ts';

const { lerp, clamp } = THREE.MathUtils;
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const outQuad = (v: number) => 1 - (1 - clamp01(v)) ** 2;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const HIP = 1.22;
const UPPER = 0.68;
const FORE = 0.7;
const THIGH = 0.62;
const ANKLE = 0.16;
const DOWN = vec(0, -1, 0);

// Senjata: yaw/pitch (pitch positif = menunduk), posisi genggaman berupa
// jari-jari/tinggi/geser, dan `roll` arah mata (0 = membacok ke bawah).
const REST = {
  yaw: -0.3, pitch: 0.6, reach: 0.65, height: 1.45, side: -0.66, roll: -1.57, two: 0,
  twist: -0.05, lean: 0.14, drop: 0.08, lift: 0, bow: 0, jaw: 0.05, open: 0.75, anger: 0.4, kneel: 0,
  footRx: -0.46, footRy: ANKLE, footRz: -0.18, footLx: 0.48, footLy: ANKLE, footLz: 0.24,
  offx: 1.05, offy: 1.12, offz: 0.3,
};
type Pose = typeof REST;
const pose0 = (changes: Partial<Pose>): Pose => ({ ...REST, roll: 0, two: 1, open: 1, anger: 1, ...changes });

const WOUND: Record<AttackName, Pose> = {
  sweep: pose0({ yaw: 2.3, pitch: 0.05, reach: 0.75, height: 1.7, side: -0.1, roll: -1.57, twist: 0.7, lean: 0.12, drop: 0.22, jaw: 0.4, footRz: -0.5, footLz: 0.4, footLx: 0.55 }),
  combo1: pose0({ yaw: 1.8, pitch: -0.3, reach: 0.75, height: 1.9, side: -0.1, roll: -1.57, twist: 0.55, lean: 0.05, drop: 0.16, jaw: 0.3, footRz: -0.45, footLz: 0.35 }),
  combo2: pose0({ yaw: -1.8, pitch: -0.1, reach: 0.8, height: 1.75, side: -0.15, roll: 1.57, twist: -0.6, lean: 0.16, drop: 0.22, jaw: 0.3, footRz: 0.3, footLz: -0.3 }),
  slam: pose0({ yaw: 0.05, pitch: -2.25, reach: 0.25, height: 2.85, side: -0.22, twist: 0.1, lean: -0.3, drop: 0, bow: -0.15, jaw: 0.75, footRz: -0.4, footLz: 0.3 }),
  leap: pose0({ yaw: 0.1, pitch: -2.1, reach: 0.3, height: 2.1, side: -0.3, lean: 0.42, drop: 0.55, jaw: 0.3, footRx: -0.55, footLx: 0.58 }),
  nova: pose0({ yaw: -0.12, pitch: -1.55, reach: 0.82, height: 2.5, side: -0.42, twist: 0, lean: -0.24, drop: 0.14, bow: -0.22, two: 0, offx: 1.6, offy: 2.15, offz: 0.45, jaw: 1, footRx: -0.64, footLx: 0.66 }),
};
const AIR = pose0({ yaw: 0.05, pitch: -2.25, reach: 0.25, height: 2.85, side: -0.22, lean: -0.12, drop: 0.2, jaw: 0.9, footRy: 0.75, footRz: -0.35, footLy: 0.6, footLz: 0.35 });
const STRUCK: Record<AttackName, Pose> = {
  sweep: pose0({ yaw: -2.0, pitch: 0.12, reach: 0.9, height: 1.5, side: -0.2, roll: -1.57, twist: -0.65, lean: 0.36, drop: 0.3, jaw: 0.9, footRz: -0.3, footLz: 0.75 }),
  combo1: pose0({ yaw: -1.5, pitch: 0.2, reach: 0.9, height: 1.55, side: -0.2, roll: -1.57, twist: -0.5, lean: 0.3, drop: 0.24, jaw: 0.6, footLz: 0.65 }),
  combo2: pose0({ yaw: 1.7, pitch: 0.15, reach: 0.85, height: 1.55, side: -0.15, roll: 1.57, twist: 0.55, lean: 0.3, drop: 0.26, jaw: 0.8, footRz: 0.5 }),
  slam: pose0({ yaw: 0, pitch: 0.55, reach: 0.5, height: 1.28, side: -0.16, lean: 0.55, drop: 0.45, jaw: 0.9, footRz: -0.45, footLz: 0.8 }),
  leap: pose0({ yaw: 0, pitch: 0.6, reach: 0.5, height: 1.15, side: -0.16, lean: 0.58, drop: 0.62, jaw: 0.9, footRx: -0.6, footRz: -0.35, footLx: 0.6, footLz: 0.6 }),
  nova: pose0({ yaw: 0, pitch: 1.25, reach: 1.05, height: 1.85, side: -0.22, lean: 0.45, drop: 0.45, bow: 0.15, jaw: 1, footRx: -0.66, footLx: 0.68 }),
};
const STAGGER = {
  ...REST, roll: -0.9, yaw: -0.5, pitch: 0.66, reach: 0.75, height: 1.3, side: -0.55, twist: -0.1, lean: 0.55, drop: 0.55, bow: 0.45,
  jaw: 0.6, open: 0.3, anger: -0.5, kneel: 1, footRx: -0.45, footRz: -0.75, footLx: 0.52, footLz: 0.55, offx: 0.75, offy: 0.55, offz: 0.75,
};
const DEAD = {
  ...STAGGER, yaw: -0.35, pitch: 0.03, reach: 0.5, height: 0.14, side: -1.25, roll: 1.5, lean: 0.62, drop: 0.78, bow: 0.8,
  jaw: 0.8, open: 1, anger: -0.8, offx: 0.7, offy: 0.14, offz: 0.85,
};
const KEYS = Object.keys(REST) as (keyof Pose)[];

/** Arah gagang dan titik genggaman dari sebuah pose. */
function shaft(s: Pose, grip: THREE.Vector3, dir: THREE.Vector3) {
  const around = s.yaw * 0.8;
  grip.set(s.side + Math.sin(around) * s.reach, s.height, Math.cos(around) * s.reach);
  dir.set(Math.sin(s.yaw) * Math.cos(s.pitch), -Math.sin(s.pitch), Math.cos(s.yaw) * Math.cos(s.pitch));
}

// IK dua ruas: cari siku/lutut dari posisi pangkal dan target ujung.
const ik = { dir: vec(), bend: vec(), joint: vec(), end: vec() };
function solve(
  upper: THREE.Object3D, lower: THREE.Object3D,
  origin: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, a: number, b: number,
) {
  const { dir, bend, joint, end } = ik;
  dir.subVectors(target, origin);
  const d = clamp(dir.length(), Math.abs(a - b) + 0.01, a + b - 0.001);
  dir.normalize();
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  joint.copy(origin).addScaledVector(dir, a * cos).addScaledVector(bend, a * Math.sqrt(1 - cos * cos));
  end.copy(origin).addScaledVector(dir, d);
  upper.position.copy(origin);
  upper.quaternion.setFromUnitVectors(DOWN, bend.subVectors(joint, origin).normalize());
  lower.position.copy(joint);
  lower.quaternion.setFromUnitVectors(DOWN, bend.subVectors(end, joint).normalize());
  return end;
}

const basis = { x: vec(), y: vec(), z: vec(), m: new THREE.Matrix4() };
/** Arahkan +z lokal ke `forward`, dengan +y sedekat mungkin ke `up`. */
function orient(node: THREE.Object3D, forward: THREE.Vector3, up: THREE.Vector3) {
  const { x, y, z, m } = basis;
  z.copy(forward).normalize();
  x.crossVectors(up, z).normalize();
  y.crossVectors(z, x);
  node.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
}

export function createWarden() {
  const m = createPalette();
  const glowSprite = createGlowFactory();
  const root = new THREE.Group();
  const body = group(root);
  const chest = group(body, 0, HIP, 0);

  const heart = buildTorso(chest, m, glowSprite);
  const face = buildHead(chest, m, glowSprite);
  const shoulders = buildShoulders(chest, m, glowSprite);
  const hips = group(body, 0, HIP, 0);
  const flaps = buildHips(hips, m);
  const arms = [-1, 1].map((side) => ({ side, ...buildArm(body, m, side) }));
  const legs = [-1, 1].map((side) => ({ side, ...buildLeg(body, m) }));
  const weapon = buildWeapon(body, m);

  const glint = glowSprite(0xffc27a, 1);
  glint.position.set(0, 0.45, 2.3);
  glint.material.depthTest = false;
  weapon.add(glint);
  const bladeLight = new THREE.PointLight(0xff6a22, 0, 7, 2);
  bladeLight.position.set(0, 0.4, 2.2);
  weapon.add(bladeLight);
  const heartLight = new THREE.PointLight(0xff6a1c, 1, 4, 2);
  heartLight.position.set(0, 0.5, 1);
  chest.add(heartLight);

  withoutShadow(root, [m.bronze, m.ember, m.edge, m.hollow, m.leather]);
  batchJoints(root, [face.inside, heart.core]);
  const cape = createCape(root, chest, m.cape);
  const chains = [
    createChain(root, weapon, vec(0, -0.16, -0.86), 6, m.iron, new THREE.OctahedronGeometry(0.11)),
    createChain(root, shoulders.left, vec(0.34, -0.05, 0.14), 7, m.bronze, new THREE.IcosahedronGeometry(0.085, 0)),
    createChain(root, hips, vec(-0.36, 0.04, 0.2), 6, m.iron, new THREE.BoxGeometry(0.11, 0.15, 0.05)),
  ];
  const motes = createMotes(root, glowSprite.map);
  const trail = createTrail(body);

  const now = { ...REST };
  let from = { ...REST };
  let key = '';
  let lastTime = 0;
  let lastHp: number | null = null;
  let enraged = false;
  let clock = 0;
  let stride = 0;
  let pending = 0;
  let flinch = 0;
  const shove = vec();
  let roar = 0;
  let blinkIn = 3;
  let smoke = 0;
  let look = 0;
  let started = false;
  const last = vec();

  const tmp = {
    grip: vec(), dir: vec(), edge: vec(), shoulder: vec(), target: vec(), pole: vec(),
    hip: vec(), at: vec(), velocity: vec(), sample: { ...REST }, sampleGrip: vec(), sampleDir: vec(),
  };

  const mix = (out: Pose, a: Pose, b: Pose, k: number) => {
    for (const name of KEYS) out[name] = lerp(a[name], b[name], k);
  };
  const chase = (want: Pose, dt: number, rate: number) => mix(now, now, want, 1 - Math.exp(-dt * rate));

  function walk(want: Pose, moved: number) {
    stride += moved * 2.3;
    for (const [foot, phase] of [['R', 0], ['L', Math.PI]] as const) {
      const a = stride + phase;
      want[`foot${foot}z` as const] = Math.sin(a) * 0.5;
      want[`foot${foot}y` as const] = ANKLE + Math.max(0, Math.cos(a)) * 0.28;
    }
    want.drop = 0.16 - Math.abs(Math.cos(stride)) * 0.12;
    want.twist = Math.sin(stride) * 0.12;
    want.lean = 0.26;
    want.offz = 0.3 + Math.sin(stride) * 0.35;
    want.anger = 0.8;
    want.open = 0.95;
  }

  /** Isi `now` sesuai state boss. `b.attack` selalu terisi selama serangan berjalan. */
  function animate(b: Boss, dt: number, moved: number) {
    const attack = BOSS_ATTACKS[b.attack!];
    if (b.state === 'windup') {
      mix(now, from, WOUND[b.attack!], smooth(b.time / Math.min(b.windup, 0.55)));
      // Ditahan sambil gemetar: tenaganya kelihatan sedang ditimbun.
      const held = smooth((b.time - 0.55) / 0.3);
      now.yaw += Math.sin(b.time * 41) * 0.014 * held;
      now.pitch -= (0.08 + Math.sin(b.time * 33) * 0.012) * held;
    } else if (b.state === 'air') {
      mix(now, from, AIR, smooth(b.time / (attack.air! * 0.5)));
      now.lift = Math.sin(Math.PI * clamp01(b.time / attack.air!)) * 3.4;
    } else if (b.state === 'active') {
      const start = b.attack === 'leap' ? AIR : WOUND[b.attack!];
      mix(now, start, STRUCK[b.attack!], outQuad(b.time / (attack.active * 0.75)));
    } else if (b.state === 'recovery') {
      // Serangan berantai berhenti di ujung ayunan, langsung disambung.
      const k = attack.next ? 0 : smooth((b.time - attack.recovery * 0.45) / (attack.recovery * 0.55));
      mix(now, STRUCK[b.attack!], REST, k);
      now.drop += Math.sin(Math.PI * clamp01(b.time / 0.3)) * 0.07;
    } else if (b.state === 'stagger') {
      chase(STAGGER, dt, 9);
    } else if (b.state === 'dead') {
      const sag = smooth((b.time - 0.8) / 1.4);
      chase({ ...DEAD, lean: DEAD.lean + sag * 0.35, bow: DEAD.bow + sag * 0.25, twist: DEAD.twist + sag * 0.35 }, dt, 4.5);
    } else {
      const want = { ...REST };
      if (b.state === 'approach') walk(want, moved);
      chase(want, dt, 8);
    }
  }

  function updateFace(b: Boss, dt: number, player: Point | undefined, calm: boolean) {
    let bearing = 0;
    let distance = 6;
    if (player) {
      bearing = wrap(Math.atan2(player.x - b.x, player.z - b.z) - b.facing);
      distance = Math.hypot(player.x - b.x, player.z - b.z);
    }
    const watching = b.state !== 'dead' && b.state !== 'stagger';
    const wantLook = watching ? clamp(bearing - now.twist, -0.95, 0.95) : 0;
    look = lerp(look, wantLook, 1 - Math.exp(-dt * 7));

    const roarK = roar > 0 ? Math.sin(Math.PI * clamp01(1 - roar / 1.3)) ** 0.5 : 0;
    const stoop = watching ? clamp(Math.atan2(1.6, distance), 0.1, 0.5) : 0;
    const scan = calm ? Math.sin(clock * 0.6) * 0.07 : 0;
    face.head.rotation.set(
      stoop + now.bow - now.lean * 0.75 - flinch * 0.22 - roarK * 0.45,
      look + (b.state === 'stagger' ? Math.sin(b.time * 2.4) * 0.18 : 0),
      -look * 0.18 + scan + (b.state === 'dead' ? 0.25 : 0),
    );
    face.jaw.rotation.x = Math.max(now.jaw, roarK) * 0.55 + (calm ? Math.max(0, Math.sin(clock * 1.9)) * 0.05 : 0);
    face.inside.scale.y = 0.2 + face.jaw.rotation.x * 1.4;

    blinkIn -= dt;
    if (blinkIn < -0.16) blinkIn = 2.5 + Math.random() * 3;
    let open = now.open * (calm && blinkIn < 0 ? 0.15 : 1);
    let burn = 1;
    if (b.state === 'stagger') burn = Math.sin(b.time * 23) + Math.sin(b.time * 7) > -0.4 ? 0.6 : 0.1;
    if (b.state === 'dead') burn = 1 - smooth((b.time - 0.6) / 1.2);
    open *= b.state === 'dead' ? Math.max(0.12, burn) : 1;
    const flare = Math.max(flinch, roarK);
    for (const [i, { eye, halo }] of face.eyes.entries()) {
      eye.scale.set(1 + flare * 0.15, open + flare * 0.3, 1);
      halo.scale.setScalar(0.26 + flare * 0.3 + (b.enraged ? 0.08 : 0));
      halo.material.opacity = burn * 0.8;
      const s = i ? 1 : -1;
      face.brows[i].rotation.z = s * now.anger * 0.3;
      face.brows[i].position.y = 0.112 - now.anger * 0.022;
    }
  }

  function updateGlow(b: Boss, dt: number) {
    // Jadwal nyala senjata: ini aba-aba buat roll, jangan diubah sembarangan.
    let glow = b.enraged && b.state !== 'dead' ? 0.18 : 0;
    let tell = 0;
    let charge = 0;
    if (b.state === 'windup') {
      charge = clamp01(b.time / b.windup);
      const left = b.windup - b.time;
      if (left < 0.24) {
        glow = 2.6;
        tell = 0.35 + 0.65 * clamp01(left / 0.24);
      }
    } else if (b.state === 'air' || b.state === 'active') glow = 1.4;

    const hue = b.enraged ? 0xff2a1c : 0xff8a0c;
    m.eye.color.setHex(hue);
    for (const { eye, halo } of face.eyes) {
      halo.material.color.setHex(b.enraged ? 0xff2a18 : 0xff9a30);
      eye.visible = b.state !== 'dead' || b.time < 1.8;
    }
    m.steel.emissiveIntensity = glow;
    m.edge.emissiveIntensity = 0.05 + glow * 1.3;
    bladeLight.intensity = glow * 7;
    glint.visible = tell > 0;
    glint.scale.set(2.4 * tell, 1.1 * tell, 1);

    const life = b.state === 'dead' ? 1 - smooth(b.time / 1.6) : 1;
    const nova = b.attack === 'nova' && (b.state === 'windup' || b.state === 'active') ? Math.max(charge, b.state === 'active' ? 1 : 0) : 0;
    const beat = Math.max(0, Math.sin(clock * (b.enraged ? 6.5 : 2.6))) ** 4;
    const power = (0.55 + beat * 0.35 + charge * 0.4 + nova * 1.1 + flinch * 0.6 + (b.enraged ? 0.35 : 0)) * life;
    m.core.color.setHex(b.enraged ? 0xff4a1c : 0xff8a2a).multiplyScalar(0.25 + power);
    heart.core.scale.set(1 + beat * 0.14 + nova * 0.5, 1 + beat * 0.14 + nova * 0.5, 0.45);
    heart.halo.scale.setScalar(0.5 + power * 0.5 + nova * 1.2);
    heart.halo.material.opacity = Math.min(1, power * 0.7);
    heartLight.intensity = power * 1.4 + nova * 3.5;
    shoulders.halo.material.opacity = (0.55 + Math.sin(clock * 9) * 0.12) * life;
    m.ember.emissiveIntensity = ((b.enraged ? 2.1 : 0.8) + charge * 0.5 + flinch) * life;
  }

  function updateMotes(b: Boss, dt: number) {
    const { at, velocity } = tmp;
    const scatter = (n: number) => (Math.random() - 0.5) * n;
    smoke -= dt;
    if (smoke <= 0 && b.state !== 'dead') {
      smoke = b.enraged ? 0.03 : 0.09;
      shoulders.brazier.getWorldPosition(at);
      root.worldToLocal(at);
      at.x += scatter(0.25);
      at.y += 0.08;
      at.z += scatter(0.25);
      motes.spawn(at, velocity.set(scatter(0.3), 0.6 + Math.random() * 0.5, scatter(0.3)), 0.8 + Math.random() * 0.6);
      if (b.enraged) {
        at.set(scatter(1.1), 0.5 + Math.random() * 2, scatter(0.8));
        motes.spawn(at, velocity.set(scatter(0.5), 0.8, scatter(0.5)), 0.7);
      }
    }
    // Sebelum nova, bara dari seluruh radiusnya tersedot ke jantung.
    if (b.state === 'windup' && b.attack === 'nova' && b.time < b.windup - 0.3) {
      const radius = BOSS_ATTACKS.nova.range;
      for (let i = 0; i < Math.round(dt * 90); i++) {
        const a = Math.random() * Math.PI * 2;
        at.set(Math.sin(a) * radius, 0.15, Math.cos(a) * radius);
        motes.spawn(at, velocity.set(Math.cos(a) * 1.4, 0.3, -Math.sin(a) * 1.4), 0.95, 2.6);
      }
    }
  }

  function burst(amount: number, speed: number) {
    const { at, velocity } = tmp;
    for (let i = 0; i < amount; i++) {
      at.set((Math.random() - 0.5) * 0.5, HIP + 0.7 - now.drop, 0.55);
      velocity.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.2).multiplyScalar(speed);
      motes.spawn(at, velocity, 0.5 + Math.random() * 0.9);
    }
  }

  function apply(dt: number) {
    const calm = key.startsWith('idle') || key.startsWith('approach');
    const breath = Math.sin(clock * 1.9) * (calm ? 1 : 0.25);
    body.position.y = now.lift;
    const sink = HIP - now.drop;
    hips.position.y = sink;
    hips.rotation.y = now.twist * 0.35;
    chest.position.set(0, sink + 0.02 + breath * 0.018, now.lean * 0.12);
    chest.rotation.set(now.lean - flinch * 0.1 + breath * 0.02, now.twist, calm ? Math.sin(clock * 0.95) * 0.025 : 0);
    chest.position.x += shove.x * 0.16;
    chest.position.z += shove.z * 0.16;
    chest.rotation.x += shove.z * 0.17 - shove.y * 0.2;
    chest.rotation.z -= shove.x * 0.2;
    chest.rotation.y += shove.x * 0.12;
    chest.scale.set(1 + breath * 0.012, 1, 1 + breath * 0.03);
    chest.updateMatrix();

    const { grip, dir, edge, shoulder, target, pole, hip } = tmp;
    shaft(now, grip, dir);
    if (calm) grip.y += breath * 0.015;
    // Mata kapak: ke arah ayunan turun, diputar `roll` buat tebasan menyamping.
    const sp = Math.sin(now.pitch);
    edge.set(-Math.sin(now.yaw) * sp, -Math.cos(now.pitch), -Math.cos(now.yaw) * sp).multiplyScalar(Math.cos(now.roll));
    edge.x += Math.cos(now.yaw) * Math.sin(now.roll);
    edge.z -= Math.sin(now.yaw) * Math.sin(now.roll);
    orient(weapon, dir, edge);
    weapon.position.copy(grip);

    const dead = key.startsWith('dead');
    for (const arm of arms) {
      const { side } = arm;
      shoulder.set(side * 0.7, 0.98, 0.02).applyMatrix4(chest.matrix);
      pole.set(side, -0.35, -0.55);
      if (side < 0) {
        // Tangan senjata; saat mati dia lepas dan menggantung.
        if (dead) target.set(-0.85, 0.35, 0.4);
        else target.copy(grip);
        const end = solve(arm.upper, arm.lower, shoulder, target, pole, UPPER, FORE);
        arm.hand.position.copy(end);
        if (dead) arm.hand.quaternion.copy(arm.lower.quaternion);
        else {
          // Senjata ikut tangan kalau genggamannya di luar jangkauan.
          weapon.position.copy(end);
          orient(arm.hand, dir, edge);
        }
      } else {
        const along = clamp(target.subVectors(shoulder, grip).dot(dir), 0.34, 0.85);
        target.copy(weapon.position).addScaledVector(dir, along);
        const free = tmp.at.set(now.offx, now.offy + breath * 0.03, now.offz);
        target.lerp(free, 1 - now.two);
        arm.hand.position.copy(solve(arm.upper, arm.lower, shoulder, target, pole, UPPER, FORE));
        if (now.two > 0.5) orient(arm.hand, dir, edge);
        else arm.hand.quaternion.copy(arm.lower.quaternion);
      }
    }
    shoulders.right.rotation.z = 0.32 - clamp01((now.height - 1.8) * 0.8) * 0.3;
    shoulders.left.rotation.z = -0.22 + clamp01((now.height - 1.8) * 0.8) * 0.25 * now.two;

    for (const leg of legs) {
      const { side } = leg;
      const which = side < 0 ? 'R' : 'L';
      hip.set(side * 0.27, sink, 0);
      pole.set(side * 0.35, side < 0 ? -1.4 * now.kneel : 0, 1);
      target.set(now[`foot${which}x` as const], now[`foot${which}y` as const], now[`foot${which}z` as const]);
      const end = solve(leg.thigh, leg.shin, hip, target, pole, THIGH, THIGH);
      leg.foot.position.copy(end);
      leg.foot.rotation.set(Math.max(0, end.y - ANKLE) * 0.7 + (side < 0 ? now.kneel * 0.7 : 0), side * 0.2, 0);
    }

    const front = Math.max(0, now.footRz, now.footLz);
    const back = Math.max(0, -now.footRz, -now.footLz);
    const wind = calm ? Math.sin(clock * 1.6) * 0.03 : 0;
    for (const { hinge, angle } of flaps) {
      const push = Math.cos(angle) > 0.3 ? front : Math.cos(angle) < -0.3 ? back : 0;
      hinge.rotation.x = -0.1 - push * 0.9 - now.drop * (Math.cos(angle) > 0.3 ? 1.1 : 0.7) + wind;
    }
  }

  /** Jejak ayunan mengikuti lintasan yang sama persis dengan senjatanya. */
  function updateTrail(b: Boss) {
    const attack = BOSS_ATTACKS[b.attack!];
    let start = 0;
    let end = 0;
    let strength = 0;
    // Nova menghunjam lurus; areanya sudah digambar cincin ledakannya.
    if (b.attack === 'nova') strength = 0;
    else if (b.state === 'active') {
      end = outQuad(b.time / (attack.active * 0.75));
      start = Math.max(0, end - 0.8);
      strength = 0.85;
    } else if (b.state === 'recovery') {
      const fade = clamp01(b.time / 0.2);
      start = lerp(0.2, 1, fade);
      end = 1;
      strength = 0.85 * (1 - fade);
    }
    const a = b.attack === 'leap' ? AIR : WOUND[b.attack!];
    trail(start, end, strength, (u, inner, outer) => {
      const { sample, sampleGrip, sampleDir } = tmp;
      mix(sample, a, STRUCK[b.attack!], u);
      shaft(sample, sampleGrip, sampleDir);
      inner.copy(sampleGrip).addScaledVector(sampleDir, 1.55);
      outer.copy(sampleGrip).addScaledVector(sampleDir, 2.85);
      inner.y = Math.max(0.08, inner.y);
      outer.y = Math.max(0.08, outer.y);
    });
  }

  function pose(b: Boss, dt: number, player?: Point) {
    clock += dt;
    const moved = Math.hypot(b.x - last.x, b.z - last.z);
    const teleported = !started || moved > 2.5;
    last.set(b.x, 0, b.z);
    root.position.set(b.x, 0, b.z);
    root.rotation.y = b.facing;

    // HP naik berarti ronde baru.
    if (lastHp === null || b.hp > lastHp) {
      Object.assign(now, REST);
      roar = 0;
      flinch = 0;
      enraged = b.enraged;
    } else if (b.hp < lastHp) {
      flinch = 1;
      burst(10, 3);
    }
    lastHp = b.hp;
    if (b.enraged && !enraged) {
      roar = 1.3;
      burst(50, 6);
    }
    enraged = b.enraged;

    const next = `${b.state}:${b.attack}`;
    if (next !== key || b.time < lastTime) {
      if (b.state === 'dead') burst(40, 2.5);
      key = next;
      from = { ...now };
    }
    lastTime = b.time;
    flinch *= Math.exp(-dt * 8);
    shove.multiplyScalar(Math.exp(-dt * 7));
    roar = Math.max(0, roar - dt);

    animate(b, dt, teleported ? 0 : moved);
    apply(dt);
    updateFace(b, dt, player, b.state === 'idle' || b.state === 'approach');
    updateGlow(b, dt);
    updateTrail(b);
    root.updateMatrixWorld(true);

    updateMotes(b, dt);
    motes.update(dt, b.enraged);
    if (teleported) {
      cape.reset();
      chains.forEach((chain) => chain.reset());
      started = true;
    }
    pending = Math.min(pending + dt, 1 / 15);
    while (pending >= 1 / 60) {
      cape.simulate(clock);
      chains.forEach((chain) => chain.simulate());
      pending -= 1 / 60;
    }
    cape.draw();
    chains.forEach((chain) => chain.draw());
  }

  /** `dir` = arah dorongan di ruang dunia; badan atas tersentak ke sana. */
  function hit(dir: THREE.Vector3Like, power: number) {
    const sin = Math.sin(root.rotation.y);
    const cos = Math.cos(root.rotation.y);
    shove.set(dir.x * cos - dir.z * sin, dir.y, dir.x * sin + dir.z * cos).multiplyScalar(power);
  }

  return { root, pose, hit };
}
