// Gerak Raja Berkuda. Bentuknya di rider-model.ts.
// Kaki kuda memijak di ruang `root`, jadi badannya boleh bergoyang tanpa kakinya ikut terseret.
// Semua pose dikejar halus, dan ga pernah simetris: berat selalu jatuh di satu sisi.
import * as THREE from 'three';
import { batchJoints } from './batch.ts';
import { createFlame } from './fire.ts';
import { orient, solve } from './hero.ts';
import { clamp, clamp01, lerp, smooth, vec } from './hero-math.ts';
import type { BlowName } from './hero-motion.ts';
import { FORE, HIND, TORSO, add, buildHorseHead, buildHorseLeg, buildKing, buildKingSword, buildSaddle, joint, patches, riderPalette } from './rider-model.ts';
import type { Crest } from './rider-model.ts';
import { between, createTube, dye } from './tube.ts';
import type { Slice } from './tube.ts';
import { RIDER } from '../sim/tuning.ts';
import type { CutName, Player, Point, Tuning } from '../sim/types.ts';

const HEIGHT = 0.93;
const NECK = 0.74;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// Arah pedang: [putar (+ = ke kiri), turun (+ = ke bawah)], dari ancang-ancang ke ujung ayunan.
type Aim = [turn: number, down: number];
const ARCS: Record<CutName, [Aim, Aim]> = {
  left: [[-2.2, -0.15], [1.5, 0.3]], right: [[1.7, -0.2], [-1.9, 0.3]],
  downLeft: [[-1.5, -1.1], [1.2, 0.75]], downRight: [[1.5, -1.1], [-1.5, 0.75]],
  upLeft: [[-1.7, 0.8], [1.1, -1.0]], upRight: [[1.4, 0.7], [-1.4, -1.0]],
  down: [[-0.35, -2.2], [0.2, 0.8]], up: [[-0.3, 1.0], [0.1, -1.7]], thrust: [[-0.7, 0.1], [0.05, 0.05]],
  turnLeft: [[-2.7, 0], [2.3, 0.25]], turnRight: [[2.3, 0], [-2.7, 0.25]], cleave: [[-0.5, -2.4], [0.15, 0.85]],
};
const pointAt = (out: THREE.Vector3, turn: number, down: number) =>
  out.set(Math.sin(turn) * Math.cos(down), -Math.sin(down), Math.cos(turn) * Math.cos(down));

// Semua sudut dan geseran yang dikejar halus. Awalan h = kuda, sisanya penunggang.
const REST = {
  hLift: 0, hPitch: 0, hRoll: 0, hBend: 0, hArch: 0, neckUp: 0.92, neckTurn: 0, neckCurve: 0.35, nose: 0.95, jaw: 0, ears: 0,
  seat: 0, tip: 0, lean: 0.04, twist: 0, side: 0, chestLean: 0, chestTwist: 0, chestSide: 0,
  look: 0, nod: 0, tilt: 0, turn: -0.5, down: 0.25, reach: 0.4, offX: 0.17, offY: 0.04, offZ: 0.3, shrug: 0,
};
type Pose = typeof REST;
const KEYS = Object.keys(REST) as (keyof Pose)[];

