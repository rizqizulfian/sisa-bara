// Si Pengembara: ksatria berhelm, pembawa bara terakhir. Dianimasikan dengan IK sederhana.
// Bentuknya di hero-model.ts, jalan dan kena pukul di hero-motion.ts, pedang di hero-attacks.ts.
import * as THREE from 'three';
import { batchJoints, withoutShadow } from './batch.ts';
import { createCloth } from './cloth.ts';
import { createAttacks } from './hero-attacks.ts';
import { HIP, chasePose, clamp, clamp01, clonePose, outQuad, smooth, vec } from './hero-math.ts';
import type { HeroPose } from './hero-math.ts';
import type { Livery } from './hero-model.ts';
import { buildArm, buildHead, buildHips, buildLeg, buildShield, buildSword, buildTorso, group, palette } from './hero-model.ts';
import { createBlow, createGait, guardJolt, hurtPose, takeBlow } from './hero-motion.ts';
import type { BlowName } from './hero-motion.ts';
import type { Player, Point, Tuning } from '../sim/types.ts';

const SIZE = 1.12;
const DOWN = vec(0, -1, 0);

// IK dua ruas: cari siku/lutut dari posisi pangkal dan target ujung.
const ik = { dir: vec(), bend: vec(), joint: vec(), end: vec() };
export function solve(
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
export function orient(node: THREE.Object3D, forward: THREE.Vector3, up: THREE.Vector3) {
  const { x, y, z, m } = basis;
  z.copy(forward).normalize();
  x.crossVectors(up, z);
  if (x.lengthSq() < 1e-5) x.set(1, 0, 0);
  x.normalize();
  y.crossVectors(z, x);
  node.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
}

export function createHero(livery: Livery = 'ember') {
  const m = palette(livery);
  const root = new THREE.Group();
  root.scale.setScalar(SIZE);
  const tumble = group(root, 0, HIP, 0);
  const body = group(tumble, 0, -HIP, 0);
  const hips = group(body, 0, HIP, 0);
  const chest = group(body, 0, HIP + 0.04, 0);

  const { neck } = buildTorso(chest, m);
  const face = buildHead(neck, m);
  const flaps = buildHips(hips, m);
  const arms = [-1, 1].map((side) => ({ side, ...buildArm(chest, m, side) }));
  const legs = [-1, 1].map((side) => ({ side, ...buildLeg(body, m) }));
  const { sword, blade } = buildSword(arms[0].hand, m);
  const shield = buildShield(chest, m);

  const glow = new THREE.PointLight(m.light, 0.28, 2.2, 2);
  glow.position.set(0, 0.02, 0.62);
  chest.add(glow);
  const fill = new THREE.PointLight(0xbcd4ff, 4.2, 4, 2);
  fill.position.set(0.3, 1.9, -0.9);
  root.add(fill);

  withoutShadow(root, [m.bronze, m.ember, m.emblem, m.hollow, m.eye, m.field, m.leatherDark]);
  batchJoints(root, [blade]);
  const cloth = createCloth(root, chest, m);

  // Pose saat ini; dikejar ke pose tujuan supaya perpindahan antar gerak halus.
  const now: HeroPose = {
    hand: vec(-0.4, 0.04, 0.14), aim: vec(-0.15, -0.5, 0.85), flat: vec(0, 1, 0),
    off: vec(0.34, 0.14, 0.2), face: vec(0.5, 0, 0.87),
    footR: vec(-0.16, 0.07, -0.08), footL: vec(0.15, 0.07, 0.12),
    twist: 0, lean: 0, drop: 0, look: 0, nod: 0, angry: 0,
    // roll/cock = miring dada/kepala; swivel/tip = putar/miring pinggul; shift = geser badan dari tumpuan.
    roll: 0, cock: 0, swivel: 0, tip: 0, shiftX: 0, shiftZ: 0,
    yawR: -0.18, yawL: 0.18, pitchR: 0, pitchL: 0,
    // Dipakai ayunan: miring samping, putaran pinggul, geser berat badan, putaran badan penuh.
    bend: 0, hips: 0, push: 0, spin: 0,
  };
  const want = clonePose(now);

  let clock = 0;
  const gait = createGait(SIZE);
  const attacks = createAttacks();
  let recoil = 0;
  let parried = 0;
  let jolt = 0;
  const blow = createBlow();
  const last = vec();
  const scratch = { shoulder: vec(), target: vec(), pole: vec(), up: vec(0, 1, 0), hip: vec() };

  function rest() {
    want.hand.set(-0.39, 0.03, 0.13);
    want.aim.set(-0.2, -0.62, 0.76);
    want.flat.set(-0.5, 0.8, 0.3);
    want.off.set(0.35, 0.16, 0.19);
    want.face.set(0.62, 0.05, 0.78);
    want.footR.set(-0.17, 0.07, -0.09);
    want.footL.set(0.15, 0.07, 0.13);
    want.twist = -0.12;
    want.lean = 0.02;
    want.drop = 0.035;
    want.look = 0.12;
    want.nod = 0;
    want.angry = 0;
    want.roll = want.cock = want.swivel = want.tip = want.shiftX = want.shiftZ = 0;
    want.yawR = -0.18;
    want.yawL = 0.18;
    want.bend = want.hips = want.push = want.spin = 0;
  }

  function tuck(k: number) {
    want.hand.set(-0.3, 0.2, 0.22);
    want.aim.set(-0.8, -0.1, -0.6);
    want.off.set(0.18, 0.22, 0.3);
    want.face.set(0.3, 0, 0.95);
    want.footR.set(-0.15, 0.07 + 0.45 * k, 0.1);
    want.footL.set(0.15, 0.07 + 0.4 * k, 0.16);
    want.lean = 0.5 * k;
    want.nod = 0.45 * k;
    want.drop = 0.08 * k;
    want.look = 0;
    want.angry = 0.5;
  }

  function pose(p: Player, tuning: Tuning, dt: number, foe: Point & { state: string }) {
    clock += dt;
    const moved = Math.hypot(p.x - last.x, p.z - last.z);
    const teleported = moved > 2;
    gait.track(p, p.x - last.x, p.z - last.z, dt, teleported);
    last.set(p.x, 0, p.z);

    root.position.set(p.x, 0, p.z);
    const yaw = root.rotation.y;
    tumble.rotation.set(0, 0, 0);
    tumble.position.y = HIP;
    body.scale.set(1, 1, 1);
    body.position.y = -HIP;

    rest();
    let rate = 16;
    const toFoe = Math.atan2(foe.x - p.x, foe.z - p.z) - p.facing;
    const bearing = Math.atan2(Math.sin(toFoe), Math.cos(toFoe));
    const watching = foe.state !== 'dead' && Math.abs(bearing) < 2;

    if (p.state === 'run') rate = gait.stroll(want, dt);
    else if (p.state === 'attack') {
      // Busurnya sudah mulus dari pose terakhir, jadi diikuti tanpa jeda.
      attacks.pose(want, now, p, tuning, yaw);
      rate = 400;
    } else if (p.state === 'guard') {
      want.off.set(0.07, 0.34, 0.42);
      want.face.set(0.02, 0.04, 1);
      want.hand.set(-0.42, 0.12, -0.04);
      want.aim.set(-0.35, 0.25, 0.9);
      want.footR.set(-0.21, 0.07, -0.24);
      want.footL.set(0.17, 0.07, 0.22);
      want.twist = -0.18;
      want.lean = 0.16;
      want.drop = 0.14;
      want.nod = 0.14;
      want.look = 0;
      want.angry = 0.8;
      rate = 26;
      gait.prowl(want);
      if (recoil > 0.02) guardJolt(want, blow, recoil);
      // Tangkisan: perisai disentak keluar, lawan terpental.
      if (parried > 0.05) {
        want.off.set(0.07 + 0.36 * parried, 0.34 + 0.16 * parried, 0.42);
        want.face.set(0.75 * parried, 0.25 * parried, 1);
        want.twist = -0.18 + 0.55 * parried;
        want.lean = 0.16 - 0.2 * parried;
        rate = 40;
      }
    } else if (p.state === 'roll') {
      const k = clamp01(p.time / (tuning.roll.duration * 0.78));
      const ball = Math.sin(Math.PI * k);
      tuck(ball);
      rate = 30;
      tumble.rotation.x = Math.PI * 2 * outQuad(k);
      tumble.position.y = HIP - 0.34 * ball;
      body.scale.set(1 + 0.08 * ball, 1 - 0.26 * ball, 1 + 0.08 * ball);
      body.position.y = -HIP * (1 - 0.26 * ball);
    } else if (p.state === 'backstep') {
      const k = clamp01(p.time / tuning.backstep.duration);
      const hop = Math.sin(Math.PI * k);
      tumble.position.y = HIP + 0.2 * hop;
      tumble.rotation.x = -0.25 * hop;
      want.footR.set(-0.16, 0.07 + 0.22 * hop, -0.26);
      want.footL.set(0.16, 0.07 + 0.3 * hop, 0.24);
      want.hand.set(-0.5, 0.18, 0.1);
      want.lean = 0.3 * hop;
      want.look = 0;
    } else if (p.state === 'hurt') {
      hurtPose(want, p, blow);
      rate = 30;
    } else if (p.state === 'dead') {
      // Jatuh berlutut dulu, baru rebah.
      const kneel = smooth(p.time / 0.45);
      const fall = smooth((p.time - 0.5) / 0.7);
      want.drop = 0.42 * kneel;
      want.footR.set(-0.17, 0.07, -0.42 * kneel);
      want.footL.set(0.17, 0.07, -0.34 * kneel);
      want.hand.set(-0.4, -0.12, 0.25);
      want.aim.set(-0.2, -0.5, 0.84);
      want.off.set(0.4, -0.05, 0.2);
      want.lean = 0.15 * kneel;
      want.nod = 0.6 * kneel;
      want.look = 0;
      tumble.rotation.x = 1.4 * fall;
      tumble.position.y = HIP - 0.34 * fall;
    } else if (watching) {
      // Siaga: waspada ke arah lawan.
      want.look = clamp(bearing, -0.8, 0.8);
      want.angry = 0.35;
    }
    if (p.state === 'idle') gait.settle(want);
    if ((p.state === 'run' || p.state === 'guard') && watching) want.look = clamp(bearing - want.twist, -0.8, 0.8);

    if (p.state !== 'attack') now.spin = Math.atan2(Math.sin(now.spin), Math.cos(now.spin));
    const stepping = p.state === 'idle' || p.state === 'run' || p.state === 'guard' || p.state === 'hurt';
    want.pitchR = Math.max(0, want.footR.y - 0.07) * 1.2;
    want.pitchL = Math.max(0, want.footL.y - 0.07) * 1.2;
    // `jolt`: pose kena langsung kelihatan di jeda hit-stop, tak menunggu waktunya jalan lagi.
    const blend = teleported ? 1 : Math.max(jolt, 1 - Math.exp(-dt * rate));
    chasePose(now, want, blend);
    if (stepping) gait.feet(now, want, p, dt);
    else gait.release();
    recoil *= Math.exp(-dt * 5.5);
    parried *= Math.exp(-dt * 7);
    apply(p);
    root.updateMatrixWorld(true);
    cloth.update(jolt ? Math.max(dt, 1 / 60) : dt, clock, teleported);
    jolt = 0;
  }

  function apply(p: Player) {
    const calm = p.state === 'idle' ? 1 : p.state === 'guard' ? 0.4 : 0;
    const breath = Math.sin(clock * 2.3) * calm;
    const { drop, twist, lean, roll, tip, shiftX, shiftZ } = now;
    const hipYaw = twist * 0.35 + now.swivel + now.hips;
    root.rotation.y = p.facing + now.spin;
    body.position.z = now.push;
    hips.position.set(shiftX, HIP - drop, shiftZ);
    hips.rotation.set(0, hipYaw, tip);
    chest.position.set(shiftX, HIP + 0.04 - drop + breath * 0.007, shiftZ + lean * 0.05);
    chest.rotation.set(lean, twist, roll + now.bend);
    chest.scale.z = 1 + breath * 0.02;

    neck.rotation.set(now.nod - lean * 0.6, now.look, now.cock - roll * 0.5);
    face.head.rotation.z = Math.sin(clock * 0.7) * 0.03 * calm;
    face.head.rotation.x = breath * 0.015;

    // Bara di celah helm: menyala saat bertarung, padam saat tumbang.
    const heat = p.state === 'dead' ? 1 - clamp01(p.time / 1.2) : 0.45 + now.angry * 0.55 + Math.sin(clock * 5.3) * 0.05;
    const [r, g, b] = m.eyeGlow;
    m.eye.color.setRGB(r * heat, g * heat, b * heat);

    const { shoulder, target, pole, up, hip } = scratch;
    for (const arm of arms) {
      const { side } = arm;
      shoulder.set(side * 0.245, 0.44, 0);
      pole.set(side * 0.8, -0.5, -0.45);
      target.copy(side < 0 ? now.hand : now.off);
      target.y += breath * 0.006;
      arm.hand.position.copy(solve(arm.upper, arm.lower, shoulder, target, pole, 0.28, 0.27));
      if (side < 0) orient(sword, now.aim, now.flat);
      else {
        arm.hand.quaternion.copy(arm.lower.quaternion);
        shield.position.copy(arm.hand.position).addScaledVector(now.face, 0.085);
        orient(shield, now.face, up);
      }
    }

    for (const leg of legs) {
      const { side } = leg;
      const yaw = side < 0 ? now.yawR : now.yawL;
      const knee = hipYaw * 0.4 + yaw * 0.6;
      hip.set(shiftX + side * 0.105 * Math.cos(hipYaw), HIP - drop + side * 0.105 * Math.sin(tip), shiftZ - side * 0.105 * Math.sin(hipYaw));
      pole.set(Math.sin(knee), 0, Math.cos(knee));
      target.copy(side < 0 ? now.footR : now.footL);
      target.z -= now.push;
      const end = solve(leg.thigh, leg.shin, hip, target, pole, 0.4, 0.4);
      leg.foot.position.copy(end);
      leg.foot.rotation.set(side < 0 ? now.pitchR : now.pitchL, yaw, 0);
    }

    // Ujung tunik terdorong oleh paha.
    const sin = Math.sin(hipYaw);
    const cos = Math.cos(hipYaw);
    const aheadR = (now.footR.x - shiftX) * sin + (now.footR.z - shiftZ) * cos;
    const aheadL = (now.footL.x - shiftX) * sin + (now.footL.z - shiftZ) * cos;
    const front = Math.max(0, aheadR, aheadL);
    const back = Math.max(0, -aheadR, -aheadL);
    for (const { hinge, angle } of flaps) {
      const push = Math.cos(angle) > 0.5 ? front : Math.cos(angle) < -0.5 ? back : 0;
      hinge.rotation.x = -0.08 - push * 1.5 - drop * 1.2;
    }
  }

  /** Kena telak. (dirX, dirZ) = dari penyerang ke pemain, di ruang dunia. */
  function hit(dirX: number, dirZ: number, facing: number, attack: BlowName | null) {
    takeBlow(blow, dirX, dirZ, facing, attack, false);
    jolt = 0.5;
  }

  /** Tertahan perisai; `broken` kalau perisainya jebol. */
  function guardHit(dirX: number, dirZ: number, facing: number, attack: BlowName | null, broken: boolean) {
    takeBlow(blow, dirX, dirZ, facing, attack, broken);
    recoil = 1;
    jolt = 0.4;
  }

  /** Pangkal dan ujung bilah di ruang dunia, buat jejak tebasan. */
  function edge(base: THREE.Vector3, tip: THREE.Vector3) {
    blade.localToWorld(base.set(0, 0, 0.3));
    blade.localToWorld(tip.set(0, 0, 1.05));
  }

  return { root, pose, blade, hit, guardHit, edge, cutting: attacks.live, parry: () => (parried = 1) };
}
