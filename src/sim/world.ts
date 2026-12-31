// Aturan permainan tanpa rendering, supaya bisa dites di Node.
// Sudut hadap: 0 = +z, maju = (sin, cos).
import { TUNING, BOSS_ATTACKS } from './tuning.ts';
import type {
  Aim, AttackName, Buffered, CutName, DodgeState, EventData, EventName, FreeState, GameEvent, HitShape, Input, MoveName, PlayerState, Point, Tuning, World,
} from './types.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const eased = (p: number, k: number) => 1 - Math.pow(1 - clamp(p, 0, 1), k);
const isDodge = (state: PlayerState): state is DodgeState => state === 'roll' || state === 'backstep';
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

export function createWorld(tuning: Tuning = TUNING, random: () => number = Math.random): World {
  return {
    tuning,
    random,
    clock: 0,
    stop: 0,
    slow: 0,
    result: null,
    events: [],
    lastHitAt: -Infinity,
    player: {
      x: 0, z: 6, facing: Math.PI,
      hp: tuning.player.hp,
      stamina: tuning.player.stamina,
      regenWait: 0,
      state: 'idle', time: 0,
      dirX: 0, dirZ: -1, fromX: 0, fromZ: 6,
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
      exhausted: false,
    },
    boss: {
      x: 0, z: -4, facing: 0,
      hp: tuning.boss.hp,
      poise: 0,
      state: 'idle', time: 0, wait: 1.4,
      attack: null, windup: 0,
      resolved: false, evaded: false,
      leapFrom: null, leapTo: null,
      enraged: false,
    },
  };
}

export function invulnerable(world: World): boolean {
  const p = world.player;
  if (p.state === 'hurt' || p.state === 'dead') return true;
  if (!isDodge(p.state)) return false;
  const move = world.tuning[p.state];
  return p.time >= move.iframeStart && p.time < move.iframeEnd;
}

export function step(world: World, input: Input, dt: number): GameEvent[] {
  world.events = [];
  const p = world.player;
  if (world.result) {
    world.stop = 0;
    world.slow = 0;
    if (p.state === 'dead') p.time += dt;
    if (world.boss.state === 'dead') world.boss.time += dt;
    return world.events;
  }

  // Arah saat dipencet ikut diingat, jadi roll yang antre ga berubah jadi backstep.
  const queue = (kind: Buffered['kind']) => {
    p.buffered = { kind, at: world.clock, move: { x: input.move.x, z: input.move.z } };
  };
  if (input.attack) queue('attack');
  if (input.heavy) queue('heavy');
  if (input.dodge) {
    queue('dodge');
    if (world.clock - world.lastHitAt < 0.25) emit(world, 'late');
  }

  if (world.stop > 0) {
    world.stop -= dt;
    return world.events;
  }

  let playerDt = dt;
  let bossDt = dt;
  if (world.slow > 0) {
    world.slow -= dt;
    const scale = world.tuning.feel.perfectScale;
    bossDt = dt * scale;
    playerDt = dt * (scale + (1 - scale) * 0.6);
  }
  world.clock += dt;

  updatePlayer(world, input, playerDt);
  updateBoss(world, bossDt);
  separate(world);
  return world.events;
}

function emit(world: World, type: EventName, data: EventData = {}) {
  world.events.push({ type, ...data });
}

function setState<S extends string>(actor: { state: S; time: number }, state: NoInfer<S>) {
  actor.state = state;
  actor.time = 0;
}

function moveActor(world: World, actor: Point, dx: number, dz: number, radius: number) {
  actor.x += dx;
  actor.z += dz;
  const limit = world.tuning.arena.radius - radius;
  const d = Math.hypot(actor.x, actor.z);
  if (d > limit) {
    actor.x *= limit / d;
    actor.z *= limit / d;
  }
}

function canDodge(world: World) {
  const { player: p, tuning: t } = world;
  if (isFree(p.state)) return true;
  if (isDodge(p.state)) return p.time >= t[p.state].cancelRoll;
  if (p.state === 'attack') return p.time >= t[p.move].cancelRoll;
  if (p.state === 'hurt') return p.time >= t.hurt.cancelRoll;
  return false;
}

function canAttack(world: World) {
  const { player: p, tuning: t } = world;
  if (isFree(p.state)) return true;
  if (isDodge(p.state)) return p.time >= t[p.state].cancelAttack;
  if (p.state === 'attack') return p.time >= t[p.move].cancelAttack;
  return false;
}

