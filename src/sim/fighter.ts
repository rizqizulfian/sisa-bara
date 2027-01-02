// Tubuh si Pengembara: gerak, roll, serangan, dan perisai. Dipakai lawan boss (world.ts)
// maupun duel (duel.ts). Siapa kena siapa diputuskan di sana.
import { RIDER } from './tuning.ts';
import type {
  Aim, Bout, Buffered, CutName, DodgeState, EventData, EventName, FighterKind, Foe, FreeState, Input, MoveName, Player, PlayerId, PlayerState, Point, Tuning,
} from './types.ts';

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const eased = (p: number, k: number) => 1 - Math.pow(1 - clamp(p, 0, 1), k);
export const isDodge = (state: PlayerState): state is DodgeState => state === 'roll' || state === 'backstep';
const isFree = (state: PlayerState): state is FreeState => state === 'idle' || state === 'run' || state === 'guard';
const COMBO: Record<MoveName, MoveName> = { attack: 'attack2', attack2: 'attack3', attack3: 'attack', rollAttack: 'attack2', heavy: 'attack' };
// Arah stik memilih garis tebasan: satu untuk tiap langkah kombo.
const CUTS: Record<Aim, Record<'attack' | 'attack2' | 'attack3', CutName>> = {
  neutral: { attack: 'downLeft', attack2: 'upRight', attack3: 'turnLeft' },
  left: { attack: 'left', attack2: 'downLeft', attack3: 'turnLeft' },
  right: { attack: 'right', attack2: 'downRight', attack3: 'turnRight' },
  forward: { attack: 'down', attack2: 'up', attack3: 'thrust' },
  back: { attack: 'upLeft', attack2: 'downRight', attack3: 'upLeft' },
};
type AttackKind = Exclude<Buffered['kind'], 'dodge'>;
const hasDirection = (move: Point) => Math.hypot(move.x, move.z) > 0.2;

export function createFighter(tuning: Tuning, id: PlayerId, x: number, z: number, facing: number, kind: FighterKind = 'wanderer'): Player {
  const rider = kind === 'rider';
  return {
    id, x, z, facing, kind,
    radius: rider ? RIDER.radius : tuning.player.radius,
    speedScale: rider ? RIDER.speedScale : 1,
    cooldowns: [RIDER.skills[0].ready, RIDER.skills[1].ready, RIDER.skills[2].ready],
    skill: 0,
    wanted: null,
    hp: tuning.player.hp,
    stamina: tuning.player.stamina,
    regenWait: 0,
    state: 'idle', time: 0,
    dirX: Math.sin(facing), dirZ: Math.cos(facing), fromX: x, fromZ: z,
    speed: 0,
    buffered: null,
    hitDone: false,
    move: 'attack',
    cut: 'downLeft',
    attackEndAt: -Infinity,
    dodgeAt: -Infinity,
    dodgeEndAt: -Infinity,
    guardAt: -Infinity,
    parryArmed: false,
    stun: 0, chain: 0, evaded: false, hitAt: -Infinity,
    exhausted: false,
  };
}

/** Catat tombol. Arah saat dipencet ikut diingat, jadi roll yang antre ga berubah jadi backstep. */
export function press(world: Bout, p: Player, input: Input) {
  const queue = (kind: Buffered['kind']) => {
    p.buffered = { kind, at: world.clock, move: { x: input.move.x, z: input.move.z } };
  };
  if (input.attack) queue('attack');
  if (input.heavy) queue('heavy');
  if (input.skill !== undefined && p.kind === 'rider') p.wanted = { skill: input.skill, at: world.clock };
  if (input.dodge) {
    queue('dodge');
    if (world.clock - p.hitAt < 0.25) emit(world, 'late', { who: p.id });
  }
}

export function inIframes({ tuning }: Bout, p: Player): boolean {
  if (!isDodge(p.state)) return false;
  const move = tuning[p.state];
  return p.time >= move.iframeStart && p.time < move.iframeEnd;
}

