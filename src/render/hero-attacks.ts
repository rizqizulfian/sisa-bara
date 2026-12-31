// Ayunan pedang. Tiap tebasan adalah busur di satu bidang, dihitung di ruang badan
// (x = kiri, y = atas, z = depan), lalu diubah ke ruang dada yang dikejar hero.ts.
import * as THREE from 'three';
import { clamp, clamp01, lerp, outQuad, smooth, vec } from './hero-math.ts';
import type { HeroPose } from './hero-math.ts';
import type { CutName, Player, Tuning } from '../sim/types.ts';

const RAD = Math.PI / 180;
const SHOULDER = vec(-0.245, 0.44, 0);
const TIP = 1.05;
// Bilah melewati depan badan tepat saat jendela kena dibuka.
const LEAD = 0.08;
const SWING = 0.18;
const SCALARS = ['twist', 'lean', 'bend', 'drop', 'hips', 'push'] as const;

type Pair = [number, number];
type Triple = [number, number, number];
type Lean = Record<(typeof SCALARS)[number], number>;
type Stance = Lean & { off: Triple; face: Triple };
interface Spot {
  hand: THREE.Vector3;
  aim: THREE.Vector3;
  flat: THREE.Vector3;
}
/** Sudut `arm`/`blade` (derajat) dan jangkauan, dari ancang-ancang ke ujung ayunan. */
interface Swing {
  arm: Pair;
  blade: Pair;
  reach: Pair;
  wind: Stance;
  hit: Stance;
}
interface Cut extends Swing {
  line: Pair;
  spin?: number;
  // Tusukan: tangan bergerak lurus, bukan di busur.
  from?: Triple;
  to?: Triple;
}
type CutChanges = Partial<Omit<Cut, 'line' | 'wind' | 'hit'>> & { line: Pair; wind?: Partial<Stance>; hit?: Partial<Stance> };

// Tebasan ke kiri melepas putaran badan ke kiri; perisai ditarik ke belakang sebagai imbangan.
const FOREHAND: Swing = {
  arm: [-105, 58], blade: [-128, 98], reach: [0.42, 0.44],
  wind: { twist: -0.62, lean: -0.06, bend: 0, drop: 0.08, hips: -0.12, push: -0.06, off: [0.3, 0.26, 0.3], face: [0.45, 0, 0.9] },
  hit: { twist: 0.62, lean: 0.24, bend: 0, drop: 0.13, hips: 0.22, push: 0.1, off: [0.44, 0.1, -0.14], face: [0.95, 0.1, -0.1] },
};
// Tebasan balik ke kanan: bahu kanan maju dulu, lalu dada membuka.
const BACKHAND: Swing = {
  arm: [-62, 88], blade: [-112, 104], reach: [0.44, 0.47],
  wind: { twist: 0.66, lean: 0.08, bend: 0, drop: 0.12, hips: 0.2, push: -0.04, off: [0.42, 0.02, -0.16], face: [0.95, 0, -0.2] },
  hit: { twist: -0.5, lean: 0.16, bend: 0, drop: 0.1, hips: -0.2, push: 0.1, off: [0.46, 0.2, 0.02], face: [0.9, 0.05, 0.35] },
};
const make = (base: Swing, { wind, hit, ...rest }: CutChanges): Cut => ({ ...base, ...rest, wind: { ...base.wind, ...wind }, hit: { ...base.hit, ...hit } });

// `line` = arah gerak ujung pedang saat lewat depan badan.
const CUTS: Record<CutName, Cut> = {
  left: make(FOREHAND, { line: [1, -0.04] }),
  right: make(BACKHAND, { line: [-1, -0.02] }),
  downLeft: make(FOREHAND, { line: [0.78, -0.62], wind: { bend: -0.12, lean: -0.1 }, hit: { bend: 0.1, lean: 0.34, drop: 0.17 } }),
  upRight: make(BACKHAND, { line: [-0.78, 0.62], wind: { lean: 0.3, drop: 0.2, bend: 0.1 }, hit: { lean: -0.04, drop: 0.03, bend: -0.08 } }),
  upLeft: make(FOREHAND, { line: [0.78, 0.62], blade: [-118, 92], wind: { lean: 0.26, drop: 0.2 }, hit: { lean: -0.04, drop: 0.03 } }),
  downRight: make(BACKHAND, { line: [-0.78, -0.62], wind: { lean: -0.04, drop: 0.05 }, hit: { lean: 0.32, drop: 0.17 } }),
  down: make(FOREHAND, {
    line: [0.24, -1], arm: [-100, 34], blade: [-142, 44], reach: [0.46, 0.5],
    wind: { twist: -0.3, lean: -0.16, drop: 0.02 }, hit: { twist: 0.22, lean: 0.4, drop: 0.18 },
  }),
  up: make(FOREHAND, {
    line: [-0.32, 1], arm: [-50, 62], blade: [-52, 92], reach: [0.4, 0.5],
    wind: { twist: -0.45, lean: 0.3, drop: 0.2, off: [0.44, 0.16, 0.04], face: [0.95, 0, 0.2] }, hit: { twist: 0.25, lean: -0.08, drop: 0.02 },
  }),
  thrust: make(FOREHAND, {
    line: [0, 0], from: [-0.12, -0.16, -0.24], to: [0.04, -0.03, 0.53],
    wind: { twist: -0.62, lean: -0.02, drop: 0.15, push: -0.12 }, hit: { twist: 0.42, lean: 0.36, drop: 0.18, push: 0.16 },
  }),
  turnLeft: make(FOREHAND, { line: [1, -0.06], spin: 1, wind: { drop: 0.15 }, hit: { drop: 0.18 } }),
  turnRight: make(BACKHAND, { line: [-1, -0.06], spin: -1, wind: { drop: 0.15 }, hit: { drop: 0.18 } }),
  // Berat: diangkat jauh ke belakang kepala, lalu dibelah ke bawah.
  cleave: make(FOREHAND, {
    line: [0.12, -1], arm: [-108, 34], blade: [-165, 40], reach: [0.5, 0.5],
    wind: { twist: -0.4, lean: -0.28, drop: 0.03, push: -0.12 }, hit: { twist: 0.25, lean: 0.56, drop: 0.24, push: 0.18 },
  }),
};

