// Karakter dibuat dari bentuk dasar dan dianimasikan lewat kode.
import * as THREE from 'three';
import { BOSS_ATTACKS } from '../sim/tuning.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = THREE.MathUtils.lerp;
const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const outQuad = (v) => 1 - (1 - clamp01(v)) ** 2;

const material = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

function part(geometry, mat, x, y, z, parent) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function pivot(x, y, z, parent) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.order = 'YXZ';
  parent.add(group);
  return group;
}

export function createWanderer() {
  const cloth = material(0x5c6b7d);
  const cloak = material(0x8d2f27, { side: THREE.DoubleSide });
  const skin = material(0xc9a489);
  const steel = material(0xd8dee8, { metalness: 0.65, roughness: 0.3 });
  const leather = material(0x2f2721);

  const root = new THREE.Group();
  const tumble = pivot(0, 0.75, 0, root);
  const body = pivot(0, -0.75, 0, tumble);

  const legs = [-0.14, 0.14].map((x) => {
    const hip = pivot(x, 0.72, 0, body);
    part(new THREE.BoxGeometry(0.18, 0.72, 0.2), leather, 0, -0.36, 0, hip);
    return hip;
  });
  part(new THREE.CapsuleGeometry(0.25, 0.4, 4, 10), cloth, 0, 1.08, 0, body);
  part(new THREE.SphereGeometry(0.18, 12, 10), skin, 0, 1.6, 0.02, body);
  part(new THREE.ConeGeometry(0.26, 0.42, 10), cloak, 0, 1.76, -0.04, body);
  const cape = pivot(0, 1.42, -0.22, body);
  part(new THREE.PlaneGeometry(0.62, 0.95), cloak, 0, -0.47, 0, cape);

  const arm = pivot(0.34, 1.26, 0, body);
  part(new THREE.BoxGeometry(0.11, 0.11, 0.4), cloth, 0, 0, 0.2, arm);
  part(new THREE.BoxGeometry(0.26, 0.06, 0.06), leather, 0, 0, 0.44, arm);
  const blade = part(new THREE.BoxGeometry(0.07, 0.025, 1.05), steel, 0, 0, 0.98, arm);
  part(new THREE.BoxGeometry(0.11, 0.5, 0.11), cloth, -0.34, 1.08, 0, body);

  let stride = 0;

  function pose(p, tuning, dt) {
    root.position.set(p.x, 0, p.z);
    root.rotation.y = p.facing;
    tumble.rotation.set(0, 0, 0);
    tumble.position.y = 0.75;
    body.scale.set(1, 1, 1);
    body.position.y = -0.75;
    legs.forEach((leg) => (leg.rotation.x = 0));
    cape.rotation.x = 0.12;
    arm.rotation.set(0.75, 0.15, 0);

    if (p.state === 'roll') {
      const k = clamp01(p.time / (tuning.roll.duration * 0.78));
      const tuck = Math.sin(Math.PI * k);
      tumble.rotation.x = Math.PI * 2 * outQuad(k);
      tumble.position.y = 0.75 - 0.3 * tuck;
      body.scale.set(1 + 0.12 * tuck, 1 - 0.34 * tuck, 1 + 0.12 * tuck);
      body.position.y = -0.75 * (1 - 0.34 * tuck);
      legs.forEach((leg) => (leg.rotation.x = -1.5 * tuck));
      cape.rotation.x = 0.12 + tuck;
    } else if (p.state === 'backstep') {
      const k = clamp01(p.time / tuning.backstep.duration);
      const hop = Math.sin(Math.PI * k);
      tumble.position.y = 0.75 + 0.22 * hop;
      tumble.rotation.x = -0.35 * hop;
      legs[0].rotation.x = -0.7 * hop;
      legs[1].rotation.x = 0.4 * hop;
      cape.rotation.x = -0.5 * hop;
    } else if (p.state === 'attack') {
      const { activeStart, activeEnd, duration } = tuning.attack;
      const side = p.combo === 1 ? -1 : 1;
      let yaw;
      if (p.time < activeStart) yaw = lerp(0.15, 2.0 * side, smooth(p.time / activeStart));
      else if (p.time < activeEnd) yaw = lerp(2.0 * side, -2.0 * side, outQuad((p.time - activeStart) / (activeEnd - activeStart)));
      else yaw = lerp(-2.0 * side, 0.15, smooth((p.time - activeEnd) / (duration - activeEnd)));
      arm.rotation.set(0.1, yaw, 0);
      tumble.rotation.y = yaw * 0.25;
      tumble.rotation.x = p.time < activeStart ? -0.1 : 0.18;
    } else if (p.state === 'hurt') {
      const k = 1 - clamp01(p.time / 0.5);
      tumble.rotation.x = -0.6 * k;
    } else if (p.state === 'dead') {
      const k = smooth(p.time / 0.9);
      tumble.rotation.x = -1.55 * k;
      tumble.position.y = 0.75 - 0.55 * k;
    } else if (p.state === 'run') {
      stride += dt * p.speed * 2.1;
      legs[0].rotation.x = Math.sin(stride) * 0.75;
      legs[1].rotation.x = -legs[0].rotation.x;
      body.position.y += Math.abs(Math.cos(stride)) * 0.05;
      tumble.rotation.x = p.speed > 5 ? 0.24 : 0.1;
      cape.rotation.x = 0.35 + p.speed * 0.06;
    }
  }

  return { root, pose, blade };
}