export function emit(world: Bout, type: EventName, data: EventData = {}) {
  world.events.push({ type, ...data });
}

export function setState<S extends string>(actor: { state: S; time: number }, state: NoInfer<S>) {
  actor.state = state;
  actor.time = 0;
}

export function moveActor(world: Bout, actor: Point, dx: number, dz: number, radius: number) {
  actor.x += dx;
  actor.z += dz;
  const limit = world.tuning.arena.radius - radius;
  const d = Math.hypot(actor.x, actor.z);
  if (d > limit) {
    actor.x *= limit / d;
    actor.z *= limit / d;
  }
}

function canDodge({ tuning: t }: Bout, p: Player) {
  if (isFree(p.state)) return true;
  if (isDodge(p.state)) return p.time >= t[p.state].cancelRoll;
  if (p.state === 'attack') return p.time >= t[p.move].cancelRoll;
  if (p.state === 'hurt') return p.time >= p.stun - t.hurt.duration + t.hurt.cancelRoll;
  return false;
}

function canAttack({ tuning: t }: Bout, p: Player) {
  if (isFree(p.state)) return true;
  if (isDodge(p.state)) return p.time >= t[p.state].cancelAttack;
  if (p.state === 'attack') return p.time >= t[p.move].cancelAttack;
  return false;
}

function consumeBuffer(world: Bout, p: Player, foe: Foe, input: Input) {
  const { tuning: t } = world;
  const queued = p.buffered;
  if (!queued) return;
  if (world.clock - queued.at > t.feel.buffer) {
    p.buffered = null;
    return;
  }
  const allowed = queued.kind === 'dodge' ? canDodge(world, p) : canAttack(world, p);
  if (!allowed) return;
  p.buffered = null;
  if (p.stamina <= 0) {
    emit(world, 'nostamina', { who: p.id });
    return;
  }
  const held = hasDirection(input.move) ? input.move : queued.move;
  if (queued.kind === 'dodge') startDodge(world, p, held);
  else startAttack(world, p, foe, input, queued.kind, held);
}

function spend(world: Bout, p: Player, amount: number) {
  p.stamina = Math.max(0, p.stamina - amount);
  p.regenWait = world.tuning.player.staminaDelay;
}

function startDodge(world: Bout, p: Player, move: Point) {
  const { tuning: t } = world;
  const length = Math.hypot(move.x, move.z);
  const kind = hasDirection(move) ? 'roll' : 'backstep';
  if (kind === 'roll') {
    p.dirX = move.x / length;
    p.dirZ = move.z / length;
    p.facing = Math.atan2(p.dirX, p.dirZ);
  } else {
    p.dirX = -Math.sin(p.facing);
    p.dirZ = -Math.cos(p.facing);
  }
  p.fromX = p.x;
  p.fromZ = p.z;
  p.dodgeAt = world.clock;
  p.attackEndAt = -Infinity;
  setState(p, kind);
  spend(world, p, t[kind].cost);
  emit(world, kind, { who: p.id });
}

function nextMove(world: Bout, p: Player, kind: AttackKind): MoveName {
  const { tuning: t } = world;
  if (kind === 'heavy') return 'heavy';
  if (isDodge(p.state) || world.clock - p.dodgeEndAt <= t.rollAttack.window) return 'rollAttack';
  if (p.state === 'attack' || world.clock - p.attackEndAt <= t.comboGrace) return COMBO[p.move];
  return 'attack';
}

function aimOf(held: Point, facing: number): Aim {
  if (!hasDirection(held)) return 'neutral';
  const off = angleDiff(Math.atan2(held.x, held.z), facing);
  // Serong dihitung ke samping, jadi maju-serong tetap bisa memilih sisi.
  if (Math.abs(off) < 0.7) return 'forward';
  if (Math.abs(off) > Math.PI - 0.7) return 'back';
  return off > 0 ? 'left' : 'right';
}

function chooseCut(move: MoveName, aim: Aim): CutName {
  if (move === 'heavy') return 'cleave';
  if (move === 'rollAttack') return 'upLeft';
  return CUTS[aim][move];
}

