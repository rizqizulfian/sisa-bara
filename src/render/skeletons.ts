// Pasukan tengkorak: tiap prajurit bungkuk dan miring dengan caranya sendiri, senjatanya beda-beda.
import * as THREE from 'three';
import { batchJoints } from './batch.ts';
import { FLAMES } from './fire.ts';
import { paint, worn } from './hero-model.ts';
import { clamp01, lerp, smooth } from './hero-math.ts';
import { add, joint } from './rider-model.ts';
import { FRONT, limb, loft } from './tube.ts';
import { RIDER } from '../sim/tuning.ts';
import type { Skeleton } from '../sim/types.ts';

const bone = (length: number, r: number) =>
  limb([[-0.02, r * 1.2, r * 1.2, r * 1.2], [0.02, r * 1.5, r * 1.35, r * 1.35], [length * 0.25, r * 0.8, r * 0.8, r * 0.8], [length * 0.75, r * 0.75, r * 0.75, r * 0.75], [length - 0.02, r * 1.35, r * 1.3, r * 1.3], [length + 0.015, r * 0.8, r * 0.8, r * 0.8]], 8);

function materials(owner: number) {
  return {
    bone: worn(paint(0xd8cba6, 0.72, { emissive: 0x17130a })),
    dark: paint(0x0b0a0c, 1),
    iron: worn(paint(0x6d655e, 0.45, { metalness: 0.65, side: THREE.DoubleSide, emissive: 0x0c0a08 })),
    rag: paint(owner ? 0x23405f : 0x5d3a12, 0.95, { side: THREE.DoubleSide, emissive: 0x080502 }),
    eye: new THREE.MeshBasicMaterial({ color: FLAMES[owner].bright.value, toneMapped: false }),
  };
}

