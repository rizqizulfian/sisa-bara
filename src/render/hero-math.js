// Alat hitung kecil yang dipakai semua bagian si pengembara.
import * as THREE from 'three';

export const { lerp, clamp } = THREE.MathUtils;
export const clamp01 = (v) => clamp(v, 0, 1);
export const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
export const outQuad = (v) => 1 - (1 - clamp01(v)) ** 2;
export const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Tinggi pinggul saat berdiri tegak. */
export const HIP = 0.84;
