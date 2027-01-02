// Duel Pemain 1 lawan Pemain 2: dua Pengembara dengan gerakan yang sama persis.
import { DUEL, RIDER } from './tuning.ts';
import { angleDiff, block, blocks, createFighter, emit, hurt, inIframes, isDodge, moveActor, press, reaches, setState, updateFighter } from './fighter.ts';
import type { Duel, FighterKind, GameEvent, Input, Player, Point, Skeleton, Tuning } from './types.ts';

const STILL: Input = { move: { x: 0, z: 0 }, dodge: false, attack: false, heavy: false, sprint: false, guard: false, lock: true };

export function createDuel(base: Tuning, kinds: readonly [FighterKind, FighterKind] = ['wanderer', 'wanderer']): Duel {
  // `roll` dan `feel` tetap objek yang sama, jadi panel tuning ikut berlaku di sini.
  const tuning: Tuning = {
    ...base,
    player: { ...base.player, hp: DUEL.hp },
    hurt: { ...base.hurt, cancelRoll: DUEL.hurtCancelRoll },
  };
  return {
    tuning,
    clock: 0,
    stop: 0,
    slow: 0,
    slowed: 0,
    result: null,
    events: [],
    arena: null,
    army: [],
    fighters: [createFighter(tuning, 0, -DUEL.start, 0, Math.PI / 2, kinds[0]), createFighter(tuning, 1, DUEL.start, 0, -Math.PI / 2, kinds[1])],
  };
}

export function stepDuel(duel: Duel, inputs: readonly [Input, Input], dt: number): GameEvent[] {
  duel.events = [];
  const [one, two] = duel.fighters;
  const over = duel.result !== null;
  if (!over) {
    press(duel, one, inputs[0]);
    press(duel, two, inputs[1]);
    for (const p of duel.fighters) {
      const { skill } = inputs[p.id];
      if (skill !== undefined && p.kind === 'rider') p.wanted = { skill, at: duel.clock };
    }
  }
  if (duel.stop > 0) {
    duel.stop -= dt;
    return duel.events;
  }

  const { perfectScale } = duel.tuning.feel;
  const slow = duel.slow > 0;
  if (slow) duel.slow -= dt;
  duel.clock += dt;

  const advance = (p: Player, foe: Player) => {
    if (p.state === 'dead') {
      p.time += dt;
      return null;
    }
    const own = !slow ? dt : dt * (duel.slowed === p.id ? perfectScale : perfectScale + (1 - perfectScale) * 0.6);
    if (!over) startSkill(duel, p, foe, own);
    const cutting = updateFighter(duel, p, { x: foe.x, z: foe.z, radius: foe.radius }, over ? STILL : inputs[p.id], own);
    return cutting ? { opening: p.time - own < duel.tuning[p.move].activeStart } : null;
  };
  // Dua-duanya bergerak dulu, baru dihitung siapa yang kena: tebasan barengan sama-sama masuk.
  const first = advance(one, two);
  const second = advance(two, one);
  if (!over) {
    if (first) strike(duel, one, two, first.opening);
    if (second) strike(duel, two, one, second.opening);
    release(duel, one, two);
    release(duel, two, one);
    cutArmy(duel);
    marchArmy(duel, slow ? dt * perfectScale : dt);
    if (one.hp <= 0 || two.hp <= 0) finish(duel);
  }
  separate(duel);
  if (duel.arena) {
    duel.arena.left -= dt;
    if (duel.arena.left <= 0 || duel.result !== null) duel.arena = null;
    else for (const body of duel.fighters) keepInside(duel.arena, body, body.radius);
  }
  return duel.events;
}

function strike(duel: Duel, p: Player, foe: Player, opening: boolean) {
  const { tuning: t } = duel;
  const move = t[p.move];
  if (opening) p.evaded = false;
  const dodging = inIframes(duel, foe);

  if (opening && dodging && foe.time <= t.feel.perfectWindow && isDodge(foe.state) &&
      reaches(duel, p, { x: foe.fromX, z: foe.fromZ }, foe.radius)) {
    p.hitDone = true;
    foe.stamina = Math.min(t.player.stamina, foe.stamina + t[foe.state].cost);
    foe.regenWait = 0;
    duel.slow = t.feel.perfectSlow;
    duel.slowed = p.id;
    emit(duel, 'perfect', { who: foe.id });
    return;
  }

  if (!reaches(duel, p, foe, foe.radius)) return;
  if (dodging) {
    if (!p.evaded) emit(duel, 'evade', { who: foe.id });
    p.evaded = true;
    return;
  }
  // Rentetan penuh sudah masuk: yang kena dikasih kesempatan berdiri.
  if (foe.state === 'hurt' && foe.chain >= DUEL.maxChain) return;

  p.hitDone = true;
  if (blocks(duel, foe, p)) {
    if (p.move !== 'heavy' && foe.parryArmed && foe.time < t.guard.parryWindow) {
      foe.parryArmed = false;
      duel.stop = t.feel.parryStop;
      duel.slow = t.feel.parrySlow;
      duel.slowed = p.id;
      emit(duel, 'parry', { who: foe.id });
      stun(p, foe, DUEL.parryStun);
    } else if (block(duel, foe, move.damage) && foe.hp > 0) stun(foe, p, DUEL.breakStun);
    return;
  }

  foe.hp = Math.max(0, foe.hp - move.damage);
  foe.chain = foe.state === 'hurt' ? foe.chain + 1 : 1;
  foe.hitAt = duel.clock;
  duel.stop = t.feel.hitStop;
  if (duel.clock - foe.dodgeAt < 0.9) emit(duel, 'early', { who: foe.id });
  emit(duel, 'hit', { who: p.id, damage: move.damage, move: p.move, x: foe.x, z: foe.z });
  emit(duel, 'hurt', { who: foe.id, damage: move.damage });
  if (!unshakable(foe)) hurt(foe, p, t.hurt.duration);
}