function build(m: ReturnType<typeof materials>, kind: number) {
  const root = new THREE.Group();
  const hips = joint(root, 0, 0.78, 0);
  add(hips, loft([[-0.13, 0.04, 0, 0.05, 0.05, 0.03], [-0.07, 0, 0, 0.06, 0.06, 0.05], [0, -0.03, 0, 0.05, 0.035, 0.04], [0.07, 0, 0, 0.06, 0.06, 0.05], [0.13, 0.04, 0, 0.05, 0.05, 0.03]], 14, 10), m.bone);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + kind;
    const strip = add(hips, limb([[0, 0.05, 0.008, 0.008], [0.15, 0.065, 0.008, 0.008], [0.26 + ((i * 3 + kind) % 4) * 0.05, 0.02, 0.005, 0.005]], 6), m.rag, Math.sin(a) * 0.1, 0.02, Math.cos(a) * 0.06);
    strip.rotation.set(-0.12, a, 0, 'YXZ');
  }
  const spine = joint(hips, 0, 0.05, 0);
  add(spine, loft([[0, -0.04, 0, 0.026, 0.026, 0.026], [0, 0.1, 0.03, 0.022, 0.022, 0.026], [0, 0.26, -0.02, 0.026, 0.026, 0.03], [0, 0.42, -0.03, 0.022, 0.022, 0.026], [0, 0.52, 0.01, 0.02, 0.02, 0.02]], 15, 8, FRONT), m.bone);
  for (let i = 0; i < 6; i++) {
    const r = [0.1, 0.125, 0.14, 0.145, 0.135, 0.105][i];
    const rib = add(spine, new THREE.TorusGeometry(r, 0.0115, 6, 20, Math.PI * 1.75), m.bone, 0, 0.17 + i * 0.047, 0.035);
    rib.rotation.set(Math.PI / 2 + 0.2, 0, Math.PI * 0.625);
    rib.scale.set(1, 0.8, 1);
  }
  add(spine, limb([[-0.02, 0.018, 0.01, 0.01], [0.16, 0.014, 0.008, 0.008], [0.2, 0.004, 0.004, 0.004]], 8), m.bone, 0, 0.43, 0.145);
  const collar = add(spine, loft([[-0.19, 0.43, 0, 0.016, 0.016, 0.016], [-0.08, 0.45, 0.05, 0.012, 0.012, 0.012], [0, 0.43, 0.07, 0.014, 0.014, 0.014], [0.08, 0.45, 0.05, 0.012, 0.012, 0.012], [0.19, 0.43, 0, 0.016, 0.016, 0.016]], 15, 6), m.bone);
  collar.castShadow = false;

  const skull = joint(spine, 0, 0.56, 0.03);
  const cranium = add(skull, new THREE.SphereGeometry(0.105, 18, 14), m.bone, 0, 0.065, -0.01);
  cranium.scale.set(0.9, 0.98, 1.12);
  add(skull, loft([[0, 0.05, 0.02, 0.072, 0.05, 0.04], [0, 0.01, 0.075, 0.06, 0.045, 0.045], [0, 0, 0.115, 0.045, 0.03, 0.035], [0, -0.005, 0.125, 0.02, 0.01, 0.01]], 10, 12), m.bone);
  for (const s of [-1, 1]) {
    add(skull, new THREE.SphereGeometry(0.029, 10, 8), m.dark, s * 0.038, 0.052, 0.088).scale.set(1, 0.95, 0.6);
    add(skull, new THREE.SphereGeometry(0.0125, 8, 6), m.eye, s * 0.038, 0.05, 0.103).castShadow = false;
    add(skull, new THREE.SphereGeometry(0.02, 8, 6), m.bone, s * 0.068, 0.018, 0.055);
  }
  add(skull, new THREE.ConeGeometry(0.014, 0.03, 3), m.dark, 0, 0.018, 0.118);
  const jaw = joint(skull, 0, -0.005, 0.02);
  add(jaw, loft([[0, -0.01, 0, 0.056, 0.016, 0.014], [0, -0.035, 0.05, 0.048, 0.012, 0.016], [0, -0.035, 0.088, 0.03, 0.012, 0.018], [0, -0.033, 0.098, 0.01, 0.006, 0.006]], 10, 10), m.bone);
  if (kind % 3 !== 1) {
    // Helm penyok, duduknya miring.
    const helm = add(skull, new THREE.SphereGeometry(0.122, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.46), m.iron, 0.01, 0.075, -0.012);
    helm.rotation.set(-0.12, 0, kind % 2 ? 0.2 : -0.16);
    helm.scale.z = 1.12;
    if (kind % 3 === 0) add(skull, limb([[-0.02, 0.012, 0.008, 0.008], [0.1, 0.009, 0.007, 0.007]], 6), m.iron, 0, 0.1, 0.13);
  }

  const arms = [-1, 1].map((side) => {
    const shoulder = joint(spine, side * 0.19, 0.42, 0);
    add(shoulder, bone(0.27, 0.018), m.bone);
    const elbow = joint(shoulder, 0, -0.28, 0);
    add(elbow, bone(0.25, 0.015), m.bone);
    const hand = joint(elbow, 0, -0.27, 0);
    add(hand, new THREE.SphereGeometry(0.03, 8, 6), m.bone);
    if (side < 0 || kind % 3 === 2) {
      const plate = add(shoulder, new THREE.SphereGeometry(0.085, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), m.iron, 0, -0.01, 0);
      plate.rotation.z = -side * 0.5;
    }
    return { side, shoulder, elbow, hand };
  });
  const weapon = arms[0].hand;
  if (kind % 3 === 1) {
    add(weapon, loft([[0, 0, -0.35, 0.013, 0.013, 0.013], [0, 0.01, 0.3, 0.013, 0.013, 0.013], [0, 0, 0.95, 0.011, 0.011, 0.011]], 9, 7), m.dark);
    add(weapon, loft([[0, 0, 0.9, 0.012, 0.02, 0.02], [0, 0, 1.0, 0.012, 0.055, 0.05], [0, 0, 1.25, 0.002, 0.002, 0.002]], 9, 4), m.iron);
  } else if (kind % 3 === 2) {
    add(weapon, loft([[0, 0, -0.15, 0.015, 0.015, 0.015], [0, 0, 0.6, 0.013, 0.013, 0.013]], 6, 7), m.dark);
    add(weapon, loft([[0, 0.01, 0.52, 0.02, 0.05, 0.05], [0, 0.1, 0.54, 0.014, 0.09, 0.09], [0, 0.19, 0.56, 0.003, 0.15, 0.13]], 9, 10, FRONT), m.iron);
  } else {
    add(weapon, loft([[0, 0, -0.1, 0.015, 0.015, 0.015], [0, 0, 0.08, 0.015, 0.015, 0.015]], 5, 7), m.dark);
    add(weapon, loft([[0, -0.07, 0.09, 0.016, 0.014, 0.014], [0, 0.07, 0.09, 0.016, 0.014, 0.014]], 5, 7, FRONT), m.iron);
    add(weapon, loft([[0, 0, 0.1, 0.01, 0.032, 0.032], [0, 0.01, 0.4, 0.009, 0.03, 0.036], [0, 0.04, 0.68, 0.007, 0.034, 0.03], [0, 0.1, 0.82, 0.002, 0.002, 0.002]], 14, 4), m.iron);
  }
  const legs = [-1, 1].map((side) => {
    const hip = joint(hips, side * 0.085, -0.02, 0);
    add(hip, bone(0.36, 0.021), m.bone);
    const knee = joint(hip, 0, -0.37, 0);
    add(knee, bone(0.33, 0.017), m.bone);
    add(knee, loft([[0, -0.36, -0.05, 0.02, 0.02, 0.015], [0, -0.35, 0.03, 0.028, 0.022, 0.018], [0, -0.365, 0.13, 0.034, 0.01, 0.01]], 8, 8), m.bone);
    return { side, hip, knee };
  });
  batchJoints(root);
  return { root, hips, spine, skull, jaw, arms, legs };
}
type Model = ReturnType<typeof build>;

