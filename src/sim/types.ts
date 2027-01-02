import type { TUNING } from './tuning.ts';

export type Tuning = typeof TUNING;

export type PlayerState = 'idle' | 'run' | 'guard' | 'roll' | 'backstep' | 'attack' | 'cast' | 'hurt' | 'dead';
export type FighterKind = 'wanderer' | 'rider';
/** 0 = tebasan api, 1 = duel kehormatan, 2 = ultimate. */
export type SkillId = 0 | 1 | 2;
export type DodgeState = 'roll' | 'backstep';
export type FreeState = 'idle' | 'run' | 'guard';
export type MoveName = 'attack' | 'attack2' | 'attack3' | 'rollAttack' | 'heavy';
/** Arah stik dibanding hadap badan saat menyerang. */
export type Aim = 'neutral' | 'left' | 'right' | 'forward' | 'back';
/** Garis tebasan: ke mana pedangnya bergerak, dilihat dari belakang si Pengembara. */
export type CutName =
  | 'left' | 'right' | 'downLeft' | 'upRight' | 'upLeft' | 'downRight' | 'down' | 'up'
  | 'thrust' | 'turnLeft' | 'turnRight' | 'cleave';

export type BossState = 'idle' | 'approach' | 'windup' | 'air' | 'active' | 'recovery' | 'stagger' | 'dead';
export type AttackName = 'sweep' | 'slam' | 'combo1' | 'combo2' | 'leap' | 'nova';

interface BossAttackTiming {
  windup: number;
  active: number;
  recovery: number;
  damage: number;
  range: number;
  air?: number;
  parry?: boolean;
  next?: AttackName;
}
export type BossAttack = BossAttackTiming & ({ shape: 'arc'; arc: number } | { shape: 'circle'; offset: number });

export interface Point {
  x: number;
  z: number;
}

export type HitShape =
  | { shape: 'arc'; x: number; z: number; range: number; arc: number; facing: number }
  | { shape: 'circle'; x: number; z: number; range: number };

export interface Input {
  move: Point;
  dodge: boolean;
  attack: boolean;
  heavy: boolean;
  sprint: boolean;
  guard: boolean;
  lock: boolean;
  skill?: SkillId;
}

export type Buffered = { kind: 'attack' | 'heavy' | 'dodge'; at: number; move: Point };

export type PlayerId = 0 | 1;
/** Yang dihadapi seorang pemain: boss atau pemain lain. */
export type Foe = Point & { radius: number };

export interface Player extends Point {
  id: PlayerId;
  kind: FighterKind;
  radius: number;
  speedScale: number;
  /** Sisa jeda tiap skill, skill yang sedang dirapal, dan tombol skill yang antre. */
  cooldowns: [number, number, number];
  skill: SkillId;
  wanted: { skill: SkillId; at: number } | null;
  facing: number;
  hp: number;
  stamina: number;
  regenWait: number;
  state: PlayerState;
  time: number;
  dirX: number;
  dirZ: number;
  fromX: number;
  fromZ: number;
  speed: number;
  buffered: Buffered | null;
  hitDone: boolean;
  move: MoveName;
  cut: CutName;
  attackEndAt: number;
  dodgeAt: number;
  dodgeEndAt: number;
  guardAt: number;
  parryArmed: boolean;
  /** Lama terhuyung dari pukulan terakhir, dan pukulan keberapa dalam rentetannya. */
  stun: number;
  chain: number;
  /** Ayunan ini sudah sempat ditembus i-frame lawan. */
  evaded: boolean;
  hitAt: number;
  exhausted: boolean;
}

export interface Boss extends Point {
  facing: number;
  hp: number;
  poise: number;
  state: BossState;
  time: number;
  wait: number;
  attack: AttackName | null;
  windup: number;
  resolved: boolean;
  evaded: boolean;
  leapFrom: Point | null;
  leapTo: Point | null;
  enraged: boolean;
}

export type EventName =
  | 'roll' | 'backstep' | 'swing' | 'hit' | 'perfect' | 'evade' | 'parry' | 'block' | 'guardbreak'
  | 'cast' | 'flame' | 'arena' | 'army' | 'bones'
  | 'hurt' | 'early' | 'late' | 'nostamina' | 'windup' | 'strike' | 'stagger' | 'enrage' | 'death' | 'win';

export interface EventData {
  /** Pemain yang mengalaminya. */
  who?: PlayerId;
  move?: MoveName;
  rollAttack?: boolean;
  attack?: AttackName;
  damage?: number;
  /** Kenanya bukan dari pedang, tapi dari api atau tengkorak. */
  by?: 'flame' | 'bones';
  x?: number;
  z?: number;
}
export type GameEvent = EventData & { type: EventName };

/** Bagian yang sama di lawan boss dan duel. */
export interface Bout {
  tuning: Tuning;
  clock: number;
  stop: number;
  slow: number;
  events: GameEvent[];
  /** Lingkaran duel kehormatan; yang di dalam ga bisa keluar selama `left` belum habis. */
  arena: (Point & { radius: number; left: number }) | null;
  army: Skeleton[];
}

export interface Duel extends Bout {
  fighters: [Player, Player];
  /** Siapa yang paling lambat selama `slow`. */
  slowed: PlayerId;
  result: PlayerId | 'draw' | null;
}

export interface Skeleton extends Point {
  id: number;
  owner: PlayerId;
  facing: number;
  state: 'rise' | 'walk' | 'windup' | 'recover' | 'dead';
  time: number;
  age: number;
  strikes: number;
}

export interface World extends Bout {
  random: () => number;
  result: 'won' | 'lost' | null;
  player: Player;
  boss: Boss;
}
