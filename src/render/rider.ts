// Raja Berkuda, mengikuti gambar: wajah bulat tersenyum, mahkota emas, jubah kuning berlambang merah,
// pedang hitam panjang, dan kuda belang hitam-putih berekor api. +z = depan, -x = tangan pedang.
import * as THREE from 'three';
import { batchJoints } from './batch.ts';
import { clamp01, lerp, smooth } from './hero-math.ts';
import type { BlowName } from './hero-motion.ts';
import type { CutName, Player, Point, Tuning } from '../sim/types.ts';

const paint = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, ...extra });

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function joint(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const ball = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);
const rod = (top: number, bottom: number, h: number) => new THREE.CylinderGeometry(top, bottom, h, 7);

/** Lambang merah di jubah: mata dengan pupil. */
function crest() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e8c81e';
  g.fillRect(0, 0, 192, 128);
  g.fillStyle = '#c0392b';
  g.beginPath();
  g.ellipse(112, 64, 38, 24, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8c81e';
  g.fillRect(106, 46, 12, 36);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Sudut lengan pedang: [putar (+ = ke kiri), angkat (- = ke atas)], dari ancang-ancang ke ujung ayunan.
type Arc = [from: [number, number], to: [number, number]];
const FLAT: Arc = [[-1.7, -0.1], [1.6, 0.35]];
const BACK: Arc = [[1.6, -0.1], [-1.7, 0.35]];
const SLASH: Arc = [[-1.3, -1.2], [1.1, 0.8]];
const CHOP: Arc = [[-0.2, -2.4], [0.1, 0.9]];
const ARCS: Record<CutName, Arc> = {
  left: FLAT, right: BACK, downLeft: SLASH, downRight: [[1.3, -1.2], [-1.1, 0.8]],
  upLeft: [[-1.3, 0.8], [1.1, -1.2]], upRight: [[1.3, 0.8], [-1.1, -1.2]],
  down: CHOP, up: [[0, 0.9], [0, -2]], thrust: [[-0.5, 0], [0, 0]],
  turnLeft: [[-2.4, -0.1], [2.4, 0.3]], turnRight: [[2.4, -0.1], [-2.4, 0.3]], cleave: CHOP,
};

export function createRider(cloak: number, trim: number) {
  const m = {
    hide: paint(0xd9d4c8),
    patch: paint(0x1b1a1e),
    bone: paint(0xcfc8b4, { emissive: 0x14110a }),
    armor: paint(0x202127, { metalness: 0.4, roughness: 0.5, emissive: 0x08080b }),
    gold: paint(0xf0c419, { metalness: 0.5, roughness: 0.35, emissive: 0x4a3600 }),
    face: paint(0xf1ece0, { emissive: 0x25221c }),
    ink: new THREE.MeshBasicMaterial({ color: 0x111014 }),
    blade: paint(0x2a2a33, { metalness: 0.8, roughness: 0.25, emissive: 0x0d0d14 }),
    trim: paint(trim, { emissive: trim, emissiveIntensity: 0.25 }),
    cloak: paint(0xffffff, { map: crest(), color: cloak, side: THREE.DoubleSide, flatShading: false, emissive: 0x1a1400 }),
    fire: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a14).multiplyScalar(2.6), toneMapped: false }),
    flare: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc23a).multiplyScalar(2.6), toneMapped: false }),
  };

  const root = new THREE.Group();
  const body = joint(root, 0, 0.95, 0);

  // --- Kuda ---
  const barrel = add(body, ball(0.42, 2), m.hide);
  barrel.scale.set(0.85, 0.85, 1.65);
  for (const [x, y, z, r] of [[0.23, 0.08, 0.24, 0.22], [-0.25, 0, -0.3, 0.24], [0.08, -0.18, -0.08, 0.2], [-0.16, 0.2, 0.34, 0.16]]) {
    add(body, ball(r), m.patch, x, y, z).scale.set(0.75, 0.75, 1.15);
  }
  add(body, box(0.5, 0.1, 0.55), m.patch, 0, 0.35, -0.05); // pelana
  add(body, box(0.74, 0.05, 0.4), m.trim, 0, 0.28, -0.05);

  const neck = joint(body, 0, 0.15, 0.55);
  add(neck, rod(0.13, 0.22, 0.65), m.hide, 0, 0.23, 0.14).rotation.x = 0.55;
  for (let i = 0; i < 6; i++) add(neck, new THREE.ConeGeometry(0.06, 0.2, 4), m.patch, 0, 0.14 + i * 0.09, -0.05 + i * 0.065).rotation.x = -0.9;
  const head = joint(neck, 0, 0.52, 0.34);
  head.rotation.x = 0.4;
  add(head, box(0.26, 0.24, 0.34), m.hide, 0, 0, 0.06);
  add(head, box(0.18, 0.17, 0.3), m.hide, 0, -0.03, 0.34);
  add(head, box(0.28, 0.06, 0.3), m.bone, 0, 0.14, 0.1); // topeng tulang
  add(head, box(0.07, 0.04, 0.34), m.bone, 0, 0.09, 0.35);
  for (const s of [-1, 1]) {
    add(head, new THREE.ConeGeometry(0.05, 0.18, 4), m.patch, s * 0.09, 0.2, -0.05);
    add(head, box(0.012, 0.075, 0.1), m.patch, s * 0.135, 0.03, 0.12);
    add(head, ball(0.028, 0), m.fire, s * 0.142, 0.035, 0.14).castShadow = false;
  }

  const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([side, end]) => {
    const hip = joint(body, side * 0.23, -0.12, end * 0.45);
    add(hip, rod(0.1, 0.075, 0.42), side === end ? m.patch : m.hide, 0, -0.2, 0);
    const knee = joint(hip, 0, -0.41, 0);
    add(knee, rod(0.07, 0.055, 0.38), m.hide, 0, -0.18, 0);
    add(knee, box(0.14, 0.1, 0.17), m.patch, 0, -0.37, 0.02);
    // Urutan pijakan derap: diagonalnya berbarengan.
    return { hip, knee, side, end, phase: side * end > 0 ? 0 : Math.PI };
  });

  const tail = joint(body, 0, 0.18, -0.68);
  add(tail, rod(0.035, 0.05, 0.4), m.hide, 0, -0.06, -0.17).rotation.x = 1.25;
  add(tail, rod(0.025, 0.035, 0.35), m.hide, 0, -0.27, -0.38).rotation.x = 0.5;
  const flame = joint(tail, 0, -0.46, -0.47);
  for (const [r, h, y, z, material] of [[0.15, 0.4, 0.06, 0, m.fire], [0.09, 0.3, 0.1, 0.03, m.flare], [0.08, 0.28, 0.02, -0.1, m.fire]] as const) {
    add(flame, new THREE.ConeGeometry(r, h, 5), material, 0, y, z).castShadow = false;
  }

  // --- Penunggang ---
  const seat = joint(body, 0, 0.4, -0.05);
  for (const s of [-1, 1]) {
    add(seat, box(0.13, 0.15, 0.36), m.armor, s * 0.29, -0.02, 0.08).rotation.x = 0.3;
    add(seat, box(0.11, 0.46, 0.13), m.armor, s * 0.44, -0.29, 0.22);
    add(seat, box(0.13, 0.09, 0.22), m.patch, s * 0.44, -0.54, 0.27);
  }
  const chest = joint(seat, 0, 0.06, 0);
  add(chest, rod(0.2, 0.13, 0.5), m.armor, 0, 0.24, 0);
  add(chest, box(0.09, 0.42, 0.04), m.trim, 0.03, 0.22, 0.18).rotation.z = 0.25;
  const skull = joint(chest, 0, 0.7, 0);
  add(skull, ball(0.19, 2), m.face);
  for (const s of [-1, 1]) add(skull, box(0.07, 0.018, 0.02), m.ink, s * 0.066, 0.035, 0.182).rotation.z = s * 0.18;
  add(skull, new THREE.TorusGeometry(0.075, 0.009, 4, 12, Math.PI * 0.8), m.ink, 0, -0.012, 0.18).rotation.z = Math.PI * 1.1;
  const crown = joint(skull, 0, 0.17, 0);
  add(crown, new THREE.CylinderGeometry(0.18, 0.16, 0.13, 8, 1, true), m.gold, 0, 0.04, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(crown, new THREE.ConeGeometry(0.05, i ? 0.15 : 0.23, 4), m.gold, Math.sin(a) * 0.15, i ? 0.17 : 0.21, Math.cos(a) * 0.15);
  }
  m.gold.side = THREE.DoubleSide;

  const arm = joint(chest, -0.22, 0.42, 0);
  add(arm, ball(0.1), m.armor);
  add(arm, box(0.09, 0.09, 0.44), m.armor, 0, 0, 0.23);
  const sword = joint(arm, 0, 0, 0.46);
  add(sword, box(0.08, 0.08, 0.1), m.face);
  add(sword, box(0.3, 0.05, 0.06), m.gold, 0, 0, 0.09);
  const blade = add(sword, box(0.035, 0.11, 1.15), m.blade, 0, 0, 0.7);
  add(sword, new THREE.ConeGeometry(0.06, 0.2, 4), m.blade, 0, 0, 1.36).rotation.x = Math.PI / 2;
  const rein = joint(chest, 0.22, 0.4, 0);
  add(rein, box(0.08, 0.08, 0.4), m.armor, 0, -0.06, 0.18).rotation.x = 0.35;

  // Jubah seperti di gambar: lembaran tegak dari bahu, melebar ke belakang, ujungnya bergerigi.
  const clothGeometry = new THREE.PlaneGeometry(1, 1, 10, 4);
  const cloth = new THREE.Mesh(clothGeometry, m.cloak);
  cloth.position.set(0, 0.42, -0.17);
  cloth.castShadow = true;
  cloth.frustumCulled = false;
  // (u, v): u = 0 di bahu sampai 1 di ujung, v = -0.5 bawah sampai 0.5 atas.
  const rest = Float32Array.from(clothGeometry.attributes.position.array);
  chest.add(cloth);

  batchJoints(root, [blade, cloth]);

  let clock = 0;
  let stride = 0;
  let flinch = 0;
  let parried = 0;
  const away = { x: 0, z: 0 };
  const last = { x: 0, z: 0 };

  function swingOf(p: Player, tuning: Tuning) {
    const move = tuning[p.move];
    const wind = smooth(p.time / move.activeStart);
    const cut = clamp01((p.time - move.activeStart + 0.05) / (move.activeEnd - move.activeStart + 0.08));
    const back = smooth((p.time - move.activeEnd - 0.08) / Math.max(0.1, move.duration - move.activeEnd - 0.08));
    return { wind, cut: smooth(cut), back, live: p.time > move.activeStart - 0.04 && p.time < move.activeEnd + 0.05 };
  }
  let cutting = false;

  function pose(p: Player, tuning: Tuning, dt: number, foe: Point & { state: string }) {
    clock += dt;
    const moved = Math.hypot(p.x - last.x, p.z - last.z);
    const speed = dt > 0 && moved < 2 ? moved / dt : 0;
    last.x = p.x;
    last.z = p.z;
    const run = clamp01(speed / 5);
    stride += dt * (4 + speed * 1.5) * (run > 0.05 ? 1 : 0);
    flinch *= Math.exp(-dt * 6);
    parried *= Math.exp(-dt * 7);

    root.position.set(p.x, 0, p.z);
    root.rotation.set(0, p.facing, 0);

    let lift = Math.abs(Math.sin(stride)) * 0.12 * run + Math.sin(clock * 2) * 0.008;
    let pitch = Math.sin(stride * 2) * 0.05 * run;
    let tip = 0;
    let neckX = Math.sin(stride * 2 + 1) * 0.12 * run;
    // Siaga seperti di gambar: pedang teracung lurus ke depan.
    let yaw = -0.25;
    let raise = -0.15;
    let twist = 0;
    let lean = run * 0.18;
    let bend = 0;
    cutting = false;

    for (const leg of legs) {
      const t = stride + leg.phase + (leg.end > 0 ? 0 : 0.5);
      leg.hip.rotation.x = Math.sin(t) * 0.75 * run;
      leg.knee.rotation.x = Math.max(0, Math.cos(t)) * 1.2 * run * (leg.end > 0 ? 1 : -0.8);
    }

    if (p.state === 'attack') {
      const { wind, cut, back, live } = swingOf(p, tuning);
      const [from, to] = ARCS[p.cut];
      const u = cut;
      yaw = lerp(lerp(lerp(yaw, from[0], wind), to[0], u), yaw, back);
      raise = lerp(lerp(lerp(raise, from[1], wind), to[1], u), raise, back);
      twist = lerp(lerp(from[0] * 0.3 * wind, to[0] * 0.35, u), 0, back);
      lean = lerp(lerp(0, Math.max(0, to[1]) * 0.35, u), 0, back);
      if (p.cut === 'thrust') arm.position.z = lerp(-0.25 * wind, 0.35, u) * (1 - back);
      if (p.move === 'heavy') pitch -= Math.sin(Math.PI * clamp01(p.time / tuning.heavy.activeStart)) * 0.4; // kuda berdiri
      cutting = live;
    } else if (p.state === 'cast') {
      // Skill: kuda berdiri di dua kaki, pedang diangkat, lalu dibelah.
      const release = p.skill === 2 ? 0.9 : 0.47;
      const up = smooth(p.time / (release * 0.7));
      const down = smooth((p.time - release + 0.08) / 0.14);
      pitch = -0.6 * up * (1 - down);
      lift += 0.18 * up * (1 - down);
      for (const leg of legs) if (leg.end > 0) {
        leg.hip.rotation.x = -1.1 * up * (1 - down);
        leg.knee.rotation.x = 1.6 * up * (1 - down);
      }
      yaw = 0;
      raise = lerp(-2.2 * up, 0.7, down);
      lean = down * 0.35;
      cutting = p.skill !== 1 && down > 0 && down < 1;
    } else if (p.state === 'roll' || p.state === 'backstep') {
      const k = clamp01(p.time / (p.state === 'roll' ? tuning.roll.duration : tuning.backstep.duration) / 0.85);
      const hop = Math.sin(Math.PI * k);
      lift += hop * 0.75;
      pitch = (p.state === 'roll' ? -0.35 : 0.2) * Math.cos(Math.PI * k) * hop;
      for (const leg of legs) {
        leg.hip.rotation.x = -leg.end * 0.9 * hop;
        leg.knee.rotation.x = leg.end * 1.3 * hop;
      }
    } else if (p.state === 'guard') {
      yaw = 1.15 - parried * 2;
      raise = -1.1;
      lean = -0.05;
    } else if (p.state === 'hurt') {
      const k = 1 - smooth(p.time / p.stun);
      lean = away.z * 0.5 * k;
      bend = -away.x * 0.5 * k;
      raise = 0.5 * k;
      tip = -away.x * 0.15 * k;
    } else if (p.state === 'dead') {
      const k = smooth(p.time / 0.9);
      tip = 1.45 * k;
      lift = -0.55 * k;
      raise = 0.9 * k;
      neckX = 0.7 * k;
    } else {
      const angle = Math.atan2(foe.x - p.x, foe.z - p.z) - p.facing;
      twist = Math.max(-0.5, Math.min(0.5, Math.atan2(Math.sin(angle), Math.cos(angle))));
    }
    if (p.state !== 'attack') arm.position.z = 0;

    body.position.y = 0.95 + lift;
    body.rotation.set(pitch, 0, tip + flinch * away.x * 0.12);
    neck.rotation.x = neckX;
    seat.rotation.x = -pitch * 0.6;
    chest.rotation.set(lean - flinch * away.z * -0.2, twist, bend);
    arm.rotation.set(raise, yaw, 0, 'YXZ');
    tail.rotation.set(-run * 0.3, Math.sin(clock * 3) * 0.25, 0);
    flame.scale.set(1 + Math.sin(clock * 17) * 0.12, 1 + Math.sin(clock * 23) * 0.2 + run * 0.4, 1 + Math.sin(clock * 13) * 0.1);
    flame.rotation.x = -run * 0.7;

    const { position } = clothGeometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const u = rest[i * 3] + 0.5;
      const v = rest[i * 3 + 1];
      const jag = u > 0.99 && Math.round((v + 0.5) * 4) % 2 ? 0.16 : 0;
      // Diam: agak terangkat seperti di gambar. Lari: makin rata dan makin berkibar.
      const rise = 0.6 - run * 0.25;
      const wave = Math.sin(clock * (5 + run * 6) - u * 7 + v * 3) * (0.07 + run * 0.06) * u;
      position.setXYZ(i, wave + u * 0.12, u * rise + v * (0.14 + u * 0.55), -u * 1.15 + jag);
    }
    position.needsUpdate = true;
    clothGeometry.computeVertexNormals();
    root.updateMatrixWorld(true);
  }

  /** (pushX, pushZ) = dari penyerang ke pemain, di dunia. */
  function hit(pushX: number, pushZ: number, facing: number, _blow: BlowName | null) {
    away.x = pushX * Math.cos(facing) - pushZ * Math.sin(facing);
    away.z = pushX * Math.sin(facing) + pushZ * Math.cos(facing);
    flinch = 1;
  }

  function guardHit(pushX: number, pushZ: number, facing: number, blow: BlowName | null, _broken: boolean) {
    hit(pushX, pushZ, facing, blow);
  }

  function edge(base: THREE.Vector3, tip: THREE.Vector3) {
    sword.localToWorld(base.set(0, 0, 0.2));
    sword.localToWorld(tip.set(0, 0, 1.45));
  }

  return { root, pose, hit, guardHit, edge, cutting: () => cutting, parry: () => (parried = 1) };
}
