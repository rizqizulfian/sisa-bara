// Alat hitung kecil yang dipakai semua bagian si pengembara.
import * as THREE from 'three';

export const { lerp, clamp } = THREE.MathUtils;
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
export const outQuad = (v: number) => 1 - (1 - clamp01(v)) ** 2;
export const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Tinggi pinggul saat berdiri tegak. */
export const HIP = 0.84;

const VECTORS = ['hand', 'aim', 'flat', 'off', 'face', 'footR', 'footL'] as const;
const NUMBERS = [
  'twist', 'lean', 'drop', 'look', 'nod', 'angry',
  'roll', 'cock', 'swivel', 'tip', 'shiftX', 'shiftZ',
  'yawR', 'yawL', 'pitchR', 'pitchL',
  'bend', 'hips', 'push', 'spin',
] as const;
/** Pose si pengembara; artinya dijelaskan di hero.ts. */
export type HeroPose = Record<(typeof VECTORS)[number], THREE.Vector3> & Record<(typeof NUMBERS)[number], number>;

export function clonePose(source: HeroPose): HeroPose {
  const copy = { ...source };
  for (const key of VECTORS) copy[key] = source[key].clone();
  return copy;
}

/** Geser seluruh pose `now` sejauh `k` ke `want`. */
export function chasePose(now: HeroPose, want: HeroPose, k: number) {
  for (const key of VECTORS) now[key].lerp(want[key], k);
  for (const key of NUMBERS) now[key] = lerp(now[key], want[key], k);
}