// Siaga di akhir ayunan, dari bahu kanan.
const READY = { hand: vec(-0.14, -0.41, 0.13), aim: vec(-0.2, -0.62, 0.76).normalize(), flat: vec(-0.5, 0.8, 0.3).normalize(), twist: -0.12, lean: 0.04, bend: 0, drop: 0.05, hips: 0, push: 0, off: vec(0.35, 0.16, 0.19), face: vec(0.62, 0.05, 0.78) };

const side = vec();
/** Titik di busur ayunan; `arm` dan `blade` 0..1 supaya lengan bisa mendahului bilah. */
function onPath(out: Spot, cut: Cut, arm: number, blade: number) {
  if (cut.from && cut.to) {
    out.hand.set(lerp(cut.from[0], cut.to[0], arm), lerp(cut.from[1], cut.to[1], arm), lerp(cut.from[2], cut.to[2], arm));
    out.aim.set(0.02, 0.02, 1).normalize();
    out.flat.set(1, 0, 0);
    return;
  }
  side.set(cut.line[0], cut.line[1], 0).normalize();
  const h = lerp(cut.arm[0], cut.arm[1], arm) * RAD;
  const b = lerp(cut.blade[0], cut.blade[1], blade) * RAD;
  const reach = lerp(cut.reach[0], cut.reach[1], arm) + 0.08 * Math.sin(Math.PI * clamp01(arm));
  out.hand.copy(side).multiplyScalar(Math.sin(h));
  out.hand.z = Math.cos(h);
  out.hand.multiplyScalar(Math.min(0.53, reach));
  out.aim.copy(side).multiplyScalar(Math.sin(b));
  out.aim.z = Math.cos(b);
  // Pipi bilah menghadap keluar bidang, jadi mata pedangnya yang di depan.
  out.flat.set(-side.y, side.x, 0);
}

/** Pindah antar arah lewat depan badan, ga pernah memotong lewat punggung atau kepala. */
function around(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, k: number, lift: number) {
  const ra = a.length();
  const rb = b.length();
  const yawA = Math.atan2(a.x, a.z);
  const yawB = Math.atan2(b.x, b.z);
  const yaw = lerp(yawA, yawB, k);
  const far = clamp01((Math.abs(yawB - yawA) - 1.4) / 2);
  const pitch = lerp(Math.asin(clamp(a.y / ra, -1, 1)), Math.asin(clamp(b.y / rb, -1, 1)), k) + lift * far * Math.sin(Math.PI * k);
  const r = lerp(ra, rb, k);
  out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(r);
}

const spot = (): Spot => ({ hand: vec(), aim: vec(), flat: vec() });
const before = spot();
const after = spot();
const UP = vec(0, 1, 0);

/** Arah gerak ujung pedang saat kena, di ruang dunia, dihitung dari busurnya sendiri. */
export function cutDirection(out: THREE.Vector3, name: CutName, facing: number) {
  const cut = CUTS[name];
  onPath(before, cut, 0.45, 0.45);
  onPath(after, cut, 0.55, 0.55);
  out.copy(after.hand).addScaledVector(after.aim, TIP).sub(before.hand).addScaledVector(before.aim, -TIP);
  return out.normalize().applyAxisAngle(UP, facing);
}

