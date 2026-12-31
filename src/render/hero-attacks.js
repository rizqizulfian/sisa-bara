// Pose ayunan pedang. Tiap fungsi mengisi `want`, pose tujuan yang dikejar hero.js.
import { clamp, lerp, outQuad, smooth, vec } from './hero-math.js';

// Arah gerak pedang saat kena: x = kiri si Pengembara, y = atas, z = depan.
export const CUTS = {
  attack: [1, -0.25, 0.25],
  attack2: [-1, -0.1, 0.25],
  attack3: [0, 0, 1],
  heavy: [0.15, -1, 0.35],
  rollAttack: [0.4, 1, 0.2],
};

// Tiap ayunan punya tiga pose: ancang-ancang, ujung ayunan, lalu kembali siaga.
const STRIKES = {
  // Tusukan penutup kombo: ditarik ke pinggang, lalu seluruh badan maju.
  attack3: {
    wind: { hand: [-0.42, 0.2, -0.22], aim: [-0.05, 0.05, 1], twist: -0.6, lean: -0.05, drop: 0.12, footR: -0.3, footL: 0.18 },
    hit: { hand: [-0.12, 0.36, 0.52], aim: [0.05, 0, 1], twist: 0.45, lean: 0.42, drop: 0.17, footR: -0.34, footL: 0.46 },
  },
  // Berat: pedang diangkat ke belakang kepala, lalu dibelah ke bawah.
  heavy: {
    wind: { hand: [-0.24, 0.86, -0.08], aim: [-0.1, 0.45, -0.9], twist: -0.35, lean: -0.26, drop: 0.04, footR: -0.26, footL: 0.2 },
    hit: { hand: [-0.12, 0.08, 0.5], aim: [0.05, -0.6, 0.8], twist: 0.2, lean: 0.55, drop: 0.22, footR: -0.28, footL: 0.42 },
  },
  // Serangan roll: tebasan naik dari bawah.
  rollAttack: {
    wind: { hand: [-0.42, -0.02, -0.14], aim: [-0.3, -0.55, -0.78], twist: -0.55, lean: 0.4, drop: 0.24, footR: -0.3, footL: 0.3 },
    hit: { hand: [-0.04, 0.66, 0.34], aim: [0.4, 0.82, 0.4], twist: 0.45, lean: 0.05, drop: 0.05, footR: -0.2, footL: 0.36 },
  },
};
const from = vec();

function strike(want, p, move, { wind, hit }) {
  const { activeStart, activeEnd, duration } = move;
  // k: 0 = ancang-ancang, 1 = ujung ayunan.
  const k = outQuad((p.time - activeStart) / (activeEnd - activeStart));
  const mix = (a, b) => lerp(a, b, k);
  want.hand.set(...wind.hand).lerp(from.set(...hit.hand), k);
  want.aim.set(...wind.aim).lerp(from.set(...hit.aim), k);
  want.flat.set(1, 0, 0);
  want.off.set(0.36, 0.18, 0.02);
  want.face.set(0.9, 0.1, 0.35);
  want.twist = mix(wind.twist, hit.twist);
  want.lean = mix(wind.lean, hit.lean);
  want.drop = mix(wind.drop, hit.drop);
  want.footR.set(-0.19, 0.07, mix(wind.footR, hit.footR));
  want.footL.set(0.15, 0.07, mix(wind.footL, hit.footL));
  want.look = 0;
  want.angry = 1;
  // Sisa waktu: tahan sebentar di ujung, baru turun ke siaga.
  const back = smooth((p.time - activeEnd - (duration - activeEnd) * 0.4) / ((duration - activeEnd) * 0.6));
  if (back > 0) {
    want.hand.lerp(from.set(-0.39, 0.03, 0.13), back);
    want.aim.lerp(from.set(-0.2, -0.62, 0.76), back);
    want.lean = lerp(want.lean, 0.05, back);
    want.drop = lerp(want.drop, 0.04, back);
    want.twist = lerp(want.twist, -0.1, back);
  }
}

function slash(want, p, move) {
  const { activeStart, activeEnd, duration } = move;
  const side = p.move === 'attack2' ? -1 : 1;
  let angle;
  let height = 0.3;
  if (p.time < activeStart) {
    const k = smooth(p.time / activeStart);
    angle = lerp(-0.6, -2.15, k) * side;
    height = lerp(0.2, 0.46, k);
  } else if (p.time < activeEnd) {
    const k = outQuad((p.time - activeStart) / (activeEnd - activeStart));
    angle = lerp(-2.15, 1.9, k) * side;
    height = lerp(0.46, 0.2, k);
  } else {
    const k = smooth((p.time - activeEnd) / (duration - activeEnd));
    angle = lerp(1.9 * side, -0.5, k);
    height = lerp(0.2, 0.08, k);
  }
  const reach = 0.44;
  want.hand.set(-0.17 + Math.sin(angle) * 0.36, height, 0.06 + Math.cos(angle) * reach);
  want.aim.set(Math.sin(angle), (height - 0.28) * 0.9, Math.cos(angle));
  want.flat.set(0, 1, 0);
  want.off.set(0.36, 0.14, 0.04);
  want.face.set(0.9, 0.1, 0.35);
  want.twist = clamp(angle * 0.36, -0.7, 0.6);
  want.lean = p.time < activeStart ? -0.06 : 0.24;
  want.drop = 0.1;
  want.footR.set(-0.19, 0.07, -0.2);
  want.footL.set(0.15, 0.07, 0.3);
  want.look = 0;
  want.angry = 1;
}

export function attackPose(want, p, tuning) {
  const move = tuning[p.move];
  if (STRIKES[p.move]) strike(want, p, move, STRIKES[p.move]);
  else slash(want, p, move);
}
