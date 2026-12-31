// Sementara: tipe buat hero-attacks.js yang belum TypeScript. Hapus begitu hero-attacks.ts ada.
import type { MoveName } from '../sim/types.ts';

export const CUTS: Record<MoveName, [side: number, up: number, ahead: number]>;
