import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DUEL, RIDER, TUNING } from '../src/sim/tuning.ts';
import { createDuel, stepDuel } from '../src/sim/duel.ts';
import type { Duel, EventName, Input, PlayerId } from '../src/sim/types.ts';

const STEP = 1 / 120;
const IDLE: Input = { move: { x: 0, z: 0 }, dodge: false, attack: false, heavy: false, sprint: false, guard: false, lock: true };

/** Berhadapan di tengah arena: Pemain 1 di kiri (-x), Pemain 2 di kanan. */
function setup(gap = 1.6) {
  const duel = createDuel(structuredClone(TUNING));
  duel.fighters[0].x = -gap / 2;
  duel.fighters[1].x = gap / 2;
  return duel;
}

function run(duel: Duel, seconds: number, one: Partial<Input> = {}, two: Partial<Input> = {}) {
  const seen: [EventName, PlayerId | undefined][] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const inputs = [one, two].map((input) => (i ? { ...IDLE, ...input, dodge: false, attack: false, heavy: false } : { ...IDLE, ...input }));
    for (const event of stepDuel(duel, [inputs[0], inputs[1]], STEP)) seen.push([event.type, event.who]);
  }
  return seen;
}
const has = (seen: [EventName, PlayerId | undefined][], type: EventName, who: PlayerId) => seen.some(([t, w]) => t === type && w === who);

for (const who of [0, 1] as const) {
  test(`player ${who + 1} can hurt the other one`, () => {
    const duel = setup();
    const swing = { attack: true };
    const seen = run(duel, 0.5, who ? {} : swing, who ? swing : {});
    const foe = (1 - who) as PlayerId;
    assert.ok(has(seen, 'hit', who) && has(seen, 'hurt', foe));
    assert.equal(duel.fighters[foe].hp, DUEL.hp - TUNING.attack.damage);
    assert.equal(duel.fighters[who].hp, DUEL.hp);
  });
}

test('a swing out of reach hits nobody', () => {
  const duel = setup(8);
  run(duel, 0.8, { attack: true });
  assert.equal(duel.fighters[1].hp, DUEL.hp);
});

test('swinging at the same moment hurts both', () => {
  const duel = setup();
  run(duel, 0.5, { attack: true }, { attack: true });
  assert.deepEqual(duel.fighters.map((p) => p.hp), [DUEL.hp - 16, DUEL.hp - 16]);
});

test('a raised shield blocks a swing', () => {
  const duel = setup();
  const seen = run(duel, 0.5, { attack: true }, { guard: true });
  assert.ok(has(seen, 'block', 1));
  assert.equal(duel.fighters[1].hp, DUEL.hp - Math.round(16 * TUNING.guard.damageScale));
});

test('a timed shield parries a light swing and leaves the attacker open', () => {
  const duel = setup();
  run(duel, 0.12, { attack: true });
  const seen = run(duel, 0.3, {}, { guard: true });
  assert.ok(has(seen, 'parry', 1));
  assert.equal(duel.fighters[0].state, 'hurt');
  assert.equal(duel.fighters[0].hp, DUEL.hp);
  assert.equal(duel.fighters[1].hp, DUEL.hp);
});

test('a heavy swing cannot be parried', () => {
  const duel = setup();
  run(duel, TUNING.heavy.activeStart - 0.08, { heavy: true });
  const seen = run(duel, 0.3, {}, { guard: true });
  assert.ok(has(seen, 'block', 1) && !has(seen, 'parry', 1));
});

test('rolling just before the blade lands is a perfect dodge', () => {
  const duel = setup();
  run(duel, 0.12, { attack: true });
  const seen = run(duel, 0.4, {}, { dodge: true, move: { x: 1, z: 0 } });
  assert.ok(has(seen, 'perfect', 1));
  assert.equal(duel.fighters[1].hp, DUEL.hp);
  assert.equal(duel.slowed, 0);
});

test('after a full combo the victim cannot be hit again until standing', () => {
  const duel = setup();
  Object.assign(duel.fighters[1], { state: 'hurt', stun: 0.5, chain: DUEL.maxChain });
  run(duel, 0.4, { attack: true });
  assert.equal(duel.fighters[1].hp, DUEL.hp);
});

test('the last hit decides the winner', () => {
  const duel = setup();
  duel.fighters[1].hp = 1;
  const seen = run(duel, 0.5, { attack: true });
  assert.ok(has(seen, 'death', 1));
  assert.equal(duel.result, 0);
});

test('killing each other at once is a draw', () => {
  const duel = setup();
  for (const p of duel.fighters) p.hp = 1;
  run(duel, 0.5, { attack: true }, { attack: true });
  assert.equal(duel.result, 'draw');
});

test('the players cannot stand inside each other', () => {
  const duel = setup(0.2);
  run(duel, STEP);
  const [one, two] = duel.fighters;
  assert.ok(Math.hypot(one.x - two.x, one.z - two.z) >= TUNING.player.radius * 2 - 1e-6);
});

function mounted(gap = 3) {
  const duel = createDuel(structuredClone(TUNING), ['rider', 'wanderer']);
  duel.fighters[0].x = -gap / 2;
  duel.fighters[1].x = gap / 2;
  return duel;
}

test('only the rider has skills', () => {
  const duel = setup();
  run(duel, STEP, { skill: 0 });
  assert.equal(duel.fighters[0].state, 'idle');
});

test('the flame slash reaches further than a sword and then cools down', () => {
  const duel = mounted(4);
  const seen = run(duel, 1, { skill: 0 });
  assert.ok(has(seen, 'flame', 0) && has(seen, 'hurt', 1));
  assert.equal(duel.fighters[1].hp, DUEL.hp - RIDER.flame.damage);
  assert.ok(duel.fighters[0].cooldowns[0] > 0);
});

test('the honor duel keeps both players inside the ring until it ends', () => {
  const duel = mounted();
  run(duel, 1, { skill: 1 });
  assert.ok(duel.arena);
  run(duel, 3, {}, { move: { x: 1, z: 0 }, sprint: true });
  const { arena, fighters } = duel;
  assert.ok(arena && Math.hypot(fighters[1].x - arena.x, fighters[1].z - arena.z) <= arena.radius - fighters[1].radius + 1e-6);
  run(duel, RIDER.honor.time);
  assert.equal(duel.arena, null);
});

test('the ultimate starts locked, then raises an army that hurts the foe', () => {
  const duel = mounted();
  run(duel, STEP, { skill: 2 });
  assert.equal(duel.fighters[0].state, 'idle');
  duel.fighters[0].cooldowns[2] = 0;
  const seen = run(duel, 5, { skill: 2 });
  assert.ok(has(seen, 'army', 0) && has(seen, 'arena', 0));
  assert.ok(duel.fighters[1].hp < DUEL.hp - RIDER.flame.damage);
});

test('a sword swing knocks a skeleton down', () => {
  const duel = mounted(8);
  duel.army.push({ id: 0, owner: 0, x: duel.fighters[1].x - 1.2, z: 0, facing: 0, state: 'walk', time: 0, age: 0, strikes: 2 });
  const seen = run(duel, 0.5, {}, { attack: true });
  assert.ok(has(seen, 'bones', 1));
});
