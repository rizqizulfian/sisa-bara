// Aturan permainan tanpa rendering, supaya bisa dites di Node.
// Sudut hadap: 0 = +z, maju = (sin, cos).
import { TUNING, BOSS_ATTACKS, RIDER } from './tuning.ts';
import {
  angleDiff, block, blocks, clamp, createFighter, emit, hurt, inIframes, isDodge, moveActor, press, reaches, setState, updateFighter,
} from './fighter.ts';
import { crumble, disband, holdArena, marchArmy, releaseSkill, startSkill, unshakable } from './skills.ts';
import type { AttackName, EventData, FighterKind, GameEvent, HitShape, Input, Tuning, World } from './types.ts';

export function createWorld(tuning: Tuning = TUNING, random: () => number = Math.random, kind: FighterKind = 'wanderer'): World {
  return {
    tuning,
    random,
    clock: 0,
    stop: 0,
    slow: 0,
    result: null,
    events: [],
    arena: null,
    army: [],
    player: createFighter(tuning, 0, 0, 6, Math.PI, kind),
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
  return inIframes(world, p);
}

export function step(world: World, input: Input, dt: number): GameEvent[] {
  world.events = [];
  const p = world.player;
  if (world.result) {
    world.stop = 0;
    world.slow = 0;
    if (p.state === 'dead') p.time += dt;
    if (world.boss.state === 'dead') world.boss.time += dt;
    march(world, dt);
    return world.events;
  }

  press(world, p, input);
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

  const { boss: b, tuning: t } = world;
  const foe = { x: b.x, z: b.z, radius: t.boss.radius };
  startSkill(world, p, foe, playerDt);
  if (updateFighter(world, p, foe, input, playerDt)) tryHitBoss(world);
  releaseSkill(world, p, foe, b.state === 'air', () => strikeBoss(world, RIDER.flame.damage, RIDER.poise.flame, { by: 'flame' }));
  march(world, playerDt);
  updateBoss(world, bossDt);
  separate(world);
  holdArena(world, [{ at: p, radius: p.radius }, { at: b, radius: t.boss.radius }], dt);
  if (world.result) disband(world);
  return world.events;
}

function march(world: World, dt: number) {
  const { boss: b, tuning: t } = world;
  marchArmy(world, dt, () => ({ x: b.x, z: b.z, radius: t.boss.radius }), (bones) => {
    // Gigitan kecil ga menahan waktu; lima tengkorak bakal bikin gamenya tersendat.
    const { stop } = world;
    strikeBoss(world, RIDER.army.damage, RIDER.poise.bones, { by: 'bones', x: bones.x, z: bones.z });
    world.stop = stop;
  });
}

function tryHitBoss(world: World) {
  const { player: p, boss: b, tuning: t } = world;
  if (b.state === 'dead' || b.state === 'air' || !reaches(world, p, b, t.boss.radius)) return;
  const move = t[p.move];
  p.hitDone = true;
  strikeBoss(world, move.damage, move.poise, { move: p.move });
}

function strikeBoss(world: World, power: number, poise: number, data: EventData) {
  const { boss: b, tuning: t } = world;
  if (b.state === 'dead' || b.state === 'air') return;
  const damage = Math.round(power * (b.state === 'stagger' ? t.boss.staggerBonus : 1));
  b.hp = Math.max(0, b.hp - damage);
  world.stop = t.feel.hitStop;
  emit(world, 'hit', { x: b.x, z: b.z, ...data, damage });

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
  addPoise(world, poise);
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
      inShape(shape, p.fromX, p.fromZ, p.radius)) {
    b.resolved = true;
    p.stamina = Math.min(t.player.stamina, p.stamina + t[p.state].cost);
    p.regenWait = 0;
    world.slow = t.feel.perfectSlow;
    emit(world, 'perfect');
    return;
  }

  if (!inShape(shape, p.x, p.z, p.radius)) return;
  if (safe) {
    if (!b.evaded && isDodge(p.state)) emit(world, 'evade');
    b.evaded = true;
    return;
  }

  b.resolved = true;
  if (blocks(world, p, b)) {
    if (BOSS_ATTACKS[b.attack].parry && p.parryArmed && p.time < t.guard.parryWindow) parry(world);
    else {
      const broken = block(world, p, BOSS_ATTACKS[b.attack].damage);
      if (p.hp <= 0) die(world);
      else if (broken) hurt(p, b, t.hurt.duration);
    }
    return;
  }
  const damage = BOSS_ATTACKS[b.attack].damage;
  p.hp = Math.max(0, p.hp - damage);
  p.buffered = null;
  p.hitAt = world.clock;
  world.stop = t.feel.hurtStop;
  if (world.clock - p.dodgeAt < 0.9) emit(world, 'early');
  emit(world, 'hurt', { damage });
  if (p.hp <= 0) die(world);
  else if (!unshakable(p)) hurt(p, b, t.hurt.duration);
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

function chooseAttack(world: World, dist: number): AttackName {
  if (dist > 6.5) return 'leap';
  const pool: AttackName[] = ['sweep', 'sweep', 'slam', 'slam', 'combo1', 'combo1'];
  if (world.boss.enraged) pool.push('nova', 'nova', 'leap');
  return pool[Math.floor(world.random() * pool.length)];
}

/** Serangan boss jatuh: pemain dicek, dan tengkorak di areanya ikut hancur. */
function land(world: World) {
  setState(world.boss, 'active');
  emit(world, 'strike', { attack: world.boss.attack! });
  const shape = attackShape(world)!;
  for (const bones of world.army) {
    if (bones.state === 'dead' || bones.state === 'rise' || !inShape(shape, bones.x, bones.z, 0.4)) continue;
    crumble(bones);
    emit(world, 'bones', { x: bones.x, z: bones.z });
  }
  resolveBossHit(world);
}

function updateBoss(world: World, realDt: number) {
  const { boss: b, player: p, tuning: t } = world;
  if (b.state === 'dead' || world.result) return;
  const dt = realDt * (b.enraged ? 1.15 : 1);
  b.time += dt;
  if (!world.arena) b.poise = Math.max(0, b.poise - 8 * dt);

  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const dist = Math.hypot(dx, dz);
  const turn = (rate: number) => {
    b.facing += clamp(angleDiff(Math.atan2(dx, dz), b.facing), -rate * dt, rate * dt);
  };
  const advance = (speed: number) => {
    const travel = Math.min(speed * dt, Math.max(0, dist - t.boss.radius - p.radius - 0.4));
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
        land(world);
      }
    }
  } else if (b.state === 'air') {
    const k = clamp(b.time / attack.air!, 0, 1);
    const from = b.leapFrom!;
    const to = b.leapTo!;
    b.x = from.x + (to.x - from.x) * k;
    b.z = from.z + (to.z - from.z) * k;
    if (b.time >= attack.air!) {
      land(world);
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
  const min = p.radius + t.boss.radius;
  if (dist < min) moveActor(world, p, (dx / dist) * (min - dist), (dz / dist) * (min - dist), p.radius);
}
