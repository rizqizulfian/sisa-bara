// Tiga skill Raja Berkuda. Dipakai di duel maupun lawan boss; seberapa sakit dan
// siapa yang kena diputuskan di duel.ts dan world.ts.
import { RIDER } from './tuning.ts';
import { angleDiff, emit, moveActor, setState } from './fighter.ts';
import type { Bout, Foe, Player, Point, Skeleton } from './types.ts';

/** Ultimate ga bisa diputus: tetap luka, tapi rapalannya jalan terus. */
export const unshakable = (p: Player) => p.state === 'cast' && p.skill === 2;

export function startSkill(bout: Bout, p: Player, foe: Point, dt: number) {
  p.cooldowns.forEach((left, i) => (p.cooldowns[i] = Math.max(0, left - dt)));
  const queued = p.wanted;
  if (!queued) return;
  if (bout.clock - queued.at > bout.tuning.feel.buffer) {
    p.wanted = null;
    return;
  }
  const free = p.state === 'idle' || p.state === 'run' || p.state === 'guard' ||
    (p.state === 'attack' && p.time >= bout.tuning[p.move].cancelAttack);
  if (!free || p.cooldowns[queued.skill] > 0) return;
  p.wanted = null;
  p.buffered = null;
  p.skill = queued.skill;
  p.cooldowns[p.skill] = RIDER.skills[p.skill].cooldown;
  p.facing = Math.atan2(foe.x - p.x, foe.z - p.z);
  p.hitDone = false;
  setState(p, 'cast');
  emit(bout, 'cast', { who: p.id });
}

/**
 * Keluarkan efek skill saat waktunya, lalu akhiri rapalannya. `slips` = lawan sedang ga bisa
 * dikurung (roll atau di udara). `burn` dipanggil kalau apinya sampai ke lawan.
 */
export function releaseSkill(bout: Bout, p: Player, foe: Foe, slips: boolean, burn: () => void) {
  if (p.state !== 'cast') return;
  const timing = RIDER.skills[p.skill];
  if (!p.hitDone && p.time >= timing.release) {
    p.hitDone = true;
    const gap = Math.hypot(foe.x - p.x, foe.z - p.z);
    if (p.skill === 1 && gap <= RIDER.honor.reach && !slips) enclose(bout, p, foe, RIDER.honor);
    // Ultimate: arena, api, dan pasukan sekaligus. Kejauhan: arenanya ga jadi, sisanya tetap.
    if (p.skill === 2 && gap <= RIDER.ultimate.reach) enclose(bout, p, foe, RIDER.ultimate);
    if (p.skill !== 1) {
      const { range, arc } = RIDER.flame;
      emit(bout, 'flame', { who: p.id, x: p.x, z: p.z });
      const off = Math.abs(angleDiff(Math.atan2(foe.x - p.x, foe.z - p.z), p.facing));
      if (gap <= range + foe.radius && off <= (arc * Math.PI) / 360) burn();
    }
    if (p.skill === 2) raise(bout, p, foe);
  }
  if (p.time >= timing.duration) setState(p, 'idle');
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

function enclose(bout: Bout, p: Player, foe: Point, { radius, time }: { radius: number; time: number }) {
  // Pusatnya di antara keduanya, tapi lingkarannya tetap utuh di dalam pelataran.
  const centre = { x: (p.x + foe.x) / 2, z: (p.z + foe.z) / 2 };
  keepInside({ x: 0, z: 0, radius: bout.tuning.arena.radius }, centre, radius);
  bout.arena = { ...centre, radius, left: time };
  emit(bout, 'arena', { who: p.id, x: centre.x, z: centre.z });
}

function raise(bout: Bout, p: Player, foe: Point) {
  const { count } = RIDER.army;
  bout.army = bout.army.filter((bones) => bones.owner !== p.id);
  for (let i = 0; i < count; i++) {
    const angle = ((i + 0.5) / count) * Math.PI * 2;
    const at = { x: foe.x + Math.sin(angle) * 3, z: foe.z + Math.cos(angle) * 3 };
    keepInside(bout.arena ?? { x: 0, z: 0, radius: bout.tuning.arena.radius }, at, 0.4);
    bout.army.push({ ...at, id: p.id * count + i, owner: p.id, facing: angle + Math.PI, state: 'rise', time: -i * 0.15, age: 0, strikes: RIDER.army.strikes });
  }
  emit(bout, 'army', { who: p.id });
}

/** Lingkaran api menahan semua badan di dalamnya sampai waktunya habis. */
export function holdArena(bout: Bout, bodies: readonly { at: Point; radius: number }[], dt: number) {
  if (!bout.arena) return;
  bout.arena.left -= dt;
  if (bout.arena.left <= 0) bout.arena = null;
  else for (const { at, radius } of bodies) keepInside(bout.arena, at, radius);
}

export function crumble(bones: Skeleton) {
  if (bones.state !== 'dead') setState(bones, 'dead');
}

/** Pertarungan selesai: arena padam dan pasukannya rontok. */
export function disband(bout: Bout) {
  bout.arena = null;
  bout.army.forEach(crumble);
}

/** `bite` dipanggil tiap ayunan tengkorak yang sampai ke lawannya. */
export function marchArmy(bout: Bout, dt: number, foeOf: (bones: Skeleton) => Foe, bite: (bones: Skeleton) => void) {
  const army = RIDER.army;
  for (const bones of bout.army) {
    const foe = foeOf(bones);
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
      else moveActor(bout, bones, (dx / dist) * army.speed * dt, (dz / dist) * army.speed * dt, 0.4);
    } else if (bones.state === 'windup') {
      if (bones.time < army.windup) continue;
      bones.strikes--;
      setState(bones, 'recover');
      if (dist <= reach + 0.3) bite(bones);
    } else if (bones.time >= army.recover) {
      if (bones.strikes > 0) setState(bones, 'walk');
      else crumble(bones);
    }
  }
  bout.army = bout.army.filter((bones) => bones.state !== 'dead' || bones.time < army.fade);
}