const REST = { yaw: 0.55, pitch: -0.35 };

// Posisi senjata boss di awal dan akhir tiap ayunan.
const SWINGS = {
  sweep: { from: { yaw: 2.3, pitch: 0.05 }, to: { yaw: -2.0, pitch: 0.12 } },
  combo1: { from: { yaw: 1.8, pitch: -0.3 }, to: { yaw: -1.5, pitch: 0.2 } },
  combo2: { from: { yaw: -1.8, pitch: -0.1 }, to: { yaw: 1.7, pitch: 0.15 } },
  slam: { from: { yaw: 0.05, pitch: -2.25 }, to: { yaw: 0, pitch: 0.55 } },
  leap: { from: { yaw: 0.1, pitch: -2.1 }, to: { yaw: 0, pitch: 0.6 } },
  nova: { from: { yaw: 0.02, pitch: -1.55 }, to: { yaw: 0, pitch: 1.25 } },
};

export function createWarden() {
  const armor = material(0x6a6772, { metalness: 0.35, roughness: 0.55, emissive: 0x17110f });
  const bone = material(0xc2b9a3);
  const rag = material(0x3a2622, { side: THREE.DoubleSide });
  const steel = material(0x9aa0aa, { metalness: 0.7, roughness: 0.35, emissive: 0xff5a1f, emissiveIntensity: 0 });
  const eyes = new THREE.MeshBasicMaterial({ color: 0xffb347 });

  const root = new THREE.Group();
  const body = pivot(0, 0, 0, root);
  for (const x of [-0.36, 0.36]) part(new THREE.BoxGeometry(0.4, 1.15, 0.45), armor, x, 0.58, 0, body);
  const torso = pivot(0, 1.15, 0, body);
  part(new THREE.CylinderGeometry(0.72, 0.45, 1.15, 8), armor, 0, 0.6, 0, torso);
  for (const x of [-0.78, 0.78]) part(new THREE.SphereGeometry(0.32, 10, 8), armor, x, 1.05, 0, torso);
  part(new THREE.BoxGeometry(0.44, 0.46, 0.44), armor, 0, 1.46, 0.05, torso);
  for (const x of [-0.11, 0.11]) part(new THREE.BoxGeometry(0.09, 0.045, 0.02), eyes, x, 1.5, 0.28, torso);
  for (const side of [-1, 1]) {
    const horn = part(new THREE.ConeGeometry(0.09, 0.62, 7), bone, side * 0.3, 1.82, 0, torso);
    horn.rotation.z = -side * 0.6;
  }
  part(new THREE.PlaneGeometry(1.2, 1.7), rag, 0, 0.25, -0.5, torso);

  const weapon = pivot(0.55, 0.85, 0.1, torso);
  part(new THREE.CylinderGeometry(0.065, 0.065, 2.9, 8), material(0x4a3a2c), 0, 0, 0.95, weapon).rotation.x = Math.PI / 2;
  part(new THREE.BoxGeometry(0.09, 0.82, 0.62), steel, 0, 0.18, 2.3, weapon);
  part(new THREE.ConeGeometry(0.11, 0.55, 6), steel, 0, 0, 2.66, weapon).rotation.x = Math.PI / 2;

  let stride = 0;
  const current = { ...REST };

  function aim(yaw, pitch) {
    current.yaw = yaw;
    current.pitch = pitch;
  }

  function pose(b, dt) {
    root.position.set(b.x, 0, b.z);
    root.rotation.y = b.facing;
    body.position.y = 0;
    torso.rotation.set(0, 0, 0);
    body.rotation.x = 0;
    eyes.color.set(b.enraged ? 0xff3b2f : 0xffb347);
    let glow = b.enraged ? 0.18 : 0;

    const swing = SWINGS[b.attack];
    const attack = BOSS_ATTACKS[b.attack];
    if (b.state === 'windup') {
      const k = smooth(b.time / Math.min(b.windup, 0.55));
      aim(lerp(REST.yaw, swing.from.yaw, k), lerp(REST.pitch, swing.from.pitch, k));
      torso.rotation.y = swing.from.yaw * 0.22 * k;
      torso.rotation.x = b.attack === 'slam' ? -0.3 * k : 0;
      if (b.attack === 'leap') body.position.y = -0.4 * k;
      // Kilatan sesaat sebelum menyerang: aba-aba buat roll.
      if (b.windup - b.time < 0.24) glow = 2.6;
    } else if (b.state === 'air') {
      aim(swing.from.yaw, swing.from.pitch);
      body.position.y = Math.sin(Math.PI * clamp01(b.time / attack.air)) * 3.4;
      body.rotation.x = 0.25;
      glow = 1.4;
    } else if (b.state === 'active') {
      const k = outQuad(b.time / (attack.active * 0.75));
      aim(lerp(swing.from.yaw, swing.to.yaw, k), lerp(swing.from.pitch, swing.to.pitch, k));
      torso.rotation.y = lerp(swing.from.yaw, swing.to.yaw, k) * 0.22;
      torso.rotation.x = swing.to.pitch > 0.4 ? 0.45 * k : 0.1;
      glow = 1.4;
    } else if (b.state === 'recovery') {
      const k = smooth((b.time - attack.recovery * 0.45) / (attack.recovery * 0.55));
      aim(lerp(swing.to.yaw, REST.yaw, k), lerp(swing.to.pitch, REST.pitch, k));
      torso.rotation.x = swing.to.pitch > 0.4 ? 0.45 * (1 - k) : 0.1 * (1 - k);
    } else if (b.state === 'stagger') {
      aim(0.7, 0.5);
      body.position.y = -0.55;
      torso.rotation.x = 0.55 + Math.sin(b.time * 8) * 0.04;
    } else if (b.state === 'dead') {
      const k = smooth(b.time / 1.6);
      body.rotation.x = 1.45 * k;
      aim(0.9, 0.6);
    } else {
      aim(lerp(current.yaw, REST.yaw, Math.min(1, dt * 8)), lerp(current.pitch, REST.pitch, Math.min(1, dt * 8)));
      if (b.state === 'approach') {
        stride += dt * 6;
        body.position.y = Math.abs(Math.sin(stride)) * 0.09;
      }
    }
    weapon.rotation.set(current.pitch, current.yaw, 0);
    steel.emissiveIntensity = glow;
  }

  return { root, pose };
}