function startAttack(world: Bout, p: Player, foe: Foe, input: Input, kind: AttackKind, held: Point) {
  const { tuning: t } = world;
  p.move = nextMove(world, p, kind);
  p.dodgeEndAt = -Infinity;
  const move = t[p.move];
  const near = Math.hypot(foe.x - p.x, foe.z - p.z) < move.range + 2.5;
  // Saat lock-on dibanding arah lawan; tanpa lock-on dibanding hadap sebelum badan berbalik.
  p.cut = chooseCut(p.move, aimOf(held, input.lock ? Math.atan2(foe.x - p.x, foe.z - p.z) : p.facing));
  // Tanpa lock-on, arah stik menang; bidik otomatis cuma kalau stik diam.
  if (!input.lock && hasDirection(input.move)) {
    p.facing = Math.atan2(input.move.x, input.move.z);
  } else if (input.lock || near) {
    p.facing = Math.atan2(foe.x - p.x, foe.z - p.z);
  }
  p.hitDone = false;
  setState(p, 'attack');
  spend(world, p, move.cost);
  emit(world, 'swing', { who: p.id, move: p.move, rollAttack: p.move === 'rollAttack' });
}

/** Satu langkah waktu. Hasilnya true selama pedangnya bisa kena dan belum kena apa-apa. */
export function updateFighter(world: Bout, p: Player, foe: Foe, input: Input, dt: number): boolean {
  const { tuning: t } = world;
  if (p.state === 'dead') return false;

  consumeBuffer(world, p, foe, input);
  let cutting = false;

  const before = p.time;
  p.time += dt;
  p.speed = 0;
  const moving = hasDirection(input.move);
  const guarding = input.guard && p.stamina > 0;
  if (!input.sprint || p.stamina >= t.player.sprintResume) p.exhausted = false;

  if (isDodge(p.state)) {
    const move = t[p.state];
    const travel = move.distance * (eased(p.time / move.duration, move.ease) - eased(before / move.duration, move.ease));
    moveActor(world, p, p.dirX * travel, p.dirZ * travel, p.radius);
    if (p.time >= move.duration || (p.time >= move.cancelMove && (moving || guarding))) {
      p.dodgeEndAt = world.clock;
      setState(p, 'idle');
    }
  } else if (p.state === 'attack') {
    const move = t[p.move];
    const span = move.activeEnd - move.lungeStart;
    let travel = move.lunge * (eased((p.time - move.lungeStart) / span, 2) - eased((before - move.lungeStart) / span, 2));
    // Terjangan berhenti di badan lawan, tapi cuma kalau memang mengarah ke sana.
    if (Math.abs(angleDiff(Math.atan2(foe.x - p.x, foe.z - p.z), p.facing)) < Math.PI / 2) {
      const gap = Math.hypot(foe.x - p.x, foe.z - p.z) - foe.radius - p.radius;
      travel = Math.min(travel, Math.max(0, gap));
    }
    moveActor(world, p, Math.sin(p.facing) * travel, Math.cos(p.facing) * travel, p.radius);
    cutting = !p.hitDone && p.time >= move.activeStart && before < move.activeEnd;
    if (p.time >= move.duration || (p.time >= move.cancelMove && moving) || (p.time >= move.cancelGuard && guarding)) {
      p.attackEndAt = world.clock;
      setState(p, 'idle');
    }
  } else if (p.state === 'hurt') {
    const { knockback, knockTime } = t.hurt;
    const travel = knockback * (eased(p.time / knockTime, 2) - eased(before / knockTime, 2));
    moveActor(world, p, p.dirX * travel, p.dirZ * travel, p.radius);
    if (p.time >= p.stun) setState(p, 'idle');
  } else if (p.state === 'cast') {
    // Efek dan selesainya rapalan diurus skills.ts.
  } else if (guarding) {
    if (p.state !== 'guard') {
      setState(p, 'guard');
      p.parryArmed = world.clock - p.guardAt >= t.guard.parryRearm;
    }
    p.guardAt = world.clock;
    if (moving) {
      const length = Math.max(1, Math.hypot(input.move.x, input.move.z));
      const speed = t.guard.moveSpeed * p.speedScale;
      moveActor(world, p, (input.move.x / length) * speed * dt, (input.move.z / length) * speed * dt, p.radius);
      p.speed = speed;
    }
    const want = input.lock ? Math.atan2(foe.x - p.x, foe.z - p.z) : moving ? Math.atan2(input.move.x, input.move.z) : p.facing;
    p.facing += angleDiff(want, p.facing) * Math.min(1, dt * 16);
  } else {
    if (moving) {
      const sprinting = input.sprint && p.stamina > 0 && !p.exhausted;
      const speed = (sprinting ? t.player.sprintSpeed : t.player.runSpeed) * p.speedScale;
      const raw = Math.hypot(input.move.x, input.move.z);
      const length = Math.max(1, raw);
      const mx = input.move.x / length;
      const mz = input.move.z / length;
      moveActor(world, p, mx * speed * dt, mz * speed * dt, p.radius);
      const want = input.lock && !sprinting ? Math.atan2(foe.x - p.x, foe.z - p.z) : Math.atan2(mx, mz);
      p.facing += angleDiff(want, p.facing) * Math.min(1, dt * 16);
      p.speed = speed * Math.min(1, raw); // stik miring sedikit = jalan pelan
      if (sprinting) {
        spend(world, p, t.player.sprintCost * dt);
        p.exhausted = p.stamina <= 0;
      }
      p.state = 'run';
    } else {
      p.state = 'idle';
      if (input.lock) p.facing += angleDiff(Math.atan2(foe.x - p.x, foe.z - p.z), p.facing) * Math.min(1, dt * 10);
    }
  }

  if (p.regenWait > 0) p.regenWait -= dt;
  else if (isFree(p.state)) {
    const rate = t.player.staminaRegen * (p.state === 'guard' ? t.guard.regenScale : 1);
    p.stamina = Math.min(t.player.stamina, p.stamina + rate * dt);
  }
  return cutting;
}