/** Ultimate ga bisa diputus: tetap luka, tapi rapalannya jalan terus. */
const unshakable = (p: Player) => p.state === 'cast' && p.skill === 2;

/** Terbuka lebar setelah ditangkis atau perisainya jebol. */
function stun(p: Player, from: Player, seconds: number) {
  p.chain = 0;
  hurt(p, from, seconds);
}

function finish(duel: Duel) {
  const [one, two] = duel.fighters;
  for (const p of duel.fighters) {
    if (p.hp > 0) continue;
    setState(p, 'dead');
    emit(duel, 'death', { who: p.id });
  }
  duel.slow = 0;
  for (const bones of duel.army) crumble(bones);
  duel.result = one.hp > 0 ? 0 : two.hp > 0 ? 1 : 'draw';
}

// Saat roll, badan lawan bisa ditembus. Selain itu dua-duanya sama-sama terdorong.
function separate(duel: Duel) {
  const [one, two] = duel.fighters;
  if ([one, two].some((p) => isDodge(p.state) || p.state === 'dead')) return;
  const dx = two.x - one.x;
  const dz = two.z - one.z;
  const dist = Math.hypot(dx, dz);
  const overlap = one.radius + two.radius - dist;
  if (overlap <= 0) return;
  // Persis bertumpuk: pisahkan ke samping.
  const x = dist ? dx / dist : 1;
  const z = dist ? dz / dist : 0;
  moveActor(duel, one, (-x * overlap) / 2, (-z * overlap) / 2, one.radius);
  moveActor(duel, two, (x * overlap) / 2, (z * overlap) / 2, two.radius);
}

function startSkill(duel: Duel, p: Player, foe: Player, dt: number) {
  p.cooldowns.forEach((left, i) => (p.cooldowns[i] = Math.max(0, left - dt)));
  const queued = p.wanted;
  if (!queued) return;
  if (duel.clock - queued.at > duel.tuning.feel.buffer) {
    p.wanted = null;
    return;
  }
  const free = p.state === 'idle' || p.state === 'run' || p.state === 'guard' ||
    (p.state === 'attack' && p.time >= duel.tuning[p.move].cancelAttack);
  if (!free || p.cooldowns[queued.skill] > 0) return;
  p.wanted = null;
  p.buffered = null;
  p.skill = queued.skill;
  p.cooldowns[p.skill] = RIDER.skills[p.skill].cooldown;
  p.facing = Math.atan2(foe.x - p.x, foe.z - p.z);
  p.hitDone = false;
  setState(p, 'cast');
  emit(duel, 'cast', { who: p.id });
}

/** Keluarkan efek skill saat waktunya, lalu akhiri rapalannya. */
function release(duel: Duel, p: Player, foe: Player) {
  if (p.state !== 'cast') return;
  const timing = RIDER.skills[p.skill];
  if (!p.hitDone && p.time >= timing.release) {
    p.hitDone = true;
    if (p.skill === 0) flame(duel, p, foe);
    else if (p.skill === 1) {
      const near = Math.hypot(foe.x - p.x, foe.z - p.z) <= RIDER.honor.reach;
      if (near && !inIframes(duel, foe)) enclose(duel, p, foe, RIDER.honor);
    } else {
      // Ultimate: arena, api, dan pasukan sekaligus.
      enclose(duel, p, foe, RIDER.ultimate);
      flame(duel, p, foe);
      raise(duel, p, foe);
    }
  }
  if (p.time >= timing.duration) setState(p, 'idle');
}