function consumeBuffer(world: World, input: Input) {
  const { player: p, tuning: t } = world;
  const queued = p.buffered;
  if (!queued) return;
  if (world.clock - queued.at > t.feel.buffer) {
    p.buffered = null;
    return;
  }
  const allowed = queued.kind === 'dodge' ? canDodge(world) : canAttack(world);
  if (!allowed) return;
  p.buffered = null;
  if (p.stamina <= 0) {
    emit(world, 'nostamina');
    return;
  }
  const held = hasDirection(input.move) ? input.move : queued.move;
  if (queued.kind === 'dodge') startDodge(world, held);
  else startAttack(world, input, queued.kind, held);
}

function spend(world: World, amount: number) {
  const p = world.player;
  p.stamina = Math.max(0, p.stamina - amount);
  p.regenWait = world.tuning.player.staminaDelay;
}

function startDodge(world: World, move: Point) {
  const { player: p, tuning: t } = world;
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
  spend(world, t[kind].cost);
  emit(world, kind);
}

function nextMove(world: World, kind: AttackKind): MoveName {
  const { player: p, tuning: t } = world;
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

function startAttack(world: World, input: Input, kind: AttackKind, held: Point) {
  const { player: p, boss: b, tuning: t } = world;
  p.move = nextMove(world, kind);
  p.dodgeEndAt = -Infinity;
  const move = t[p.move];
  const near = Math.hypot(b.x - p.x, b.z - p.z) < move.range + 2.5;
  // Saat lock-on dibanding arah boss; tanpa lock-on dibanding hadap sebelum badan berbalik.
  p.cut = chooseCut(p.move, aimOf(held, input.lock ? Math.atan2(b.x - p.x, b.z - p.z) : p.facing));
  // Tanpa lock-on, arah stik menang; bidik otomatis cuma kalau stik diam.
  if (!input.lock && hasDirection(input.move)) {
    p.facing = Math.atan2(input.move.x, input.move.z);
  } else if (input.lock || near) {
    p.facing = Math.atan2(b.x - p.x, b.z - p.z);
  }
  p.hitDone = false;
  setState(p, 'attack');
  spend(world, move.cost);
  emit(world, 'swing', { move: p.move, rollAttack: p.move === 'rollAttack' });
}

function updatePlayer(world: World, input: Input, dt: number) {
  const { player: p, boss: b, tuning: t } = world;
  if (p.state === 'dead') return;

  consumeBuffer(world, input);

  const before = p.time;
  p.time += dt;
  p.speed = 0;
  const moving = hasDirection(input.move);
  const guarding = input.guard && p.stamina > 0;
  if (!input.sprint || p.stamina >= t.player.sprintResume) p.exhausted = false;

  if (isDodge(p.state)) {
    const move = t[p.state];
    const travel = move.distance * (eased(p.time / move.duration, move.ease) - eased(before / move.duration, move.ease));
    moveActor(world, p, p.dirX * travel, p.dirZ * travel, t.player.radius);
    if (p.time >= move.duration || (p.time >= move.cancelMove && (moving || guarding))) {
      p.dodgeEndAt = world.clock;
      setState(p, 'idle');
    }
  } else if (p.state === 'attack') {
    const move = t[p.move];
    const span = move.activeEnd - move.lungeStart;
    let travel = move.lunge * (eased((p.time - move.lungeStart) / span, 2) - eased((before - move.lungeStart) / span, 2));
    // Terjangan berhenti di badan boss, tapi cuma kalau memang mengarah ke sana.
    if (Math.abs(angleDiff(Math.atan2(b.x - p.x, b.z - p.z), p.facing)) < Math.PI / 2) {
      const gap = Math.hypot(b.x - p.x, b.z - p.z) - t.boss.radius - t.player.radius;
      travel = Math.min(travel, Math.max(0, gap));
    }
    moveActor(world, p, Math.sin(p.facing) * travel, Math.cos(p.facing) * travel, t.player.radius);
    if (!p.hitDone && p.time >= move.activeStart && before < move.activeEnd) tryHitBoss(world);
    if (p.time >= move.duration || (p.time >= move.cancelMove && moving) || (p.time >= move.cancelGuard && guarding)) {
      p.attackEndAt = world.clock;
      setState(p, 'idle');
    }
  } else if (p.state === 'hurt') {
    const { duration, knockback, knockTime } = t.hurt;
    const travel = knockback * (eased(p.time / knockTime, 2) - eased(before / knockTime, 2));
    moveActor(world, p, p.dirX * travel, p.dirZ * travel, t.player.radius);
    if (p.time >= duration) setState(p, 'idle');
  } else if (guarding) {
    if (p.state !== 'guard') {
      setState(p, 'guard');
      p.parryArmed = world.clock - p.guardAt >= t.guard.parryRearm;
    }
    p.guardAt = world.clock;
    if (moving) {
      const length = Math.max(1, Math.hypot(input.move.x, input.move.z));
      const speed = t.guard.moveSpeed;
      moveActor(world, p, (input.move.x / length) * speed * dt, (input.move.z / length) * speed * dt, t.player.radius);
      p.speed = speed;
    }
    const want = input.lock ? Math.atan2(b.x - p.x, b.z - p.z) : moving ? Math.atan2(input.move.x, input.move.z) : p.facing;
    p.facing += angleDiff(want, p.facing) * Math.min(1, dt * 16);
  } else {
    if (moving) {
      const sprinting = input.sprint && p.stamina > 0 && !p.exhausted;
      const speed = sprinting ? t.player.sprintSpeed : t.player.runSpeed;
      const raw = Math.hypot(input.move.x, input.move.z);
      const length = Math.max(1, raw);
      const mx = input.move.x / length;
      const mz = input.move.z / length;
      moveActor(world, p, mx * speed * dt, mz * speed * dt, t.player.radius);
      const want = input.lock && !sprinting ? Math.atan2(b.x - p.x, b.z - p.z) : Math.atan2(mx, mz);
      p.facing += angleDiff(want, p.facing) * Math.min(1, dt * 16);
      p.speed = speed * Math.min(1, raw); // stik miring sedikit = jalan pelan
      if (sprinting) {
        spend(world, t.player.sprintCost * dt);
        p.exhausted = p.stamina <= 0;
      }
      p.state = 'run';
    } else {
      p.state = 'idle';
      if (input.lock) p.facing += angleDiff(Math.atan2(b.x - p.x, b.z - p.z), p.facing) * Math.min(1, dt * 10);
    }
  }

  if (p.regenWait > 0) p.regenWait -= dt;
  else if (isFree(p.state)) {
    const rate = t.player.staminaRegen * (p.state === 'guard' ? t.guard.regenScale : 1);
    p.stamina = Math.min(t.player.stamina, p.stamina + rate * dt);
  }
}

function tryHitBoss(world: World) {
  const { player: p, boss: b, tuning: t } = world;
  if (b.state === 'dead' || b.state === 'air') return;
  const dist = Math.hypot(b.x - p.x, b.z - p.z);
  const move = t[p.move];
  if (dist > move.range + t.boss.radius) return;
  const off = Math.abs(angleDiff(Math.atan2(b.x - p.x, b.z - p.z), p.facing));
  if (off > (move.arc * Math.PI) / 360) return;

  p.hitDone = true;
  const damage = Math.round(move.damage * (b.state === 'stagger' ? t.boss.staggerBonus : 1));
  b.hp = Math.max(0, b.hp - damage);
  world.stop = t.feel.hitStop;
  emit(world, 'hit', { damage, move: p.move, x: b.x, z: b.z });

  if (b.hp <= 0) {
    setState(b, 'dead');
    world.result = 'won';
    emit(world, 'win');
    return;
  }
  if (!b.enraged && b.hp <= t.boss.hp / 2) {
    b.enraged = true;
    emit(world, 'enrage');
  }
  addPoise(world, move.poise);
}

function addPoise(world: World, amount: number) {
  const { boss: b, tuning: t } = world;
  if (b.state === 'stagger') return;
  b.poise += amount;
  if (b.poise < t.boss.poise) return;
  b.poise = 0;
  b.attack = null;
  setState(b, 'stagger');
  emit(world, 'stagger');
}

export function startBossAttack(world: World, name: AttackName) {
  const { boss: b, player: p } = world;
  const attack = BOSS_ATTACKS[name];
  b.attack = name;
  b.resolved = false;
  b.evaded = false;
  // Hantaman sengaja ditahan acak supaya ga bisa dihafal ritmenya.
  b.windup = attack.windup + (name === 'slam' ? world.random() * 0.35 : 0);
  if (name === 'leap') {
    b.leapFrom = { x: b.x, z: b.z };
    b.leapTo = { x: p.x, z: p.z };
  }
  setState(b, 'windup');
  emit(world, 'windup', { attack: name });
}

export function attackShape(world: World): HitShape | null {
  const b = world.boss;
  if (!b.attack) return null;
  const attack = BOSS_ATTACKS[b.attack];
  if (attack.shape === 'arc') {
    return { shape: 'arc', x: b.x, z: b.z, range: attack.range, arc: (attack.arc * Math.PI) / 180, facing: b.facing };
  }
  const centre = b.attack === 'leap' && b.state !== 'active'
    ? b.leapTo!
    : { x: b.x + Math.sin(b.facing) * attack.offset, z: b.z + Math.cos(b.facing) * attack.offset };
  return { shape: 'circle', x: centre.x, z: centre.z, range: attack.range };
}

function inShape(shape: HitShape, x: number, z: number, radius: number) {
  const dx = x - shape.x;
  const dz = z - shape.z;
  const dist = Math.hypot(dx, dz);
  if (dist > shape.range + radius) return false;
  if (shape.shape === 'circle') return true;
  return Math.abs(angleDiff(Math.atan2(dx, dz), shape.facing)) <= shape.arc / 2;
}

function resolveBossHit(world: World) {
  const { player: p, boss: b, tuning: t } = world;
  if (b.resolved || !b.attack || p.state === 'dead') return;
  const shape = attackShape(world)!;
  const safe = invulnerable(world);

  if (b.time === 0 && safe && isDodge(p.state) && p.time <= t.feel.perfectWindow &&
      inShape(shape, p.fromX, p.fromZ, t.player.radius)) {
    b.resolved = true;
    p.stamina = Math.min(t.player.stamina, p.stamina + t[p.state].cost);
    p.regenWait = 0;
    world.slow = t.feel.perfectSlow;
    emit(world, 'perfect');
    return;
  }

  if (!inShape(shape, p.x, p.z, t.player.radius)) return;
  if (safe) {
    if (!b.evaded && isDodge(p.state)) emit(world, 'evade');
    b.evaded = true;
    return;
  }

  b.resolved = true;
  if (blocks(world)) {
    if (BOSS_ATTACKS[b.attack].parry && p.parryArmed && p.time < t.guard.parryWindow) parry(world);
    else block(world, BOSS_ATTACKS[b.attack].damage);
    return;
  }
  const damage = BOSS_ATTACKS[b.attack].damage;
  p.hp = Math.max(0, p.hp - damage);
  p.buffered = null;
  world.lastHitAt = world.clock;
  world.stop = t.feel.hurtStop;
  if (world.clock - p.dodgeAt < 0.9) emit(world, 'early');
  emit(world, 'hurt', { damage });
  if (p.hp <= 0) die(world);
  else hurt(world);
}

// Kena telak: terdorong menjauh dari boss.
function hurt(world: World) {
  const { player: p, boss: b } = world;
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const dist = Math.hypot(dx, dz) || 1;
  p.dirX = dx / dist;
  p.dirZ = dz / dist;
  p.buffered = null;
  p.attackEndAt = -Infinity;
  setState(p, 'hurt');
}

// Tangkisan pas: ga kena apa-apa, dan keseimbangan boss terkikis banyak.
function parry(world: World) {
  const { player: p, tuning: t } = world;
  p.parryArmed = false;
  world.stop = t.feel.parryStop;
  world.slow = t.feel.parrySlow;
  emit(world, 'parry');
  addPoise(world, t.guard.parryPoise);
}

function die(world: World) {
  setState(world.player, 'dead');
  world.result = 'lost';
  emit(world, 'death');
}

function blocks(world: World) {
  const { player: p, boss: b, tuning: t } = world;
  if (p.state !== 'guard') return false;
  const off = Math.abs(angleDiff(Math.atan2(b.x - p.x, b.z - p.z), p.facing));
  return off <= (t.guard.arc * Math.PI) / 360;
}

// Tangkisan: sebagian kecil damage tembus. Stamina habis = perisai jebol.
function block(world: World, power: number) {
  const { player: p, tuning: t } = world;
  const damage = Math.round(power * t.guard.damageScale);
  p.hp = Math.max(0, p.hp - damage);
  spend(world, power * t.guard.staminaPerDamage);
  world.stop = t.feel.hitStop;
  const broken = p.stamina <= 0;
  emit(world, broken ? 'guardbreak' : 'block', { damage });
  if (p.hp <= 0) die(world);
  else if (broken) hurt(world);
}

function chooseAttack(world: World, dist: number): AttackName {
  if (dist > 6.5) return 'leap';
  const pool: AttackName[] = ['sweep', 'sweep', 'slam', 'slam', 'combo1', 'combo1'];
  if (world.boss.enraged) pool.push('nova', 'nova', 'leap');
  return pool[Math.floor(world.random() * pool.length)];
}

function updateBoss(world: World, realDt: number) {
  const { boss: b, player: p, tuning: t } = world;
  if (b.state === 'dead' || world.result) return;
  const dt = realDt * (b.enraged ? 1.15 : 1);
  b.time += dt;
  b.poise = Math.max(0, b.poise - 8 * dt);

  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const dist = Math.hypot(dx, dz);
  const turn = (rate: number) => {
    b.facing += clamp(angleDiff(Math.atan2(dx, dz), b.facing), -rate * dt, rate * dt);
  };
  const advance = (speed: number) => {
    const travel = Math.min(speed * dt, Math.max(0, dist - t.boss.radius - t.player.radius - 0.4));
    moveActor(world, b, Math.sin(b.facing) * travel, Math.cos(b.facing) * travel, t.boss.radius);
  };

  if (b.state === 'idle') {
    turn(3.5);
    if (b.time >= b.wait) {
      if (dist > 3.6 && dist <= 6.5) setState(b, 'approach');
      else startBossAttack(world, chooseAttack(world, dist));
    }
    return;
  }
  if (b.state === 'approach') {
    turn(3.5);
    advance(t.boss.speed);
    if (dist <= 3.2 || b.time > 1.8) startBossAttack(world, chooseAttack(world, dist));
    return;
  }
  if (b.state === 'stagger') {
    if (b.time >= t.boss.staggerTime) {
      b.wait = 0.4;
      setState(b, 'idle');
    }
    return;
  }

  // Di luar idle, approach, dan stagger, boss selalu punya serangan.
  const attack = BOSS_ATTACKS[b.attack!];
  if (b.state === 'windup') {
    // Berhenti membidik sesaat sebelum menyerang, jadi roll-nya ada artinya.
    if (b.time < b.windup - 0.18 && b.attack !== 'leap') turn(b.attack === 'combo2' ? 5 : 3.2);
    if (b.attack === 'sweep' || b.attack === 'combo1') advance(1.2);
    if (b.time >= b.windup) {
      if (b.attack === 'leap') {
        setState(b, 'air');
      } else {
        setState(b, 'active');
        emit(world, 'strike', { attack: b.attack! });
        resolveBossHit(world);
      }
    }
  } else if (b.state === 'air') {
    const k = clamp(b.time / attack.air!, 0, 1);
    const from = b.leapFrom!;
    const to = b.leapTo!;
    b.x = from.x + (to.x - from.x) * k;
    b.z = from.z + (to.z - from.z) * k;
    if (b.time >= attack.air!) {
      setState(b, 'active');
      emit(world, 'strike', { attack: b.attack! });
      resolveBossHit(world);
    }
  } else if (b.state === 'active') {
    if (b.time >= attack.active) setState(b, 'recovery');
    else resolveBossHit(world);
  } else if (b.state === 'recovery') {
    if (b.time >= attack.recovery) {
      if (attack.next) startBossAttack(world, attack.next);
      else {
        b.attack = null;
        b.wait = (b.enraged ? 0.25 : 0.5) + world.random() * 0.5;
        setState(b, 'idle');
      }
    }
  }
}

// Saat roll, badan boss bisa ditembus.
function separate(world: World) {
  const { player: p, boss: b, tuning: t } = world;
  if (isDodge(p.state) || b.state === 'air' || b.state === 'dead') return;
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const min = t.player.radius + t.boss.radius;
  if (dist < min) moveActor(world, p, (dx / dist) * (min - dist), (dz / dist) * (min - dist), t.player.radius);
}