export function createAttacks() {
  const start = {
    ...spot(), off: vec(), face: vec(), footR: vec(), footL: vec(), spin: 0,
    twist: 0, lean: 0, bend: 0, drop: 0, hips: 0, push: 0,
  };
  const goal = spot();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const mix = vec();
  let last = Infinity;
  let stepR = true;
  let live = false;

  // Ayunan baru berangkat dari pose terakhir, jadi kombo mengalir.
  function begin(now: HeroPose, p: Player, yaw: number) {
    turn.setFromEuler(euler.set(now.lean, now.twist, now.bend));
    start.hand.subVectors(now.hand, SHOULDER).applyQuaternion(turn);
    start.aim.copy(now.aim).normalize().applyQuaternion(turn);
    start.flat.copy(now.flat).normalize().applyQuaternion(turn);
    for (const key of SCALARS) start[key] = now[key];
    start.off.copy(now.off);
    start.face.copy(now.face);
    start.footR.copy(now.footR);
    start.footL.copy(now.footL);
    // Hadap baru dicapai dengan memutar badan, bukan melompat.
    start.spin = Math.atan2(Math.sin(yaw - p.facing), Math.cos(yaw - p.facing));
    stepR = now.footR.z <= now.footL.z;
  }

  function blend(want: Lean, a: Lean, b: Lean, k: number) {
    for (const key of SCALARS) want[key] = lerp(a[key], b[key], k);
  }

  function pose(want: HeroPose, now: HeroPose, p: Player, tuning: Tuning, yaw: number) {
    if (p.time < last) begin(now, p, yaw);
    last = p.time;
    const cut = CUTS[p.cut];
    const { wind, hit } = cut;
    const { activeStart, lungeStart, duration } = tuning[p.move];
    const t = p.time;
    const release = activeStart - LEAD;
    const end = release + SWING;
    const u = (t - release) / SWING;

    if (u < 0) {
      // Ancang-ancang: cepat ke posisi, lalu menahan.
      const k = p.move === 'heavy' ? smooth(t / (release * 0.85)) : outQuad(t / release);
      onPath(goal, cut, 0, 0);
      if (start.flat.dot(goal.flat) < 0) goal.flat.negate();
      around(want.hand, start.hand, goal.hand, k, 0.5);
      around(want.aim, start.aim, goal.aim, k, 0.9);
      want.flat.lerpVectors(start.flat, goal.flat, k);
      blend(want, start, wind, k);
      want.off.copy(start.off).lerp(mix.fromArray(wind.off), k);
      want.face.copy(start.face).lerp(mix.fromArray(wind.face), k);
    } else {
      // Pinggul dulu, lalu dada, lalu lengan, bilah paling akhir.
      const body = smooth(u * 1.3);
      onPath(goal, cut, smooth(u * 1.12), smooth(u));
      if (start.flat.dot(goal.flat) < 0) goal.flat.negate();
      blend(want, wind, hit, body);
      want.off.fromArray(wind.off).lerp(mix.fromArray(hit.off), body);
      want.face.fromArray(wind.face).lerp(mix.fromArray(hit.face), body);
      // Tahan sebentar di ujung ayunan, baru turun ke siaga.
      const k = smooth((t - end - (duration - end) * 0.3) / ((duration - end) * 0.7));
      around(want.hand, goal.hand, READY.hand, k, 0);
      around(want.aim, goal.aim, READY.aim, k, 0);
      want.flat.lerpVectors(goal.flat, READY.flat, k);
      if (k > 0) {
        blend(want, hit, READY, k);
        want.off.lerp(READY.off, k);
        want.face.lerp(READY.face, k);
      }
    }
    want.hips = lerp(want.hips, hit.hips, u < 0 ? smooth((t - release + 0.04) / 0.12) : 0);

    turn.setFromEuler(euler.set(want.lean, want.twist, want.bend)).invert();
    want.hand.applyQuaternion(turn).add(SHOULDER);
    want.aim.applyQuaternion(turn);
    want.flat.applyQuaternion(turn);

    // Kaki belakang melangkah dan mendarat saat pedang kena.
    const land = clamp01((t - lungeStart) / (activeStart - lungeStart));
    const stride = smooth(land);
    const lift = Math.sin(Math.PI * land) * 0.13;
    want.footR.copy(start.footR).lerp(mix.set(-0.18, 0.07, stepR ? 0.36 : -0.3), stride);
    want.footL.copy(start.footL).lerp(mix.set(0.17, 0.07, stepR ? -0.3 : 0.36), stride);
    (stepR ? want.footR : want.footL).y += lift;

    want.spin = start.spin * (1 - smooth(t / release));
    if (cut.spin) {
      const s = clamp01((t - 0.03) / (activeStart + 0.05));
      want.spin += cut.spin * Math.PI * 2 * (1 - (1 - s) ** 1.7);
    }
    live = u > (cut.spin ? -0.7 : 0.08) && t < end + 0.03;
    // Mata tetap ke lawan walau dada berputar.
    want.look = clamp(-want.twist * 0.85, -0.7, 0.7);
    want.nod = 0;
    want.angry = 1;
  }

  /** Bilah sedang menebas; dipakai buat jejak pedang. */
  return { pose, live: () => live };
}
