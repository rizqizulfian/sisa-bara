import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RIDER, TUNING } from '../src/sim/tuning.ts';
import type { CutName, Input, Point, Tuning, World } from '../src/sim/types.ts';
import { createWorld, step, startBossAttack } from '../src/sim/world.ts';

const STEP = 1 / 120;
const IDLE: Input = { move: { x: 0, z: 0 }, dodge: false, attack: false, heavy: false, sprint: false, guard: false, lock: false };

// Boss diam kecuali tes yang nyuruh menyerang.
function setup(change: (tuning: Tuning) => void = () => {}) {
  const tuning = structuredClone(TUNING);
  change(tuning);
  const world = createWorld(tuning, () => 0);
  world.boss.wait = Infinity;
  return world;
}

function faceOff(world: World) {
  Object.assign(world.player, { x: 0, z: -1.5, facing: Math.PI });
  Object.assign(world.boss, { x: 0, z: -4, facing: 0 });
}

function run(world: World, seconds: number, input: Partial<Input> = {}) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const once = i === 0;
    events.push(...step(world, { ...IDLE, ...input, dodge: once && !!input.dodge, attack: once && !!input.attack, heavy: once && !!input.heavy }, STEP));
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

test('three presses chain into a combo that ends in a thrust', () => {
  const world = setup();
  faceOff(world);
  run(world, 0.5, { attack: true });
  assert.equal(world.player.move, 'attack');
  run(world, 0.5, { attack: true });
  assert.equal(world.player.move, 'attack2');
  run(world, 1, { attack: true });
  assert.equal(world.player.move, 'attack3');
  const { attack, attack2, attack3 } = TUNING;
  assert.equal(world.boss.hp, TUNING.boss.hp - attack.damage - attack2.damage - attack3.damage);
});

test('a heavy attack lands late and hard, and two of them stagger', () => {
  const world = setup();
  faceOff(world);
  run(world, 0.4, { heavy: true });
  assert.equal(world.boss.hp, TUNING.boss.hp);
  run(world, 0.8);
  assert.equal(world.boss.hp, TUNING.boss.hp - TUNING.heavy.damage);
  const events = run(world, 1.2, { heavy: true });
  assert.ok(events.includes('stagger'), events.join());
});

test('raising the shield just before a sweep parries it', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, world.boss.windup - 0.08);
  const events = run(world, 0.3, { guard: true });
  assert.ok(events.includes('parry'), events.join());
  assert.equal(world.player.hp, TUNING.player.hp);
  assert.equal(world.player.stamina, TUNING.player.stamina);
  assert.ok(world.boss.poise > 0);
});

test('tapping the shield again right away does not parry', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, world.boss.windup - 0.2, { guard: true });
  run(world, 0.1);
  const events = run(world, 0.3, { guard: true });
  assert.ok(events.includes('block'), events.join());
  assert.ok(!events.includes('parry'));
});

test('a slam can be blocked but not parried', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'slam');
  run(world, world.boss.windup - 0.08);
  const events = run(world, 0.3, { guard: true });
  assert.ok(events.includes('block'), events.join());
  assert.ok(!events.includes('parry'));
});

test('an attack just after a roll is still a roll attack, later it is not', () => {
  const world = setup();
  const move = { x: 1, z: 0 };
  run(world, STEP, { dodge: true, move });
  run(world, TUNING.roll.cancelMove + 0.03, { move });
  assert.equal(world.player.state, 'run');
  run(world, STEP, { attack: true, move });
  assert.equal(world.player.move, 'rollAttack');
  run(world, 1.5);
  run(world, STEP, { attack: true });
  assert.equal(world.player.move, 'attack');
});

test('a buffered roll keeps its direction after the stick is released', () => {
  const world = setup();
  run(world, 0.2, { attack: true });
  run(world, STEP, { dodge: true, move: { x: 1, z: 0 } });
  const events = run(world, 0.3);
  assert.ok(events.includes('roll'), events.join());
  assert.equal(world.player.dirX, 1);
});

test('the shield can cut a swing short once it has landed', () => {
  const world = setup();
  run(world, 0.2, { attack: true });
  run(world, 0.25, { guard: true });
  assert.equal(world.player.state, 'guard');
});

test('holding sprint on an empty bar still lets stamina come back', () => {
  const world = setup();
  world.player.stamina = 1;
  run(world, 1, { sprint: true, move: { x: 1, z: 0 } });
  assert.ok(world.player.stamina > 10, `stamina=${world.player.stamina}`);
  assert.equal(world.player.speed, TUNING.player.runSpeed);
});

test('a clean hit knocks the player away from the boss', () => {
  const world = setup();
  faceOff(world);
  startBossAttack(world, 'sweep');
  run(world, 1.1);
  assert.ok(world.player.z > -1.1, `z=${world.player.z}`);
});