function pose(model: Model, bones: Skeleton) {
  const { root, hips, spine, skull, jaw, arms, legs } = model;
  const army = RIDER.army;
  const { id, age } = bones;
  const quirk = Math.sin(id * 2.7 + 1); // tiap prajurit punya miringnya sendiri
  const risen = bones.state === 'rise' ? clamp01(bones.time / army.rise) : 1;
  const fall = bones.state === 'dead' ? clamp01(bones.time / army.fade) : 0;
  const walking = bones.state === 'walk' ? 1 : 0;
  const wind = bones.state === 'windup' ? smooth(bones.time / army.windup) : 0;
  const swing = bones.state === 'recover' ? 1 - (1 - clamp01(bones.time / 0.16)) ** 2 : 0;
  const back = bones.state === 'recover' ? smooth((bones.time - 0.22) / (army.recover - 0.22)) : 0;
  const cut = swing * (1 - back);
  const climb = 1 - smooth(risen);
  const step = age * 9.5 + id;
  const stride = Math.sin(step) * walking;
  const sway = Math.sin(age * 2.2 + id) * 0.05;

  root.position.set(bones.x, 0, bones.z);
  root.rotation.y = bones.facing + quirk * 0.12;
  // Merangkak keluar dari lantai: bahu dulu, lengan menarik, baru berdiri.
  hips.position.set(quirk * 0.03 + Math.sin(step) * 0.03 * walking, 0.75 - climb * 1.45 + Math.abs(Math.cos(step)) * 0.05 * walking - cut * 0.1, cut * 0.16 - wind * 0.08);
  hips.rotation.set(0.1 * walking, quirk * 0.15 - 0.3 * wind + 0.4 * cut, 0.08 * quirk + Math.sin(step) * 0.08 * walking, 'YXZ');
  spine.rotation.set(0.3 + 0.16 * walking + climb * 0.75 - wind * 0.45 + cut * 0.5, -0.55 * wind + 0.6 * cut + stride * 0.2, -0.16 * quirk + sway, 'YXZ');
  skull.position.y = 0.56;
  skull.rotation.set(-0.28 - climb * 0.9 + wind * 0.2 - cut * 0.2, -quirk * 0.25 + Math.sin(age * 1.7 + id) * 0.18, 0.26 * quirk + sway * 1.5, 'YXZ');
  skull.position.z = 0.03;
  jaw.rotation.x = 0.12 + Math.abs(Math.sin(age * 7 + id)) * 0.18 * walking + wind * 0.45;
  for (const { side, shoulder, elbow, hand } of arms) {
    shoulder.position.set(side * 0.19, 0.42, 0);
    if (side < 0) {
      shoulder.rotation.set(-0.5 - climb * 2.2 - wind * 2.0 - cut * 0.9 + stride * 0.35, 0, -0.35 - wind * 0.45 + cut * 0.35);
      elbow.rotation.x = -0.75 - wind * 0.9 + cut * 0.6 + climb * 0.5;
      hand.rotation.x = 0.95 - wind * 0.8 + cut * 0.35;
    } else {
      shoulder.rotation.set(-0.25 - climb * 2.5 + wind * -0.9 + cut * 0.9 - stride * 0.6, 0, 0.3 + cut * 0.35);
      elbow.rotation.x = -0.7 - wind * 0.3 + climb * 0.4;
      hand.rotation.x = 0;
    }
  }
  for (const { side, hip, knee } of legs) {
    const s = Math.sin(step + (side > 0 ? Math.PI : 0)) * walking;
    hip.position.set(side * 0.085, -0.02, 0);
    hip.rotation.set(-s * 0.65 - (side < 0 ? 0.1 : 0.32) * (1 - walking) - climb * 0.9 - (side > 0 ? cut * 0.55 : -cut * 0.3), side * -0.15, side * 0.07);
    knee.rotation.x = Math.max(0, Math.cos(step + (side > 0 ? Math.PI : 0))) * 1.15 * walking + 0.28 + climb * 1.1 + (side > 0 ? cut * 0.35 : 0);
  }
  if (fall > 0) {
    // Rontok: tengkorak menggelinding, lengan dan kaki lepas ke arah yang beda.
    const drop = smooth(fall * 1.5);
    hips.position.y = lerp(hips.position.y, 0.1, drop);
    hips.rotation.x -= 1.2 * drop;
    spine.rotation.x -= 0.5 * drop;
    skull.position.z -= drop * (0.35 + quirk * 0.15);
    skull.position.y += Math.sin(Math.PI * clamp01(fall * 1.6)) * 0.45;
    skull.rotation.x -= 5 * drop;
    for (const { side, shoulder } of arms) {
      shoulder.position.x += side * 0.4 * drop;
      shoulder.position.z += quirk * 0.3 * drop;
      shoulder.rotation.z += side * 2.2 * drop;
    }
    for (const { side, hip } of legs) {
      hip.position.x += side * 0.25 * drop;
      hip.rotation.x += side * 1.4 * drop;
    }
    // Lalu tenggelam ke bawah air.
    root.position.y = -0.55 * smooth((fall - 0.65) / 0.35);
  }
}

export function createArmy(parent: THREE.Object3D) {
  const { count } = RIDER.army;
  const pool = [0, 1].flatMap((owner) => {
    const m = materials(owner);
    return Array.from({ length: count }, (_, i) => {
      const model = build(m, i + owner);
      model.root.visible = false;
      parent.add(model.root);
      return model;
    });
  });
  return function update(army: readonly Skeleton[]) {
    for (const { root } of pool) root.visible = false;
    for (const bones of army) {
      const model = pool[bones.id];
      // Yang gilirannya belum tiba masih di bawah lantai.
      model.root.visible = bones.time >= 0 || bones.state !== 'rise';
      pose(model, bones);
    }
  };
}
