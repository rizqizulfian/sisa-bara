// Sementara: tipe buat hero-attacks.js yang belum TypeScript. Hapus begitu hero-attacks.ts ada.
import type * as THREE from 'three';
import type { CutName } from '../sim/types.ts';

export function cutDirection(out: THREE.Vector3, name: CutName, facing: number): THREE.Vector3;