export function createRider(owner: number, crest: Crest) {
  const m = riderPalette(crest);
  const root = new THREE.Group();
  const body = joint(root, 0, HEIGHT, 0);

  const torso = createTube(30, 20);
  const coat = patches(0.2, (_x, y, z) => (Math.abs(z + 0.5) < 0.2 ? 0.07 : -0.03) - Math.max(0, -y - 0.12) * 0.4);
  const spine = (z: number, bend: number, arch: number) => [bend * z * Math.abs(z), -arch * z * z + arch * 0.15] as const;
  const shapeTorso = (bend: number, arch: number, breath: number) => torso.shape((i, out) => {
    between(TORSO, i / 29, out);
    const [x, y] = spine(out[2], bend, arch);
    out[0] += x;
    out[1] += y;
    const chest = Math.exp(-((out[2] - 0.1) ** 2) * 9);
    out[3] *= 1 + breath * chest;
    out[5] *= 1 + breath * 0.6 * chest;
  });
  shapeTorso(0, 0, 0);
  const hide = add(body, dye(torso.geometry, coat), m.coat);

  const neckTube = createTube(14, 16);
  const neckMesh = add(body, neckTube.geometry, m.coat);
  const { head, jaw, ears } = buildHorseHead(body, m);
  const saddle = buildSaddle(body, m);
  const legs = [[-1, true], [1, true], [-1, false], [1, false]].map(([side, fore]) => ({
    ...buildHorseLeg(root, m, side as number, fore as boolean),
    // Urutan derap: belakang kiri, belakang kanan, depan kiri, depan kanan.
    beat: (fore ? 0.52 : 0) + (side === 1 ? 0 : 0.13),
    air: 0, tuck: vec(), at: vec(side as number * 0.17, 0.125, fore ? 0.43 : -0.56), pitch: 0,
  }));
  const king = buildKing(body, m);
  const { sword, blade } = buildKingSword(king.arms[0].hand, m);
  batchJoints(root, [hide, neckMesh, blade]);

  // --- Surai, kekang, ekor, jubah: bentuknya ditulis ulang tiap frame ---
  const MANE = 30;
  const maneSheets = [-1, 1].map((side) => {
    const geometry = new THREE.PlaneGeometry(1, 1, MANE - 1, 4);
    const mesh = add(body, geometry, m.hair);
    mesh.frustumCulled = false;
    return { side, geometry };
  });
  const reins = [-1, 1].map((side) => {
    const tube = createTube(10, 5);
    const mesh = add(body, tube.geometry, m.dark);
    mesh.frustumCulled = false;
    return { side, tube };
  });
  const dock = createTube(16, 8);
  const tailMesh = add(root, dye(dock.geometry, () => new THREE.Color(0xd6cfbf)), m.coat);
  tailMesh.frustumCulled = false;
  const tailHair = [0, 1, 2].map((i) => ({ flame: createFlame(owner, i * 0.37 + 0.1), i }));
  const bladeFire = [0, 1].map((i) => createFlame(owner, i * 0.5 + 0.7));
  root.add(...tailHair.map(({ flame }) => flame.mesh), ...bladeFire.map(({ mesh }) => mesh));
  // Titik api disimpan di ruang dunia, jadi meshnya ga boleh ikut `root`; shadernya mengabaikan posisinya.
  const LINKS = 8;
  const tail = Array.from({ length: LINKS }, () => ({ now: vec(), was: vec() }));

  const [CU, CV] = [20, 10];
  const capeGeometry = new THREE.PlaneGeometry(1, 1, CU, CV);
  const capeRest = Float32Array.from(capeGeometry.attributes.position.array);
  const cape = add(root, capeGeometry, m.cape);
  cape.frustumCulled = false;

  const now: Pose = { ...REST };
  const want: Pose = { ...REST };
  let clock = 0;
  let stride = 0;
  let flinch = 0;
  let parried = 0;
  let cutting = false;
  let heat = 0;
  let yawWas = 0;
  let spin = 0;
  const last = { x: 0, z: 0 };
  /** Kecepatan dan percepatan halus di ruang badan: x = kiri, z = depan. */
  const pace = { x: 0, z: 0 };
  const push = { x: 0, z: 0 };
  const flow = vec(0, 0.3, -1);
  const away = { x: 0, z: 0 };
  const poll = vec();
  const base = vec();
  const mid = vec();
  const tailTip = vec();
  const t0 = vec(), t1 = vec(), t2 = vec(), t3 = vec();
  const pole = vec();
  const aim = vec(0, 0, 1);
  const flat = vec(0, 1, 0);
  const wantFlat = vec(0, 1, 0);

  /** Kuda berdiri di dua kaki belakang; `k` 0 sampai 1. */
  function rear(k: number, paw: number) {
    want.hPitch = -0.95 * k;
    want.neckUp = 0.92 + 0.35 * k;
    want.neckCurve = 0.35 + 0.5 * k;
    want.nose = 0.95 + 0.25 * k;
    want.jaw = 0.35 * k;
    want.hArch = 0.12 * k;
    for (const leg of legs) if (leg.fore) {
      leg.air = k;
      const kick = Math.sin(paw * 9 + leg.side * 1.3);
      leg.tuck.set(leg.side * 0.15, -0.36 + 0.14 * kick, 0.72 + 0.12 * kick);
      leg.pitch = 1.3 * k;
    }
  }

  function pose(p: Player, tuning: Tuning, dt: number, foe: Point & { state: string }) {
    clock += dt;
    const dx = p.x - last.x;
    const dz = p.z - last.z;
    const teleported = Math.hypot(dx, dz) > 2;
    last.x = p.x;
    last.z = p.z;
    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    if (dt > 0) {
      const ease = 1 - Math.exp(-dt * 9);
      const vx = teleported ? 0 : (dx * cos - dz * sin) / dt;
      const vz = teleported ? 0 : (dx * sin + dz * cos) / dt;
      push.x += ((vx - pace.x) * 2 - push.x) * ease;
      push.z += ((vz - pace.z) * 2 - push.z) * ease;
      pace.x += (vx - pace.x) * ease;
      pace.z += (vz - pace.z) * ease;
      spin += (clamp(wrap(p.facing - yawWas) / dt, -6, 6) - spin) * ease;
    }
    yawWas = p.facing;
    flinch *= Math.exp(-dt * 6);
    parried *= Math.exp(-dt * 6);
    root.position.set(p.x, 0, p.z);
    root.rotation.y = p.facing;

    const speed = Math.hypot(pace.x, pace.z);
    const turning = Math.min(1.6, Math.abs(spin) * 0.5);
    const going = p.state === 'dead' ? 0 : clamp01((speed + turning - 0.25) / 1.2);
    const gallop = clamp01((speed - 1.5) / 4);
    const cadence = lerp(1.25, 2.35, gallop);
    stride += dt * cadence * (going > 0.02 ? 1 : 0);
    const swing = stride * Math.PI * 2;

    Object.assign(want, REST);
    wantFlat.set(0.25, 1, 0);
    let rate = 11;
    let heatWant = 0;
    cutting = false;
    for (const leg of legs) {
      leg.air = 0;
      leg.pitch = 0;
    }

    // --- Dasar: siaga dengan berat di satu kaki, atau berlari ---
    const calm = 1 - going;
    // Berat berpindah pelan dari pinggul ke pinggul, bukan bolak-balik terus.
    const weight = Math.tanh(Math.sin(clock * 0.55) * 3);
    const breath = Math.sin(clock * 1.9);
    const angle = wrap(Math.atan2(foe.x - p.x, foe.z - p.z) - p.facing);
    const glance = clamp(angle, -0.8, 0.8);
    want.hRoll = -0.05 * weight * calm - clamp(pace.x * 0.02 + spin * 0.035, -0.16, 0.16);
    want.hBend = 0.1 * weight * calm + clamp(spin * 0.06, -0.2, 0.2);
    want.hPitch = clamp(-push.z * 0.018, -0.14, 0.14) + Math.sin(swing + 0.6) * 0.085 * gallop;
    want.hLift = Math.sin(swing) * 0.055 * gallop + Math.abs(Math.sin(swing)) * 0.018 * going - 0.012 * calm;
    want.hArch = Math.sin(swing + 1.2) * 0.1 * gallop;
    want.neckUp = lerp(0.98, 0.62, gallop) - Math.sin(swing + 0.3) * 0.13 * gallop + Math.sin(clock * 0.8) * 0.05 * calm;
    want.neckTurn = glance * 0.5 + 0.2 * Math.sin(clock * 0.43 + 1) * calm + clamp(spin * 0.1, -0.35, 0.35);
    want.neckCurve = lerp(0.5, 0.12, gallop);
    want.nose = lerp(1.02, 0.62, gallop) + Math.max(0, Math.sin(clock * 0.9) - 0.9) * 4 * calm;
    want.ears = gallop * 0.8;
    // Raja: pinggul miring ke satu sisi, bahu ke sisi lain, kepala menyusul miring.
    want.seat = gallop * (0.05 + 0.035 * Math.sin(swing + 2.4)) + breath * 0.004;
    want.tip = (0.11 + 0.05 * weight) * calm;
    want.side = (-0.13 - 0.05 * weight) * calm;
    want.chestSide = (-0.1 - 0.03 * weight) * calm + clamp(pace.x * 0.03, -0.15, 0.15);
    want.lean = lerp(-0.07, 0.3, gallop) + clamp(push.z * 0.02, -0.15, 0.2) - want.hPitch * 0.7;
    want.chestLean = lerp(0.1, 0.14, gallop) + breath * 0.015;
    want.twist = lerp(-0.16, 0, gallop);
    want.chestTwist = lerp(-0.26, -0.1, gallop) + glance * 0.25;
    want.look = glance * 0.6 - want.chestTwist - want.twist;
    want.nod = lerp(0.05, -0.28, gallop) + Math.sin(clock * 0.7) * 0.03;
    want.tilt = lerp(0.17, 0.04, gallop) + Math.sin(clock * 0.37) * 0.04;
    want.shrug = breath * 0.008;
    // Pedang: teracung santai saat diam, terseret rendah di belakang saat berlari.
    want.turn = lerp(-0.34, -2.1, gallop) + Math.sin(clock * 0.9) * 0.04;
    want.down = lerp(0.12, 0.42, gallop) + Math.sin(swing + 1) * 0.07 * gallop + breath * 0.02;
    want.reach = 0.43;

    if (p.state === 'attack') {
      const move = tuning[p.move];
      const wind = smooth(p.time / move.activeStart);
      const cut = clamp01((p.time - move.activeStart + 0.05) / (move.activeEnd - move.activeStart + 0.1));
      const k = 1 - (1 - cut) ** 2.2;
      const back = smooth((p.time - move.activeEnd - 0.1) / Math.max(0.1, move.duration - move.activeEnd - 0.1));
      const [from, to] = ARCS[p.cut];
      const turn = lerp(lerp(want.turn, from[0], wind), to[0], k);
      const down = lerp(lerp(want.down, from[1], wind), to[1], k);
      const arc = Math.sign(to[0] - from[0]) || 1;
      want.turn = lerp(turn, want.turn, back);
      want.down = lerp(down, want.down, back);
      want.reach = lerp(0.36, 0.53, k) * (1 - back) + 0.43 * back;
      // Pinggul memutar dulu, dada menyusul, pedang terakhir.
      const coil = lerp(-0.4 * wind, 0.5, smooth(cut * 1.3)) * arc * (1 - back);
      want.twist = coil * 0.7;
      want.chestTwist = coil;
      want.look = -coil * 1.4 + glance * 0.5;
      want.lean = lerp(-0.16 * wind, 0.3, k) * (1 - back);
      want.chestLean = lerp(-0.12 * wind, 0.3 + Math.max(0, to[1]) * 0.2, k) * (1 - back);
      want.side = -arc * lerp(0.2 * wind, -0.24, k) * (1 - back);
      want.chestSide = -arc * lerp(0.14 * wind, -0.16, k) * (1 - back);
      want.seat = 0.08 * wind * (1 - back);
      want.hBend = -coil * 0.16;
      want.neckTurn = -coil * 0.5;
      want.hRoll = coil * 0.1;
      want.offX = 0.3;
      want.offY = 0.12 * wind;
      want.offZ = 0.12;
      if (p.cut === 'thrust') want.reach = lerp(0.2, 0.56, k) * (1 - back) + 0.43 * back;
      if (p.move === 'heavy') {
        rear(0.6 * wind * (1 - smooth(cut * 1.5)), p.time);
        heatWant = 0.35 * wind * (1 - back);
      }
      pointAt(t0, from[0], from[1]);
      pointAt(t1, to[0], to[1]);
      wantFlat.subVectors(t1, t0).normalize();
      cutting = p.time > move.activeStart - 0.04 && p.time < move.activeEnd + 0.06;
      rate = 34;
    } else if (p.state === 'cast') {
      const { release, duration } = RIDER.skills[p.skill];
      const k = smooth(p.time / (release * 0.75));
      const hit = smooth((p.time - release + 0.07) / 0.13);
      const back = smooth((p.time - release - 0.15) / (duration - release - 0.15));
      rate = 24;
      if (p.skill === 0) {
        // Api ditarik rendah dari belakang kanan, lalu disapu naik ke kiri depan.
        rear(0.45 * k * (1 - hit), p.time);
        want.turn = lerp(lerp(-0.4, -2.75, k), 0.95, hit);
        want.down = lerp(lerp(0.1, 0.55, k), -0.08, hit);
        want.reach = 0.54;
        want.twist = lerp(-0.5 * k, 0.45, hit) * (1 - back);
        want.chestTwist = lerp(-0.7 * k, 0.6, hit) * (1 - back);
        want.look = lerp(1.0 * k, -0.8, hit) * (1 - back);
        want.side = lerp(-0.3 * k, 0.25, hit) * (1 - back);
        want.chestSide = lerp(-0.22 * k, 0.2, hit) * (1 - back);
        want.lean = lerp(0.1 * k, 0.34, hit) * (1 - back);
        want.hBend = lerp(0.24 * k, -0.2, hit) * (1 - back);
        want.neckTurn = lerp(0.3 * k, -0.3, hit);
        want.offX = 0.34;
        want.offZ = -0.05;
        wantFlat.set(0.85, 0.5, 0);
        heatWant = 1 - back;
      } else if (p.skill === 1) {
        // Tantangan: pedang tegak ke langit, lalu diacungkan lurus ke lawan.
        want.turn = lerp(-0.2, glance * 0.8, hit);
        want.down = lerp(-1.5 * k, 0.02, hit);
        want.reach = lerp(0.5, 0.56, hit);
        want.lean = lerp(-0.22 * k, 0.24, hit) * (1 - back * 0.6);
        want.chestLean = lerp(-0.2 * k, 0.16, hit);
        want.side = lerp(0.14 * k, -0.14, hit);
        want.chestTwist = lerp(0.3 * k, 0.5, hit);
        want.look = lerp(-0.2, -0.45, hit);
        want.nod = lerp(-0.35 * k, 0.1, hit);
        want.tilt = lerp(0.2, -0.15, hit);
        want.seat = 0.1 * k;
        want.offX = 0.36;
        want.offY = lerp(0.04, -0.08, k);
        want.offZ = -0.12 * k;
        want.neckCurve = 0.75;
        want.nose = 1.3;
        // Satu kaki depan mengais tanah.
        const paw = legs[0];
        paw.air = k * (1 - hit);
        paw.tuck.set(-0.16, -0.42, 0.66 + 0.1 * Math.sin(p.time * 16));
        paw.pitch = 1.1 * paw.air;
        heatWant = 0.7 * (1 - back);
      } else {
        // Ultimate: kuda meringkik di dua kaki, raja condong melawan, lalu semuanya menghantam tanah.
        rear(1.08 * k * (1 - hit), p.time);
        want.turn = lerp(lerp(-0.4, -0.15, k), 0.1, hit);
        want.down = lerp(-1.75 * k, 0.85, hit);
        want.reach = 0.55;
        want.lean = lerp(0.62 * k, 0.45, hit) * (1 - back);
        want.chestLean = lerp(-0.25 * k, 0.4, hit) * (1 - back);
        want.chestTwist = lerp(0.35 * k, -0.2, hit);
        want.side = lerp(0.18 * k, -0.1, hit);
        want.nod = lerp(-0.4 * k, 0.15, hit);
        want.look = -0.2;
        want.tilt = 0.2;
        want.seat = 0.14 * k;
        want.offX = 0.25;
        want.offY = 0.14;
        want.offZ = 0.32;
        wantFlat.set(0, 0.2, 1);
        heatWant = 1 - back;
      }
      cutting = p.skill !== 1 && hit > 0 && hit < 1;
    } else if (p.state === 'roll' || p.state === 'backstep') {
      const leap = p.state === 'roll';
      const k = clamp01(p.time / (leap ? tuning.roll.duration : tuning.backstep.duration) / 0.88);
      const hop = Math.sin(Math.PI * k);
      want.hLift = hop * (leap ? 0.62 : 0.28);
      want.hPitch = (leap ? -0.42 : -0.25) * Math.cos(Math.PI * k * 0.95) * (0.35 + hop * 0.65);
      want.hArch = 0.16 * hop;
      want.neckUp = lerp(0.95, 0.5, hop);
      want.neckCurve = 0.05;
      want.nose = 0.5;
      want.ears = 1;
      // Lompat rintangan: raja berdiri di sanggurdi dan rebah ke surai.
      want.seat = 0.14 * hop;
      want.lean = 0.5 * hop;
      want.chestLean = 0.25 * hop;
      want.nod = -0.5 * hop;
      want.turn = -2.3;
      want.down = 0.15;
      want.offY = 0.1;
      want.offZ = 0.42;
      for (const leg of legs) {
        leg.air = smooth(hop * 1.8);
        const gather = Math.sin(Math.PI * clamp01(k * 1.25 - (leg.fore ? 0 : 0.2)));
        if (leg.fore) leg.tuck.set(leg.side * 0.15, -0.66 + 0.34 * gather, 0.5 + 0.3 * gather);
        else leg.tuck.set(leg.side * 0.17, -0.68 + 0.12 * gather, -0.62 - 0.42 * (1 - k) * hop);
        leg.pitch = (leg.fore ? 1.2 : 0.8) * leg.air;
      }
      rate = 22;
    } else if (p.state === 'guard') {
      want.turn = 1.25 - parried * 2.4;
      want.down = -0.65 + parried * 0.2;
      want.reach = 0.47;
      want.chestTwist = -0.35 + parried * 0.7;
      want.twist = -0.12;
      want.look = 0.45;
      want.nod = 0.16;
      want.lean = 0.16 - flinch * 0.3;
      want.side = 0.1;
      want.offX = 0.06;
      want.offY = 0.2;
      want.offZ = 0.34;
      want.neckUp = 0.85;
      want.neckCurve = 0.8;
      want.nose = 1.4;
      want.ears = 1;
      wantFlat.set(0, 0.3, 1);
      rate = 24;
    } else if (p.state === 'hurt') {
      const k = 1 - smooth(p.time / p.stun);
      want.lean = (away.z * 0.6 - 0.1) * k;
      want.chestLean = away.z * 0.45 * k;
      want.side = -away.x * 0.5 * k;
      want.chestSide = -away.x * 0.35 * k;
      want.chestTwist = 0.5 * k;
      want.nod = -away.z * 0.6 * k;
      want.tilt = away.x * 0.4 * k;
      want.turn = -1.6;
      want.down = 0.7 * k;
      want.offX = 0.45;
      want.offY = 0.2 * k;
      want.hPitch = -0.16 * k;
      want.hRoll = -away.x * 0.14 * k;
      want.hBend = -away.x * 0.25 * k;
      want.neckUp = 1.25;
      want.neckTurn = away.x * 0.6 * k;
      want.nose = 0.4;
      want.jaw = 0.4 * k;
      want.ears = 1;
      rate = 24;
    } else if (p.state === 'dead') {
      // Lutut depan menyerah, lalu kuda rebah ke samping dan raja terkulai di lehernya.
      const kneel = smooth(p.time / 0.5);
      const fall = smooth((p.time - 0.35) / 0.8);
      want.hPitch = 0.34 * kneel * (1 - fall);
      want.hLift = -0.26 * kneel - 0.36 * fall;
      want.hRoll = 1.38 * fall;
      want.neckUp = lerp(0.6, -0.1, fall);
      want.neckCurve = 0.1;
      want.neckTurn = -0.3;
      want.nose = 0.3;
      want.jaw = 0.25 * fall;
      want.lean = 0.5 * kneel;
      want.chestLean = 0.5 * kneel;
      want.nod = 0.6 * kneel;
      want.side = -0.3 * fall;
      want.turn = -1.3;
      want.down = 1.0;
      want.offY = -0.15;
      want.offX = 0.3;
      for (const leg of legs) {
        leg.air = Math.max(fall, leg.fore ? kneel : 0);
        leg.tuck.set(leg.side * 0.13, leg.fore ? -0.5 : -0.58, leg.fore ? lerp(0.25, 0.62, fall) : -0.72);
        leg.pitch = 0.9 * leg.air;
      }
      rate = 13;
    }

    const blend = teleported ? 1 : 1 - Math.exp(-dt * rate);
    for (const key of KEYS) now[key] += (want[key] - now[key]) * blend;
    flat.lerp(wantFlat, blend).normalize();
    heat += (heatWant - heat) * (1 - Math.exp(-dt * 10));
    placeHorse(p, dt, going, gallop, calm, weight, breath, teleported);
    placeKing(p);
    root.updateMatrixWorld(true);
    placeCloth(dt, gallop, teleported);
  }

  function placeHorse(p: Player, dt: number, going: number, gallop: number, calm: number, weight: number, breath: number, teleported: boolean) {
    // Saat berdiri, porosnya di kaki belakang: pantat turun, dada naik.
    const up = Math.max(0, -now.hPitch);
    body.position.set(0, HEIGHT + now.hLift + Math.sin(up) * 0.5 - up * 0.1, -0.5 * (1 - Math.cos(up)) - up * 0.06);
    body.rotation.set(now.hPitch, 0, now.hRoll, 'YXZ');
    body.updateMatrix();
    shapeTorso(now.hBend, now.hArch, breath * 0.02 + gallop * Math.sin(clock * 12) * 0.02);

    // Kaki: menapak di tanah, mengayun sesuai irama, atau terlipat di udara.
    const [fast, duty] = [lerp(1.25, 2.35, gallop), lerp(0.6, 0.34, gallop)];
    const span = duty / fast;
    for (const leg of legs) {
      const homeZ = leg.fore ? 0.43 : -0.55;
      const u = (((stride + leg.beat) % 1) + 1) % 1;
      const stance = u < duty;
      const k = stance ? u / duty : (u - duty) / (1 - duty);
      const along = stance ? 0.5 - k : smooth(k) - 0.5;
      const lift = stance ? 0 : Math.sin(Math.PI * k) * lerp(0.1, 0.3, gallop);
      // Kaki belakang yang tak menahan berat ditekuk, cuma ujung kukunya menyentuh tanah.
      const restful = leg.fore ? 0 : clamp01(weight * leg.side) * calm;
      // Kaki depan satu agak maju, satu agak mundur.
      const stagger = (leg.fore ? leg.side * 0.07 : leg.side * -0.05) * calm;
      t0.set(
        leg.side * 0.165 + pace.x * span * along * going,
        0.125 + lift * going + restful * 0.05,
        homeZ + stagger + restful * 0.13 + clamp(pace.z * span, -1.0, 1.0) * along * going,
      );
      const bent = lerp((stance ? Math.max(0, k - 0.75) * 1.6 : Math.sin(Math.PI * k) * 1.25) * going + restful * 0.75, leg.pitch, leg.air);
      if (leg.air > 0) t0.lerp(t1.copy(leg.tuck).applyMatrix4(body.matrix), leg.air);
      t0.y = Math.max(0.1, t0.y);
      leg.at.lerp(t0, teleported || dt === 0 ? 1 : 1 - Math.exp(-dt * (going > 0.3 ? 40 : 14)));
      const [sx, sy] = spine(leg.fore ? 0.42 : -0.5, now.hBend, now.hArch);
      t1.set(leg.side * (leg.fore ? 0.125 : 0.135) + sx, (leg.fore ? -0.02 : 0.03) + sy, leg.fore ? 0.42 : -0.5).applyMatrix4(body.matrix);
      pole.set(leg.side * 0.1, 0, leg.fore ? 1 : -1).transformDirection(body.matrix);
      const [a, b] = leg.fore ? FORE : HIND;
      leg.foot.position.copy(solve(leg.upper, leg.lower, t1, leg.at, pole, a, b));
      leg.foot.rotation.x += (bent + (p.state === 'dead' ? 0.4 : 0) - leg.foot.rotation.x) * (dt > 0 ? 1 - Math.exp(-dt * 25) : 1);
    }

    // Leher: lengkung dari bahu ke ubun-ubun.
    const [bx, by] = spine(0.56, now.hBend, now.hArch);
    base.set(bx, 0.1 + by, 0.5);
    const turn = now.neckTurn;
    const low = now.neckUp + now.neckCurve;
    pointAt(mid, turn * 0.35, -low).multiplyScalar(NECK * 0.5).add(base);
    pointAt(poll, turn, -(now.neckUp - now.neckCurve * 0.7)).multiplyScalar(NECK * 0.5).add(mid);
    const curve = (s: number, out: THREE.Vector3) => out.copy(base).multiplyScalar((1 - s) ** 2).addScaledVector(mid, 2 * s * (1 - s)).addScaledVector(poll, s * s);
    neckTube.shape((i, out) => {
      const s = i / 13;
      curve(s * 1.04 - 0.02, t0);
      out[0] = t0.x;
      out[1] = t0.y;
      out[2] = t0.z;
      out[3] = lerp(0.165, 0.078, s ** 0.75);
      out[4] = lerp(0.2, 0.095, s ** 0.8);
      out[5] = lerp(0.25, 0.1, s ** 0.7);
    });
    if (!neckTube.geometry.attributes.color) dye(neckTube.geometry, patches(0.9, (_x, y) => (y > 0.45 ? 0.08 : -0.05)));
    head.position.copy(poll).add(t0.set(Math.sin(turn) * 0.05, 0.0, Math.cos(turn) * 0.05));
    head.rotation.set(now.nose - 0.25 + Math.sin(clock * 1.3) * 0.02, turn * 1.25, turn * -0.25 + Math.sin(clock * 0.6) * 0.05, 'YXZ');
    jaw.rotation.x = now.jaw + Math.max(0, Math.sin(clock * 0.8 + 2) - 0.93) * 2;
    ears.forEach((ear, i) => {
      const flick = Math.max(0, Math.sin(clock * (1.1 + i * 0.4) + i * 2) - 0.92) * 9;
      ear.rotation.set(-0.15 - now.ears * 0.9, (i ? 1 : -1) * (0.25 + flick), (i ? -1 : 1) * 0.28);
    });
    const [qx, qy] = spine(-0.08, now.hBend, now.hArch);
    saddle.position.set(qx, 0.245 + qy, -0.08);

    // Surai: dua lapis helai bergerigi, tertiup ke belakang dan ke samping.
    const sway = clamp(-pace.x * 0.06 - spin * 0.06, -0.5, 0.5);
    for (const { side, geometry } of maneSheets) {
      const { position } = geometry.attributes;
      for (let i = 0; i < MANE; i++) {
        const s = 0.04 + (i / (MANE - 1)) * 0.98;
        curve(s, t0);
        curve(Math.min(1.05, s + 0.03), t1).sub(t0).normalize();
        t2.set(1, 0, 0).applyAxisAngle(t3.set(0, 1, 0), turn * s);
        t3.crossVectors(t1, t2); // arah ubun-ubun
        const crest = lerp(0.2, 0.095, s ** 0.8) * 0.93;
        const long = (0.19 + 0.09 * Math.sin(i * 2.4 + side)) * (i % 2 ? 0.62 : 1) * lerp(0.9, 1.1, s);
        for (let j = 0; j < 5; j++) {
          const k = j / 4;
          const wave = Math.sin(clock * (2.2 + gallop * 7) - k * 2.6 + i * 0.45 + side) * (0.02 + 0.05 * gallop) * k;
          const droop = k * k * (1 - gallop * 0.75);
          const at = j * MANE + i;
          const out = (side * (0.03 + 0.13 * droop) + sway * 0.25 * k) + wave;
          const rise = crest + long * (k * 0.75 - droop * 0.62);
          const trail = -long * k * (0.35 + gallop * 0.75);
          position.setXYZ(at, t0.x + t2.x * out + t3.x * rise + t1.x * trail, t0.y + t2.y * out + t3.y * rise + t1.y * trail, t0.z + t2.z * out + t3.z * rise + t1.z * trail);
        }
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    }
  }

  function placeKing(p: Player) {
    const { pelvis, skirts, waist, chest, arms, legs: thighs, neck, head: face, locks } = king;
    const [sx, sy] = spine(-0.08, now.hBend, now.hArch);
    pelvis.position.set(sx + now.tip * 0.22, 0.4 + sy + now.seat, -0.09 + now.lean * 0.05);
    pelvis.rotation.set(now.lean * 0.45, now.twist * 0.5, now.tip, 'YXZ');
    waist.rotation.set(now.lean * 0.55, now.twist * 0.5, now.side - now.tip, 'YXZ');
    chest.rotation.set(now.chestLean, now.chestTwist, now.chestSide, 'YXZ');
    chest.scale.set(1, 1, 1 + Math.sin(clock * 1.9) * 0.018);
    neck.rotation.set(now.nod * 0.45 - now.lean * 0.3, now.look * 0.45, now.tilt * 0.4, 'YXZ');
    face.rotation.set(now.nod * 0.55 - now.chestLean * 0.5, now.look * 0.55, now.tilt * 0.6, 'YXZ');
    const gust = clamp01(-flow.z) * 0.5;
    skirts.forEach((skirt, i) => skirt.rotation.set(0.15 + gust * 0.9 + Math.sin(clock * 3 + i) * 0.04, 0, (i ? 1 : -1) * (0.05 + gust * 0.1 + Math.sin(clock * 2.3 + i * 2) * 0.03)));
    locks.forEach((lock, i) => lock.rotation.set(-0.1 - gust * 1.2 + Math.sin(clock * 3.1 + i * 1.7) * 0.1, 0, Math.sin(clock * 2.4 + i) * 0.12));

    pelvis.updateMatrix();
    for (const { side, thigh, shin, boot } of thighs) {
      t0.set(side * 0.1, -0.01, 0.02).applyMatrix4(pelvis.matrix);
      // Kaki kiri agak ke depan, kanan agak ke belakang.
      t1.set(side * 0.36, -0.28 - side * 0.025, 0.1 + side * 0.07 + now.seat * -0.4);
      pole.set(side * 0.55, 0.25, 1);
      boot.position.copy(solve(thigh, shin, t0, t1, pole, 0.4, 0.4));
      boot.rotation.set(-0.14 + now.seat, side * (0.32 + side * 0.08), 0, 'YXZ');
    }

    pointAt(aim, now.turn, now.down);
    for (const { side, upper, lower, hand, guard } of arms) {
      t0.set(side * 0.205, 0.29 + now.shrug, 0);
      if (side < 0) {
        t1.copy(t0).addScaledVector(aim, now.reach);
        t1.x += 0.03;
        pole.set(-0.7, -0.75, -0.35);
      } else {
        t1.set(now.offX, now.offY, now.offZ);
        pole.set(0.9, -0.4, -0.5);
      }
      hand.position.copy(solve(upper, lower, t0, t1, pole, 0.28, 0.27));
      if (side > 0) hand.quaternion.copy(lower.quaternion);
      // Pelindung bahu ikut terangkat bersama lengan.
      guard.rotation.set(0, 0, side * clamp((hand.position.y - 0.1) * 0.7, -0.15, 0.55));
      guard.position.y = 0.3 + now.shrug + clamp((hand.position.y - 0.25) * 0.08, 0, 0.04);
    }
    // Ujung pedang mendahului tangan saat ayunannya kencang.
    orient(arms[0].hand, aim, flat);

    const alive = p.state === 'dead' ? 1 - clamp01(p.time / 1.1) : 1;
    const [r, g, b] = m.eyeGlow;
    m.eye.color.setRGB(r, g, b).multiplyScalar(alive * (0.8 + heat * 0.9 + Math.sin(clock * 6) * 0.06));
    m.ember.emissiveIntensity = alive * (0.9 + heat * 5 + Math.sin(clock * 9) * 0.15);
  }

  function placeCloth(dt: number, gallop: number, teleported: boolean) {
    // Kekang melengkung dari gigi kuda ke tangan kiri.
    head.updateMatrix();
    king.pelvis.updateMatrix();
    king.arms[1].hand.getWorldPosition(t2);
    body.worldToLocal(t2);
    for (const { side, tube } of reins) {
      t0.set(side * 0.064, -0.05, 0.4).applyMatrix4(head.matrix);
      tube.shape((i, out) => {
        const k = i / 9;
        const sag = Math.sin(Math.PI * k) * (0.12 + Math.sin(clock * 4) * 0.01);
        out[0] = lerp(t0.x, t2.x, k) + side * Math.sin(Math.PI * k) * 0.13;
        out[1] = lerp(t0.y, t2.y, k) - sag;
        out[2] = lerp(t0.z, t2.z, k);
        out[3] = out[4] = out[5] = 0.0085;
      });
    }

    // Ekor: rantai titik di ruang dunia, jadi tertinggal dan mengibas sendiri.
    t0.set(0, 0.17, -0.74).applyMatrix4(body.matrixWorld);
    t1.set(0, 0.25, -1).transformDirection(body.matrixWorld);
    const LINK = 0.115;
    if (teleported || tail[0].now.lengthSq() === 0) {
      tail.forEach(({ now: at, was }, i) => was.copy(at.copy(t0).addScaledVector(t1, i * LINK)));
    }
    const h = Math.min(dt, 1 / 30);
    t2.set(1, 0, 0).transformDirection(body.matrixWorld);
    tail.forEach((link, i) => {
      if (!i || h === 0) return;
      t3.subVectors(link.now, link.was).multiplyScalar(Math.exp(-h * 4));
      link.was.copy(link.now);
      link.now.add(t3);
      link.now.y -= 2.6 * h * h * i;
      link.now.addScaledVector(t2, Math.sin(clock * 2.1 - i * 0.5) * 4.5 * h * h);
      if (i < 4) link.now.addScaledVector(t1, 26 * h * h * (4 - i));
    });
    tail[0].now.copy(t0);
    for (let n = 0; n < 3; n++) for (let i = 1; i < LINKS; i++) {
      t3.subVectors(tail[i].now, tail[i - 1].now);
      tail[i].now.copy(tail[i - 1].now).addScaledVector(t3.normalize(), LINK);
      tail[i].now.y = Math.max(0.2, tail[i].now.y);
    }
    dock.shape((i, out) => {
      const at = (i / 15) * (LINKS - 1);
      const j = Math.min(LINKS - 2, Math.floor(at));
      root.worldToLocal(t3.lerpVectors(tail[j].now, tail[j + 1].now, at - j));
      const thick = lerp(0.05, 0.016, i / 15);
      out[0] = t3.x;
      out[1] = t3.y;
      out[2] = t3.z;
      out[3] = out[4] = out[5] = thick;
    });
    tailTip.copy(tail[LINKS - 1].now);
    for (const { flame, i } of tailHair) {
      const size = [1, 0.7, 0.45][i];
      flame.from.copy(tailTip).addScaledVector(t3.subVectors(tailTip, tail[LINKS - 2].now), -1.2);
      flame.from.y -= 0.05;
      // Api naik ke atas, tapi tertiup ke belakang saat berlari.
      t3.set(-Math.sin(root.rotation.y), 0, -Math.cos(root.rotation.y));
      flame.to.copy(tailTip).addScaledVector(t3, (0.12 + gallop * 0.55) * size);
      flame.to.y += (0.78 - gallop * 0.34) * size * (1 + Math.sin(clock * 11 + i * 2) * 0.08);
      flame.set(1, [0.36, 0.25, 0.15][i]);
    }
    edge(t0, t1);
    bladeFire.forEach((flame, i) => {
      flame.from.copy(t0);
      flame.to.copy(t1).addScaledVector(t3.subVectors(t1, t0), i ? 0.05 : 0.22);
      flame.to.y += 0.08;
      flame.set(heat, (i ? 0.13 : 0.24) * (0.5 + heat * 0.5));
    });

    // Jubah mengejar arah angin, jadi selalu telat sedikit dari badannya.
    t3.set(0.16 * Math.sin(clock * 0.9) - pace.x * 0.16 - spin * 0.16, 0.34 - now.hPitch * 0.2 + Math.sin(clock * 1.3) * 0.06 - gallop * 0.14, -0.85 - Math.max(0, pace.z) * 0.1);
    t3.y += Math.abs(now.chestTwist) * 0.15 + heat * 0.25;
    flow.lerp(t3.normalize(), teleported ? 1 : 1 - Math.exp(-dt * 4.5));
    chest.copy(king.chest.matrixWorld).premultiply(inverse.copy(root.matrixWorld).invert());
    const { position } = capeGeometry.attributes;
    const LENGTH = 1.5;
    t0.set(0, 0.33, -0.13).applyMatrix4(chest);
    for (let i = 0; i < position.count; i++) {
      const u = capeRest[i * 3] + 0.5;
      const v = capeRest[i * 3 + 1];
      // Mulainya melingkari bahu, lalu melebar jadi lembaran tegak seperti di gambar.
      t1.set(Math.sin(v * 2.9) * -0.2, 0.33 - Math.abs(v) * 0.06, -Math.cos(v * 2.9) * 0.125 - 0.015).applyMatrix4(chest);
      const wind = clock * (3.2 + gallop * 5);
      const wide = v * (0.34 + u * 0.72);
      t2.copy(t0).addScaledVector(flow, u * LENGTH * (1 - Math.abs(v) * 0.12));
      t2.y += wide - u * u * (0.34 - gallop * 0.2) + Math.sin(wind * 0.8 - u * 4.5) * 0.06 * u;
      t2.x += (Math.sin(wind - u * 5.5 + v * 2.2) * 0.15 + Math.sin(v * 13 + u * 3) * 0.045) * u + wide * 0.3;
      t1.lerp(t2, smooth(u * 2.4));
      position.setXYZ(i, t1.x, t1.y, t1.z);
    }
    position.needsUpdate = true;
    capeGeometry.computeVertexNormals();
  }
  const chest = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();

  /** (pushX, pushZ) = dari penyerang ke pemain, di dunia. */
  function hit(pushX: number, pushZ: number, facing: number, _blow: BlowName | null) {
    away.x = pushX * Math.cos(facing) - pushZ * Math.sin(facing);
    away.z = pushX * Math.sin(facing) + pushZ * Math.cos(facing);
    flinch = 1;
  }
  function guardHit(pushX: number, pushZ: number, facing: number, blow: BlowName | null, _broken: boolean) {
    hit(pushX, pushZ, facing, blow);
  }

  /** Pangkal dan ujung bilah di ruang dunia. */
  function edge(from: THREE.Vector3, tip: THREE.Vector3) {
    sword.localToWorld(from.set(0, 0, 0.2));
    sword.localToWorld(tip.set(0, 0, 1.4));
  }

  return { root, pose, hit, guardHit, edge, tailTip, cutting: () => cutting, parry: () => (parried = 1) };
}
