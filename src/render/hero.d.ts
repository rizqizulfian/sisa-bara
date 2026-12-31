// Sementara: tipe buat hero.js yang belum TypeScript. Hapus begitu hero.ts ada.
import type * as THREE from 'three';
import type { AttackName, Boss, Player, Tuning } from '../sim/types.ts';

export interface Hero {
  root: THREE.Group;
  blade: THREE.Object3D;
  pose(p: Player, tuning: Tuning, dt: number, boss: Boss): void;
  hit(dirX: number, dirZ: number, facing: number, attack: AttackName | null): void;
  edge(base: THREE.Vector3, tip: THREE.Vector3): void;
  guardHit(dirX: number, dirZ: number, facing: number, attack: AttackName | null, broken: boolean): void;
  /** Bilah sedang menebas; dipakai buat jejak pedang. */
  cutting(): boolean;
  parry(): void;
}
export function createHero(): Hero;