// Pemain menghadap -z ke boss: kiri = -x, maju = -z.
const HELD: [string, Point, CutName[]][] = [
  ['neutral', { x: 0, z: 0 }, ['downLeft', 'upRight', 'turnLeft']],
  ['left', { x: -1, z: 0 }, ['left', 'downLeft', 'turnLeft']],
  ['right', { x: 1, z: 0 }, ['right', 'downRight', 'turnRight']],
  ['forward', { x: 0, z: -1 }, ['down', 'up', 'thrust']],
  ['back', { x: 0, z: 1 }, ['upLeft', 'downRight', 'upLeft']],
];
for (const [name, move, cuts] of HELD) {
  test(`holding ${name} under lock-on picks the cut at every combo step`, () => {
    const world = setup();
    faceOff(world);
    const seen: CutName[] = [];
    for (let i = 0; i < 3; i++) {
      run(world, 0.38, { attack: true, move, lock: true });
      seen.push(world.player.cut);
      if (i < 2) assert.equal(world.player.state, 'attack');
    }
    assert.deepEqual(seen, cuts);
  });
}

test('without lock-on the cut is judged against the facing before the turn', () => {
  const world = setup();
  faceOff(world);
  run(world, STEP, { attack: true, move: { x: -1, z: 0 } });
  assert.equal(world.player.cut, 'left');
  assert.ok(Math.abs(Math.sin(world.player.facing) + 1) < 1e-6, 'turned toward the stick');
});

test('a queued attack remembers the direction held when it was pressed', () => {
  const world = setup();
  faceOff(world);
  run(world, 0.2, { attack: true, lock: true });
  run(world, STEP, { attack: true, move: { x: 1, z: 0 }, lock: true });
  // Ditambah jeda kena, tebasan kedua baru mulai setelah ini.
  run(world, 0.28, { lock: true });
  assert.equal(world.player.move, 'attack2');
  assert.equal(world.player.cut, 'downRight');
});

test('a heavy attack keeps its own cut', () => {
  const world = setup();
  faceOff(world);
  run(world, STEP, { heavy: true, move: { x: -1, z: 0 }, lock: true });
  assert.equal(world.player.cut, 'cleave');
});

// --- Raja Berkuda lawan boss ---
function mounted(gap = 3) {
  const world = createWorld(structuredClone(TUNING), () => 0, 'rider');
  world.boss.wait = Infinity;
  Object.assign(world.boss, { x: 0, z: 0 });
  Object.assign(world.player, { x: 0, z: gap, facing: Math.PI, cooldowns: [0, 0, 0] });
  return world;
}
const cast = (world: World, skill: 0 | 1 | 2) => step(world, { ...IDLE, skill }, STEP);

test('the wanderer has no skills against the boss', () => {
  const world = setup();
  cast(world, 0);
  assert.equal(world.player.state, 'idle');
});

test('the flame slash burns the boss and shakes its balance', () => {
  const world = mounted();
  cast(world, 0);
  run(world, RIDER.skills[0].release + 0.05);
  assert.equal(world.boss.hp, TUNING.boss.hp - RIDER.flame.damage);
  assert.ok(world.boss.poise > RIDER.poise.flame - 2);
});

test('the honor ring holds the boss and stops it from steadying itself', () => {
  const world = mounted();
  world.boss.poise = 50;
  cast(world, 1);
  run(world, 1);
  const { arena, boss } = world;
  assert.ok(arena);
  const before = boss.poise;
  run(world, 1);
  assert.equal(boss.poise, before);
  boss.x = 18;
  run(world, STEP);
  assert.ok(Math.hypot(boss.x - arena.x, boss.z - arena.z) <= arena.radius - TUNING.boss.radius + 1e-6);
  run(world, RIDER.honor.time);
  assert.equal(world.arena, null);
});

test('the skeleton army chips away at the boss', () => {
  const world = mounted();
  cast(world, 2);
  const events = run(world, 5);
  assert.ok(events.includes('army') && events.includes('arena'));
  assert.ok(world.boss.hp <= TUNING.boss.hp - RIDER.flame.damage - RIDER.army.damage * 5, `hp=${world.boss.hp}`);
});

test('a boss attack crushes the skeletons in its way', () => {
  const world = mounted(1.8);
  world.army.push({ id: 0, owner: 0, x: 0.8, z: 1.5, facing: Math.PI, state: 'walk', time: 0, age: 0, strikes: 2 });
  startBossAttack(world, 'sweep');
  assert.ok(run(world, 1).includes('bones'));
});

test('the ultimate is not interrupted by a boss hit', () => {
  const world = mounted(1.8);
  startBossAttack(world, 'sweep');
  cast(world, 2);
  const events = run(world, 1.3);
  assert.ok(events.includes('hurt') && events.includes('army'), events.join());
});

test('an ultimate from across the hall does not drag the boss over', () => {
  const world = mounted(18);
  cast(world, 2);
  const events = run(world, 1.3);
  assert.ok(events.includes('army') && !events.includes('arena'));
  assert.ok(Math.hypot(world.boss.x, world.boss.z) < 1);
});

test('the army falls apart once the boss is down', () => {
  const world = mounted();
  world.boss.hp = RIDER.flame.damage;
  cast(world, 2);
  run(world, RIDER.skills[2].release + 0.1);
  assert.equal(world.result, 'won');
  run(world, RIDER.army.fade + 0.1);
  assert.equal(world.army.length, 0);
});