/** Serangan skill: bisa di-roll atau ditahan perisai, tapi ga bisa ditangkis. */
function wound(duel: Duel, foe: Player, from: Point, damage: number, stunFor: number) {
  if (foe.state === 'dead') return;
  if (inIframes(duel, foe)) {
    emit(duel, 'evade', { who: foe.id });
    return;
  }
  if (blocks(duel, foe, from)) {
    if (block(duel, foe, damage) && foe.hp > 0) hurt(foe, from, DUEL.breakStun);
    return;
  }
  foe.hp = Math.max(0, foe.hp - damage);
  foe.hitAt = duel.clock;
  emit(duel, 'hurt', { who: foe.id, damage });
  if (unshakable(foe)) return;
  foe.chain = 1;
  hurt(foe, from, stunFor);
}

function flame(duel: Duel, p: Player, foe: Player) {
  const { damage, range, arc } = RIDER.flame;
  emit(duel, 'flame', { who: p.id, x: p.x, z: p.z });
  const off = Math.abs(angleDiff(Math.atan2(foe.x - p.x, foe.z - p.z), p.facing));
  if (Math.hypot(foe.x - p.x, foe.z - p.z) > range + foe.radius || off > (arc * Math.PI) / 360) return;
  duel.stop = duel.tuning.feel.hurtStop;
  wound(duel, foe, p, damage, duel.tuning.hurt.duration);
}

function keepInside(circle: Point & { radius: number }, body: Point, radius: number) {
  const dx = body.x - circle.x;
  const dz = body.z - circle.z;
  const dist = Math.hypot(dx, dz);
  const limit = circle.radius - radius;
  if (dist <= limit) return;
  body.x = circle.x + (dx / dist) * limit;
  body.z = circle.z + (dz / dist) * limit;
}

function enclose(duel: Duel, p: Player, foe: Player, { radius, time }: { radius: number; time: number }) {
  // Pusatnya di antara keduanya, tapi lingkarannya tetap utuh di dalam pelataran.
  const centre = { x: (p.x + foe.x) / 2, z: (p.z + foe.z) / 2 };
  keepInside({ x: 0, z: 0, radius: duel.tuning.arena.radius }, centre, radius);
  duel.arena = { ...centre, radius, left: time };
  emit(duel, 'arena', { who: p.id, x: centre.x, z: centre.z });
}

function raise(duel: Duel, p: Player, foe: Player) {
  const { count } = RIDER.army;
  duel.army = duel.army.filter((bones) => bones.owner !== p.id);
  for (let i = 0; i < count; i++) {
    const angle = ((i + 0.5) / count) * Math.PI * 2;
    const at = { x: foe.x + Math.sin(angle) * 3, z: foe.z + Math.cos(angle) * 3 };
    if (duel.arena) keepInside(duel.arena, at, 0.4);
    duel.army.push({ ...at, id: p.id * count + i, owner: p.id, facing: angle + Math.PI, state: 'rise', time: -i * 0.15, age: 0, strikes: RIDER.army.strikes });
  }
  emit(duel, 'army', { who: p.id });
}

function crumble(bones: Skeleton) {
  if (bones.state !== 'dead') setState(bones, 'dead');
}

/** Tebasan lawan merobohkan tengkorak yang kena. */
function cutArmy(duel: Duel) {
  for (const p of duel.fighters) {
    if (p.state !== 'attack') continue;
    const move = duel.tuning[p.move];
    if (p.time < move.activeStart || p.time > move.activeEnd) continue;
    for (const bones of duel.army) {
      if (bones.owner === p.id || bones.state === 'dead' || !reaches(duel, p, bones, 0.4)) continue;
      crumble(bones);
      emit(duel, 'bones', { who: p.id, x: bones.x, z: bones.z });
    }
  }
}

function marchArmy(duel: Duel, dt: number) {
  const army = RIDER.army;
  for (const bones of duel.army) {
    const foe = duel.fighters[1 - bones.owner];
    bones.time += dt;
    bones.age += dt;
    if (bones.state === 'dead') continue;
    if (bones.age >= army.life) {
      crumble(bones);
      continue;
    }
    const dx = foe.x - bones.x;
    const dz = foe.z - bones.z;
    const dist = Math.hypot(dx, dz);
    const reach = army.reach + foe.radius;
    if (bones.state === 'rise') {
      if (bones.time >= army.rise) setState(bones, 'walk');
    } else if (bones.state === 'walk') {
      bones.facing = Math.atan2(dx, dz);
      if (dist <= reach) setState(bones, 'windup');
      else moveActor(duel, bones, (dx / dist) * army.speed * dt, (dz / dist) * army.speed * dt, 0.4);
    } else if (bones.state === 'windup') {
      if (bones.time < army.windup) continue;
      // Yang lagi terhuyung ga ditimpa lagi, jadi pasukan ga bisa mengunci.
      if (dist <= reach + 0.3 && foe.state !== 'hurt') wound(duel, foe, bones, army.damage, army.stun);
      bones.strikes--;
      setState(bones, 'recover');
    } else if (bones.time >= army.recover) {
      if (bones.strikes > 0) setState(bones, 'walk');
      else crumble(bones);
    }
  }
  duel.army = duel.army.filter((bones) => bones.state !== 'dead' || bones.time < army.fade);
}