/** Apakah tebasan `p` sampai ke badan di titik `at`. */
export function reaches({ tuning }: Bout, p: Player, at: Point, radius: number): boolean {
  const move = tuning[p.move];
  if (Math.hypot(at.x - p.x, at.z - p.z) > move.range + (p.radius - tuning.player.radius) + radius) return false;
  return Math.abs(angleDiff(Math.atan2(at.x - p.x, at.z - p.z), p.facing)) <= (move.arc * Math.PI) / 360;
}

/** Kena telak: terdorong menjauh dari `from`. */
export function hurt(p: Player, from: Point, stun: number) {
  const dx = p.x - from.x;
  const dz = p.z - from.z;
  const dist = Math.hypot(dx, dz) || 1;
  p.dirX = dx / dist;
  p.dirZ = dz / dist;
  p.buffered = null;
  p.attackEndAt = -Infinity;
  p.stun = stun;
  setState(p, 'hurt');
}

export function blocks({ tuning: t }: Bout, p: Player, from: Point) {
  if (p.state !== 'guard') return false;
  const off = Math.abs(angleDiff(Math.atan2(from.x - p.x, from.z - p.z), p.facing));
  return off <= (t.guard.arc * Math.PI) / 360;
}

/** Tertahan perisai: sebagian kecil damage tembus. Hasilnya true kalau stamina habis dan perisai jebol. */
export function block(world: Bout, p: Player, power: number): boolean {
  const { tuning: t } = world;
  const damage = Math.round(power * t.guard.damageScale);
  p.hp = Math.max(0, p.hp - damage);
  spend(world, p, power * t.guard.staminaPerDamage);
  world.stop = t.feel.hitStop;
  const broken = p.stamina <= 0;
  emit(world, broken ? 'guardbreak' : 'block', { who: p.id, damage });
  return broken;
}
