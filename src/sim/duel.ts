// Duel Pemain 1 lawan Pemain 2: dua Pengembara dengan gerakan yang sama persis.
import { DUEL, RIDER } from './tuning.ts';
import { block, blocks, createFighter, emit, hurt, inIframes, isDodge, moveActor, press, reaches, setState, updateFighter } from './fighter.ts';
import { crumble, disband, holdArena, marchArmy, releaseSkill, startSkill, unshakable } from './skills.ts';
import type { Duel, FighterKind, GameEvent, Input, Player, Point, Tuning } from './types.ts';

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
    for (const [p, foe] of [[one, two], [two, one]]) releaseSkill(duel, p, foe, inIframes(duel, foe), () => burn(duel, p, foe));
    cutArmy(duel);
  }
  // Setelah duel selesai pasukannya sudah rontok semua; di sini tinggal dihabiskan.
  marchArmy(duel, slow ? dt * perfectScale : dt, (bones) => duel.fighters[1 - bones.owner], (bones) => {
    const foe = duel.fighters[1 - bones.owner];
    // Yang lagi terhuyung ga ditimpa lagi, jadi pasukan ga bisa mengunci.
    if (foe.state !== 'hurt') wound(duel, foe, bones, RIDER.army.damage, RIDER.army.stun);
  });
  if (!over && (one.hp <= 0 || two.hp <= 0)) finish(duel);
  separate(duel);
  holdArena(duel, duel.fighters.map((p) => ({ at: p, radius: p.radius })), dt);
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
  disband(duel);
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

function burn(duel: Duel, p: Player, foe: Player) {
  duel.stop = duel.tuning.feel.hurtStop;
  wound(duel, foe, p, RIDER.flame.damage, duel.tuning.hurt.duration);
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
