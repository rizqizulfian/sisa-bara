import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING } from '../src/sim/tuning.js';
import { createWorld, step, startBossAttack } from '../src/sim/world.js';

const STEP = 1 / 120;
const IDLE = { move: { x: 0, z: 0 }, dodge: false, attack: false, sprint: false, lock: false };

// Boss diam kecuali tes yang nyuruh menyerang.
function setup(change = () => {}) {
  const tuning = structuredClone(TUNING);
  change(tuning);
  const world = createWorld(tuning, () => 0);
  world.boss.wait = Infinity;
  return world;
}

function faceOff(world) {
  Object.assign(world.player, { x: 0, z: -1.5, facing: Math.PI });
  Object.assign(world.boss, { x: 0, z: -4, facing: 0 });
}

function run(world, seconds, input = {}) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const once = i === 0;
    events.push(...step(world, { ...IDLE, ...input, dodge: once && !!input.dodge, attack: once && !!input.attack }, STEP));
  }
  return events.map((e) => e.type);
}

test('roll covers its distance and ends', () => {
  const world = setup();
  run(world, STEP, { dodge: true, move: { x: 1, z: 0 } });
  run(world, 0.8);
  assert.equal(world.player.state, 'idle');
  assert.ok(Math.abs(world.player.x - TUNING.roll.distance) < 0.25, `x=${world.player.x}`);
});

test('dodge without a direction is a backstep', () => {
  const world = setup();
  const events = run(world, 0.5, { dodge: true });
  assert.ok(events.includes('backstep'));
  assert.ok(world.player.z > 6, 'moved away from where the player was facing');
});

test('a sweep hits a player who stands still', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  const events = run(world, 1.1);
  assert.ok(events.includes('hurt'));
  assert.equal(world.player.hp, TUNING.player.hp - 28);
});

test('rolling just before the strike is a perfect dodge', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, world.boss.windup - 0.1);
  const events = run(world, 0.5, { dodge: true, move: { x: 0, z: 1 } });
  assert.ok(events.includes('perfect'), events.join());
  assert.equal(world.player.hp, TUNING.player.hp);
  assert.equal(world.player.stamina, TUNING.player.stamina);
});

test('rolling too early gets caught after the i-frames', () => {
  const world = setup((t) => (t.roll.distance = 0));
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, world.boss.windup - 0.5);
  const events = run(world, 0.7, { dodge: true, move: { x: 0, z: 1 } });
  assert.ok(events.includes('early'), events.join());
  assert.ok(world.player.hp < TUNING.player.hp);
});

test('a dodge pressed during a swing is buffered until it can cancel', () => {
  const world = setup();
  run(world, 0.2, { attack: true });
  assert.equal(world.player.state, 'attack');
  const events = run(world, 0.2, { dodge: true, move: { x: 1, z: 0 } });
  assert.ok(events.includes('roll'), events.join());
});

test('no stamina, no roll', () => {
  const world = setup();
  world.player.stamina = 0;
  world.player.regenWait = 1;
  const events = run(world, 0.2, { dodge: true, move: { x: 1, z: 0 } });
  assert.ok(events.includes('nostamina'));
  assert.ok(!events.includes('roll'));
});

test('a swing damages the boss once, and the last hit wins', () => {
  const world = setup();
  faceOff(world);
  run(world, 0.8, { attack: true });
  assert.equal(world.boss.hp, TUNING.boss.hp - TUNING.attack.damage);
  world.boss.hp = 1;
  const events = run(world, 0.8, { attack: true });
  assert.ok(events.includes('win'));
  assert.equal(world.result, 'won');
});

test('a raised shield takes most of a frontal hit, paid in stamina', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  const events = run(world, 1.1, { guard: true });
  assert.ok(events.includes('block'), events.join());
  assert.ok(!events.includes('hurt'));
  assert.equal(world.player.hp, TUNING.player.hp - Math.round(28 * TUNING.guard.damageScale));
  assert.ok(world.player.stamina < TUNING.player.stamina);
});

test('the shield does not cover the back', () => {
  const world = setup();
  faceOff(world);
  world.player.facing = 0;
  startBossAttack(world, 'sweep');
  const events = run(world, 1.1, { guard: true });
  assert.ok(events.includes('hurt'), events.join());
});

test('blocking without enough stamina breaks the guard', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, world.boss.windup - 0.1, { guard: true });
  world.player.stamina = 5;
  const events = run(world, 0.2, { guard: true });
  assert.ok(events.includes('guardbreak'), events.join());
  assert.equal(world.player.state, 'hurt');
});
