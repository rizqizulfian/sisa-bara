import * as THREE from 'three';
import { TUNING } from './sim/tuning.ts';
import { createWorld, step, attackShape } from './sim/world.ts';
import { createDuel, stepDuel } from './sim/duel.ts';
import { inIframes } from './sim/fighter.ts';
import type { Bout, Duel, FighterKind, GameEvent, Input, Player, PlayerId, Point, Tuning, World } from './sim/types.ts';
import { createStage } from './render/scene.ts';
import { createPost } from './render/post.ts';
import { createWarden } from './render/warden.ts';
import { createHero } from './render/hero.ts';
import { createRider } from './render/rider.ts';
import { createSkills } from './render/skills.ts';
import type { BlowName } from './render/hero-motion.ts';
import { cutDirection } from './render/hero-attacks.ts';
import { createEffects, createTelegraph, createSwordTrail } from './render/fx.ts';
import { createAudio } from './audio.ts';
import { createMusic } from './music.ts';
import type { GameMode } from './music.ts';
import { createInput, padOwners } from './input.ts';
import type { Controls } from './input.ts';

declare global {
  interface Window {
    /** Pegangan buat mengintip dunia dari konsol dan skrip uji. */
    game: { readonly world: World; readonly duel: Duel | null; start: () => void };
  }
}

const STEP = 1 / 120;
const STORAGE = 'sisa-bara.tuning.v1';
const LITE = 'sisa-bara.lite';
type Group = 'roll' | 'feel';
type Slider = { [G in Group]: [group: G, key: keyof Tuning[G], label: string, min: number, max: number, step: number] }[Group];
const SLIDERS: Slider[] = [
  ['roll', 'duration', 'durasi (s)', 0.35, 1, 0.01],
  ['roll', 'distance', 'jarak (m)', 2, 7, 0.1],
  ['roll', 'ease', 'ledakan awal', 1, 4, 0.1],
  ['roll', 'iframeStart', 'i-frame mulai (s)', 0, 0.2, 0.01],
  ['roll', 'iframeEnd', 'i-frame selesai (s)', 0.1, 0.7, 0.01],
  ['roll', 'cancelRoll', 'bisa roll lagi (s)', 0.2, 0.8, 0.01],
  ['roll', 'cancelAttack', 'bisa serang (s)', 0.2, 0.8, 0.01],
  ['roll', 'cost', 'biaya stamina', 0, 50, 1],
  ['feel', 'buffer', 'input buffer (s)', 0, 0.5, 0.01],
  ['feel', 'perfectWindow', 'jendela sempurna (s)', 0.05, 0.4, 0.01],
];

// Semua id di sini ada di index.html.
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const tuning = structuredClone(TUNING);
const knobs = (source: Tuning, group: Group): Record<string, number> => source[group];
let saved: Record<string, number> = {};
try {
  saved = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') ?? {};
} catch {
  // Simpanan rusak atau storage diblokir: pakai angka bawaan.
}
for (const [group, key] of SLIDERS) {
  const value = saved[`${group}.${key}`];
  if (Number.isFinite(value)) knobs(tuning, group)[key] = value;
}

const stage = createStage(canvas, tuning.arena.radius);
const { scene, camera, update: updateStage, adapt } = stage;
// Pemain 1 dan Pemain 2. Yang kedua cuma tampil di mode duel.
const wanderers = [createHero(), createHero('frost')];
const riders = [createRider(0, 'sun'), createRider(1, 'moon')];
const kinds: [FighterKind, FighterKind] = ['wanderer', 'wanderer'];
/** Badan yang sedang dipakai tiap pemain. */
const heroes = [...wanderers] as (ReturnType<typeof createHero> | ReturnType<typeof createRider>)[];
const models = [...wanderers, ...riders];
const warden = createWarden();
scene.add(...models.map(({ root }) => root), warden.root);
for (const { root } of models.slice(1)) root.visible = false;
const fx = createEffects(scene);
const skills = createSkills(scene, fx.emit);
const bladeTips = [new THREE.Vector3(), new THREE.Vector3()];
const telegraph = createTelegraph(scene);
const swordTrails = heroes.map(() => createSwordTrail(scene));
const bladeBase = new THREE.Vector3();
const bladeTip = new THREE.Vector3();
// Sentakan kamera searah pukulan, dan miring sedikit searah dodge.
const nudge = new THREE.Vector3();
let tilt = 0;
const heart = new THREE.Vector3();
const post = createPost({ ...stage, bodies: [...models.map(({ root }) => root), warden.root], heart });
post.compile();
const mood = { heat: 0, faint: 0, focus: 0 };
const audio = createAudio();
const music = createMusic();
const input = createInput(canvas);

let world = createWorld(tuning);
/** Terisi selama mode duel; `world` menganggur di belakangnya. */
let duel: Duel | null = null;
const wins = [0, 0];
let mode: GameMode = 'title';
type Screen = 'title' | 'setup' | 'paused' | 'lost' | 'won';
let screen: Screen = 'title';
let lock = true;
let camYaw = Math.PI;
let shake = 0;
let fovKick = 0;
const ghostClocks = [0, 0];
let endTimer = 0;
const camPos = new THREE.Vector3(0, 4, 13);
const camLook = new THREE.Vector3(0, 1, 0);

const TITLE = $('title').textContent;
const SUBTITLE = $('subtitle').textContent;

function showOverlay(next: Screen, title: string, subtitle: string, button: string, other = 'Ke judul') {
  screen = next;
  const overlay = $('overlay');
  overlay.hidden = false;
  overlay.className = next;
  $('title').textContent = title;
  $('subtitle').textContent = subtitle;
  $('start').textContent = button;
  $('other').textContent = other;
  const ended = next === 'lost' || next === 'won';
  $('controls').hidden = ended || duel !== null;
  $('duel-controls').hidden = ended || duel === null;
  $('picks').hidden = next !== 'setup' && next !== 'title';
  $('rider-help').hidden = ended || duel === null;
  // Roll Pemain 1 ada di Space: tombol yang terfokus bakal kepencet sebelum hasilnya kebaca.
  if (ended && duel) $('start').blur();
  else $('start').focus();
}

/** Tampilkan badan sesuai karakter pilihan. */
function wear() {
  for (const { root } of models) root.visible = false;
  for (const i of [0, 1]) {
    const playing = i === 0 || duel !== null;
    const mounted = kinds[i] === 'rider';
    heroes[i] = mounted ? riders[i] : wanderers[i];
    heroes[i].root.visible = playing;
    $(`pick-${i + 1}`).textContent = `${duel ? `Player ${i + 1}` : 'Karakter'}: ${mounted ? 'Raja Berkuda' : 'Pengembara'}`;
    $(`skills-${i + 1}`).hidden = !playing || !mounted;
  }
  $('pick-2').hidden = duel === null;
  $('solo-skills').hidden = kinds[0] !== 'rider';
}

/** Pindah antara lawan boss (`null`) dan duel. */
function setDuel(next: Duel | null) {
  duel = next;
  const on = next !== null;
  wear();
  warden.root.visible = !on;
  $('vitals-2').hidden = $('tag-1').hidden = $('tag-2').hidden = !on;
  $('boss').hidden = on;
  document.body.classList.toggle('duel', on);
}

function toTitle() {
  setDuel(null);
  reset();
  mode = 'title';
  $('hud').hidden = true;
  showOverlay('title', TITLE, SUBTITLE, 'Lawan boss', 'Duel 2 pemain');
}

function toSetup() {
  wins.fill(0);
  setDuel(createDuel(tuning, kinds));
  reset();
  showOverlay('setup', 'Duel', '', 'Mulai duel');
}

function start() {
  audio.unlock();
  if (duel ? duel.result !== null : world.result) reset();
  mode = 'play';
  $('overlay').hidden = true;
  $('hud').hidden = false;
  $('start').blur();
}

function reset() {
  if (duel) duel = createDuel(tuning, kinds);
  else world = createWorld(tuning, undefined, kinds[0]);
  lock = true;
  camYaw = Math.PI;
  endTimer = 0;
  pending.fill(NO_TAPS);
  for (const id of CALLS) $(id).getAnimations().forEach((a) => a.cancel());
  if (duel) aimDuelCamera(duel, 1);
}

for (const i of [0, 1]) {
  $(`pick-${i + 1}`).addEventListener('click', () => {
    kinds[i] = kinds[i] === 'rider' ? 'wanderer' : 'rider';
    wins.fill(0);
    wear();
    reset();
  });
}
$('start').addEventListener('click', start);
$('other').addEventListener('click', () => {
  audio.unlock();
  if (screen === 'title') toSetup();
  else toTitle();
});

const CALLS = ['call', 'call-1', 'call-2'];
function call(text: string, color: string, slot = 'call') {
  const el = $(slot);
  el.textContent = text;
  el.style.color = color;
  el.getAnimations().forEach((a) => a.cancel());
  el.animate(
    [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0', offset: 0.12 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }],
    { duration: 900, easing: 'ease-out' },
  );
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
function flash(color: string, strength: number, duration: number) {
  if (calm.matches) return;
  const el = $('flash');
  el.style.setProperty('--flash', color);
  el.animate([{ opacity: strength }, { opacity: 0 }], { duration, easing: 'ease-out' });
}

/** Penunjuk di layar: dari sisi mana serangannya datang. */
function showSource(x: number, z: number, color: string) {
  const { player: p } = world;
  const bearing = Math.atan2(x - p.x, z - p.z) - camYaw;
  const el = $('from');
  el.style.setProperty('--from', color);
  el.style.rotate = `${-bearing}rad`;
  el.getAnimations().forEach((a) => a.cancel());
  el.animate([{ opacity: 1, scale: 1.08 }, { opacity: 0.9, scale: 1, offset: 0.35 }, { opacity: 0, scale: 1 }], { duration: 800, easing: 'ease-out' });
}

/** Dorongan dari sumber serangan ke pemain. */
function struckByBoss() {
  const { player: p, boss: b } = world;
  const shape = attackShape(world);
  // Hantaman lingkaran mendorong dari pusatnya, sapuan dari badan boss.
  const origin = shape?.shape === 'circle' && Math.hypot(p.x - shape.x, p.z - shape.z) > 0.4 ? shape : b;
  const length = Math.hypot(p.x - origin.x, p.z - origin.z) || 1;
  return { origin, x: (p.x - origin.x) / length, z: (p.z - origin.z) / length };
}

const SPARK = { white: 0xfff0c8, gold: 0xffb04a, blood: 0xff5a48, guard: 0xffd98a };
const isBig = (event: GameEvent) => event.move === 'heavy' || event.move === 'attack3';

function showDodge(p: Player, rolling: boolean) {
  fx.kick(p.x, p.z, p.dirX, p.dirZ, rolling ? 11 : 7);
  fx.streaks(p.x, p.z, p.dirX, p.dirZ, 0x6f8fb4, rolling ? 11 : 6);
}

function showPerfect(p: Player) {
  fx.ring(p.x, p.z, 3, 0xbfe6ff, 0.55);
  fx.ghost(heroes[p.id].root, 0x9fd8ff, 0.8);
  fx.streaks(p.x, p.z, p.dirX, p.dirZ, 0xbfe6ff, 18);
}

/** Tebasan `p` masuk. `depth` = jarak dari pusat badan lawan ke permukaannya. */
function showHit(p: Player, event: GameEvent, depth: number, y: number) {
  const big = isBig(event);
  const dir = cutDirection(new THREE.Vector3(), p.cut, p.facing);
  // Titik kena ada di permukaan yang menghadap penyerang. Event `hit` selalu membawa posisi.
  const x = event.x! - Math.sin(p.facing) * depth;
  const z = event.z! - Math.cos(p.facing) * depth;
  fx.cut(x, y, z, dir, SPARK.white, big ? 1.9 : 1.2);
  fx.spray(x, y, z, dir, SPARK.gold, big ? 30 : 16, big ? 1.25 : 0.9);
  nudge.copy(dir).multiplyScalar(big ? 0.32 : 0.16);
  shake = Math.max(shake, big ? 0.14 : 0.06);
  return dir;
}

function showParry(p: Player) {
  const x = p.x + Math.sin(p.facing) * 0.6;
  const z = p.z + Math.cos(p.facing) * 0.6;
  heroes[p.id].parry();
  const away = new THREE.Vector3(Math.sin(p.facing), 0.25, Math.cos(p.facing));
  fx.spray(x, 1.2, z, away, 0xfff0c0, 34, 1.3);
  nudge.copy(away).multiplyScalar(0.3);
  fx.ring(x, z, 1.6, SPARK.guard, 0.35);
  shake = Math.max(shake, 0.2);
  return away;
}

function showBlock(p: Player, push: Point, blow: BlowName | null, broken: boolean) {
  heroes[p.id].guardHit(push.x, push.z, p.facing, blow, broken);
  // Percikan mental balik ke arah penyerang.
  fx.spray(p.x - push.x * 0.55, 1.2, p.z - push.z * 0.55, { x: -push.x, y: 0.3, z: -push.z }, SPARK.guard, 22);
  nudge.set(push.x * 0.25, 0, push.z * 0.25);
  shake = Math.max(shake, 0.1);
}

function showHurt(p: Player, push: Point, blow: BlowName | null) {
  heroes[p.id].hit(push.x, push.z, p.facing, blow);
  fx.cut(p.x, 1.15, p.z, { x: -push.z, y: -0.35, z: push.x }, SPARK.blood, 1.3);
  fx.spray(p.x, 1.1, p.z, { x: push.x, y: 0.2, z: push.z }, SPARK.blood, 20);
}

function showNoStamina(id: string) {
  $(id).parentElement!.animate([{ outlineColor: '#e0776b', outlineWidth: '3px' }, {}], { duration: 350 });
}

function react(event: GameEvent) {
  const { player: p, boss: b } = world;
  // Windup slam diacak dan lebih cepat saat enrage, jadi durasinya ikut dikirim.
  audio.play(event.type, event.type === 'windup' ? { ...event, windup: b.windup / (b.enraged ? 1.15 : 1) } : event);
  if (event.type === 'roll' || event.type === 'backstep') {
    const rolling = event.type === 'roll';
    showDodge(p, rolling);
    // Positif kalau dodge-nya ke kanan layar.
    const rightward = p.dirZ * Math.sin(camYaw) - p.dirX * Math.cos(camYaw);
    tilt = rightward * (rolling ? 0.045 : 0.02);
    fovKick = rolling ? 6 : 3;
  } else if (event.type === 'perfect') {
    call('SEMPURNA', '#bfe6ff');
    flash('#9fd8ff', 0.85, 500);
    showPerfect(p);
    fovKick = -5;
  } else if (event.type === 'evade') {
    fx.sparks(p.x, 1, p.z, 0x9fd8ff, 6);
  } else if (event.type === 'hit' && event.by) {
    const from = event.by === 'flame' ? p : event;
    const gap = Math.hypot(b.x - from.x!, b.z - from.z!) || 1;
    const dir = new THREE.Vector3((b.x - from.x!) / gap, 0.2, (b.z - from.z!) / gap);
    warden.hit(dir, event.by === 'flame' ? 1.5 : 0.35);
    fx.spray(b.x - dir.x * 0.75, 1.3, b.z - dir.z * 0.75, dir, event.by === 'flame' ? FIRE[0] : SPARK.white, event.by === 'flame' ? 30 : 8);
  } else if (event.type === 'hit') {
    const dir = showHit(p, event, 0.75, event.move === 'heavy' ? 1.9 : 1.55);
    warden.hit(dir, isBig(event) ? 1.5 : 0.85);
  } else if (event.type === 'parry') {
    call('TANGKIS', '#ffe2a3');
    flash('#ffd98a', 0.6, 350);
    warden.hit(showParry(p), 1.7);
    showSource(b.x, b.z, '#ffd98a');
  } else if (event.type === 'block' || event.type === 'guardbreak') {
    const push = struckByBoss();
    showBlock(p, push, b.attack, event.type === 'guardbreak');
    showSource(push.origin.x, push.origin.z, '#ffd98a');
    if (event.type === 'guardbreak') call('PERISAI JEBOL', '#e0776b');
  } else if (event.type === 'hurt') {
    flash('#c0201a', 0.9, 450);
    const push = struckByBoss();
    showHurt(p, push, b.attack);
    showSource(push.origin.x, push.origin.z, '#ff3b30');
    nudge.set(push.x * 0.45, -0.1, push.z * 0.45);
    shake = 0.2;
  } else if (event.type === 'strike') {
    const shape = attackShape(world)!;
    if (b.attack === 'slam' || b.attack === 'leap') {
      fx.dust(shape.x, shape.z, 30, 5);
      fx.ring(shape.x, shape.z, shape.range, 0xffa14a);
      shake = Math.max(shake, 0.28);
    } else if (b.attack === 'nova') {
      fx.ring(shape.x, shape.z, shape.range, 0xff5a1f, 0.6);
      fx.ring(shape.x, shape.z, shape.range * 0.7, 0xffd08a, 0.45);
      shake = 0.3;
    }
  } else if (event.type === 'nostamina') showNoStamina('stamina');
  else if (event.type === 'early') call('KECEPETAN', '#e8b15c');
  else if (event.type === 'late') call('TELAT', '#e0776b');
  else if (event.type === 'stagger') call('GOYAH, HAJAR', '#e8c56a');
  else if (event.type === 'enrage') call('BARANYA MENYALA', '#ff7a4d');
  else if (event.type === 'bones') {
    // Dihajar boss, jadi baranya merah dan pecahannya menjauh dari boss.
    const gap = Math.hypot(event.x! - b.x, event.z! - b.z) || 1;
    skills.shatter(1, event.x!, event.z!, { x: (event.x! - b.x) / gap, z: (event.z! - b.z) / gap });
  } else showSkill(world, event, p, b, 'call');
}

const FIRE = [0xff7a1c, 0x35b6ff];
const SKILL_NAMES = ['TEBASAN API', 'DUEL KEHORMATAN', 'PASUKAN TENGKORAK'];

/** Skill Raja Berkuda, sama di duel dan lawan boss. */
function showSkill(bout: Bout, event: GameEvent, p: Player, foe: Point, slot: string) {
  if (event.type === 'cast') {
    call(SKILL_NAMES[p.skill], '#ffd54a', slot);
    fx.ring(p.x, p.z, 1.8, FIRE[p.id], 0.5);
  } else if (event.type === 'flame') {
    skills.flame(p);
    flash(p.id ? '#5ab4ff' : '#ff8a2a', 0.55, 380);
    // Kamera terdorong searah tebasannya.
    nudge.set(Math.sin(p.facing) * 0.5, -0.05, Math.cos(p.facing) * 0.5);
    shake = Math.max(shake, 0.25);
  } else if (event.type === 'arena') {
    skills.enclose(bout, p, foe);
    fx.dust(event.x!, event.z!, 24, 6);
    shake = Math.max(shake, 0.3);
  } else if (event.type === 'army') {
    skills.raise(bout, p);
    fx.dust(p.x, p.z, 30, 6);
    fovKick = 7;
    shake = 0.45;
  }
}

/** Sama seperti `react`, tapi layarnya milik berdua: tulisan muncul di sisi pemainnya. */
function reactDuel(bout: Duel, event: GameEvent) {
  const { fighters } = bout;
  audio.play(event.type, event);
  const who = event.who!;
  const p = fighters[who];
  const foe = fighters[1 - who];
  const slot = `call-${who + 1}`;
  const gap = Math.hypot(p.x - foe.x, p.z - foe.z) || 1;
  const push = { x: (p.x - foe.x) / gap, z: (p.z - foe.z) / gap };
  if (event.type === 'roll' || event.type === 'backstep') showDodge(p, event.type === 'roll');
  else if (event.type === 'perfect') {
    call('SEMPURNA', '#bfe6ff', slot);
    flash('#9fd8ff', 0.5, 400);
    showPerfect(p);
  } else if (event.type === 'evade') fx.sparks(p.x, 1, p.z, 0x9fd8ff, 6);
  else if (event.type === 'hit') showHit(p, event, 0.3, 1.25);
  else if (event.type === 'bones') skills.shatter(who, event.x!, event.z!, { x: Math.sin(p.facing), z: Math.cos(p.facing) });
  else if (event.type === 'hurt') showHurt(p, push, foe.cut);
  else if (event.type === 'parry') {
    call('TANGKIS', '#ffe2a3', slot);
    flash('#ffd98a', 0.4, 350);
    showParry(p);
    heroes[foe.id].hit(-push.x, -push.z, foe.facing, null);
  } else if (event.type === 'block' || event.type === 'guardbreak') {
    showBlock(p, push, foe.cut, event.type === 'guardbreak');
    if (event.type === 'guardbreak') call('PERISAI JEBOL', '#e0776b', slot);
  } else if (event.type === 'nostamina') showNoStamina(who ? 'stamina-2' : 'stamina');
  else if (event.type === 'early') call('KECEPETAN', '#e8b15c', slot);
  else if (event.type === 'late') call('TELAT', '#e0776b', slot);
  else showSkill(bout, event, p, foe, slot);
}

// Layar judul: kamera di depan si Pengembara, biar wajahnya kelihatan.
function showcase() {
  const { player: p } = world;
  const wide = innerWidth > 760;
  const sway = calm.matches ? 0 : Math.sin(performance.now() / 4200) * 0.22;
  const angle = p.facing + 0.42 + sway;
  // Raja Berkuda lebih besar, jadi kameranya mundur dan naik.
  const scale = p.kind === 'rider' ? 1.65 : 1;
  const distance = (wide ? 3.3 : 4.6) * scale;
  camera.position.set(p.x + Math.sin(angle) * distance, 1.55 * scale, p.z + Math.cos(angle) * distance);
  // Geser titik pandang supaya karakternya ada di kanan, teks di kiri.
  const aside = wide ? 0.8 * scale : 0;
  camera.lookAt(p.x - Math.cos(angle) * aside, (wide ? 1.1 : 1.9) * (p.kind === 'rider' ? 1.4 : 1), p.z + Math.sin(angle) * aside);
  camera.fov = 42;
  camera.updateProjectionMatrix();
}

/** Kamera duel dari samping, mundur secukupnya supaya dua-duanya selalu kelihatan. `settle` 1 = langsung di tempat. */
function aimDuelCamera({ fighters: [one, two] }: Duel, settle: number) {
  const dx = two.x - one.x;
  const dz = two.z - one.z;
  const gap = Math.hypot(dx, dz);
  // Dari dua sisi yang mungkin, pilih yang terdekat: roll menembus lawan ga memutar layar.
  const across = Math.atan2(dx, dz) + Math.PI / 2;
  const diff = Math.atan2(Math.sin(across - camYaw), Math.cos(across - camYaw));
  const turn = Math.abs(diff) > Math.PI / 2 ? diff - Math.sign(diff) * Math.PI : diff;
  // Saat berdempetan arahnya gampang loncat, jadi kameranya ikut pelan-pelan.
  camYaw += turn * (settle === 1 ? 1 : settle * 0.28 * Math.min(1, gap / 3));

  const sin = Math.sin(camYaw);
  const cos = Math.cos(camYaw);
  const wide = Math.abs(dx * cos - dz * sin) / 2;
  const deep = Math.abs(dx * sin + dz * cos) / 2;
  const slope = Math.tan(THREE.MathUtils.degToRad(55 / 2)) * camera.aspect;
  const distance = Math.min(34, Math.max(6.2, (wide + 1.4) / (slope * 0.82) + deep));
  const x = (one.x + two.x) / 2;
  const z = (one.z + two.z) / 2;
  camPos.lerp(new THREE.Vector3(x - sin * distance, 1.5 + distance * 0.3, z - cos * distance), settle);
  camLook.lerp(new THREE.Vector3(x, 1.05, z), settle);
}

function updateCamera(turn: number, dt: number) {
  if (duel) aimDuelCamera(duel, Math.min(0.99, dt * 8));
  else if (mode === 'title') {
    showcase();
    return;
  } else followPlayer(turn, dt);

  camera.position.copy(camPos);
  if (shake > 0.002 && !calm.matches) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
  }
  shake *= Math.exp(-dt * 11);
  if (!calm.matches) camera.position.add(nudge);
  nudge.multiplyScalar(Math.exp(-dt * 12));
  camera.lookAt(camLook);
  if (!calm.matches) camera.rotateZ(-tilt);
  tilt *= Math.exp(-dt * 6);
  fovKick *= Math.exp(-dt * 7);
  camera.fov = 55 + (calm.matches ? 0 : fovKick);
  camera.updateProjectionMatrix();
  // Posisi label di layar dihitung dari matriks ini sebelum gambarnya dibuat.
  camera.updateMatrixWorld();
}

function followPlayer(turn: number, dt: number) {
  const { player: p, boss: b } = world;
  const locked = lock && b.state !== 'dead';
  if (locked) {
    const want = Math.atan2(b.x - p.x, b.z - p.z);
    const diff = Math.atan2(Math.sin(want - camYaw), Math.cos(want - camYaw));
    const near = Math.min(1, Math.hypot(b.x - p.x, b.z - p.z) / 3);
    camYaw += diff * Math.min(1, dt * 7 * near);
  } else camYaw -= turn;

  const bias = locked ? 0.38 : 0;
  // Di atas kuda badannya menutupi boss, jadi kameranya lebih mundur dan tinggi.
  const [back, height, eye] = p.kind === 'rider' ? [8, 5.6, 1.6] : [6.4, 4.4, 1.25];
  const wantPos = new THREE.Vector3(p.x - Math.sin(camYaw) * back, height, p.z - Math.cos(camYaw) * back);
  const wantLook = new THREE.Vector3(p.x + (b.x - p.x) * bias, eye, p.z + (b.z - p.z) * bias);
  camPos.lerp(wantPos, Math.min(1, dt * 9));
  camLook.lerp(wantLook, Math.min(1, dt * 12));
}

const marker = new THREE.Vector3();
function pin(el: HTMLElement, x: number, y: number, z: number, visible: boolean) {
  marker.set(x, y, z).project(camera);
  el.hidden = !visible || marker.z > 1;
  if (!el.hidden) el.style.translate = `${((marker.x + 1) / 2) * innerWidth}px ${((1 - marker.y) / 2) * innerHeight}px`;
}

/** Titik kecil di badan boss selama lock-on menyala; nama di atas kepala saat duel. */
function updateMarkers() {
  const { boss: b } = world;
  pin($('lockon'), b.x, 1.9, b.z, !duel && lock && b.state !== 'dead' && b.state !== 'air');
  duel?.fighters.forEach((p) => pin($(`tag-${p.id + 1}`), p.x, p.kind === 'rider' ? 3.15 : 2.35, p.z, p.state !== 'dead'));
}

const percent = (v: number, max: number) => `${(v / max) * 100}%`;
function showVitals(p: Player, limits: Tuning['player'], suffix: string) {
  $(`hp${suffix}`).style.width = $(`hp-lag${suffix}`).style.width = percent(p.hp, limits.hp);
  $(`stamina${suffix}`).style.width = percent(p.stamina, limits.stamina);
}

function updateHud() {
  const { player: p, boss: b } = world;
  if (duel) {
    showVitals(duel.fighters[0], duel.tuning.player, '');
    showVitals(duel.fighters[1], duel.tuning.player, '-2');
    wins.forEach((count, i) => ($(`wins-${i + 1}`).textContent = String(count)));
    if (screen === 'setup' && mode === 'title') {
      const { one, two } = padOwners();
      $('subtitle').textContent = one ? 'Dua gamepad tersambung, satu buat tiap pemain.'
        : two ? 'Gamepad tersambung, dipegang Player 2.'
        : 'Berbagi keyboard, atau sambungkan gamepad.';
    }
  } else {
    showVitals(p, tuning.player, '');
    $('boss-hp').style.width = $('boss-lag').style.width = percent(b.hp, tuning.boss.hp);
  }

  for (const { id, kind, cooldowns } of duel?.fighters ?? [p]) {
    if (kind !== 'rider') continue;
    $(`skills-${id + 1}`).querySelectorAll('i').forEach((el, i) => {
      const left = cooldowns[i];
      el.classList.toggle('ready', left <= 0);
      el.textContent = left > 0 ? String(Math.ceil(left)) : el.dataset.key!;
    });
  }

  if ($('panel').hidden) return;
  const { iframeStart, iframeEnd, duration } = tuning.roll;
  $('iframes').style.left = percent(Math.min(iframeStart, duration), duration);
  $('iframes').style.width = percent(Math.max(0, Math.min(iframeEnd, duration) - iframeStart), duration);
  const roller = (duel?.fighters ?? [p]).find(({ state }) => state === 'roll');
  $('playhead').style.left = percent(roller ? Math.min(roller.time, duration) : 0, duration);
}

function buildPanel() {
  const box = $('sliders');
  box.replaceChildren();
  for (const [group, key, label, min, max, stepSize] of SLIDERS) {
    const row = document.createElement('label');
    const value = document.createElement('output');
    const slider = document.createElement('input');
    Object.assign(slider, { type: 'range', min, max, step: stepSize, value: knobs(tuning, group)[key] });
    value.textContent = String(knobs(tuning, group)[key]);
    slider.addEventListener('input', () => {
      knobs(tuning, group)[key] = saved[`${group}.${key}`] = Number(slider.value);
      value.textContent = slider.value;
      try {
        localStorage.setItem(STORAGE, JSON.stringify(saved));
      } catch {
        // Tanpa storage, angkanya tetap berlaku sampai halaman ditutup.
      }
    });
    row.append(label, value, slider);
    box.append(row);
  }
}

$('reset').addEventListener('click', () => {
  saved = {};
  try {
    localStorage.removeItem(STORAGE);
  } catch {
    // Sama seperti di atas.
  }
  for (const [group, key] of SLIDERS) knobs(tuning, group)[key] = knobs(TUNING, group)[key];
  buildPanel();
});
buildPanel();

const lite = $<HTMLInputElement>('lite');
try {
  lite.checked = localStorage.getItem(LITE) === '1';
} catch {
  // Storage diblokir: mulai dengan efek penuh.
}
stage.quality.lite = lite.checked;
lite.addEventListener('change', () => {
  stage.quality.lite = lite.checked;
  try {
    localStorage.setItem(LITE, lite.checked ? '1' : '0');
  } catch {
    // Pilihannya tetap berlaku sampai halaman ditutup.
  }
});

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  showOverlay('paused', 'Jeda', 'Tarik napas dulu.', 'Lanjut');
}
addEventListener('blur', pause);
addEventListener('gamepaddisconnected', pause);

let last = performance.now();
let accumulator = 0;
// Tombol yang dipencet tapi belum sempat masuk ke satu langkah simulasi.
const NO_TAPS: Pick<Input, 'dodge' | 'attack' | 'heavy' | 'skill'> = { dodge: false, attack: false, heavy: false };
const pending = [NO_TAPS, NO_TAPS];

function toInput(controls: Controls, i: number): Input {
  // Atas selalu berarti menjauh dari kamera.
  const sin = Math.sin(camYaw);
  const cos = Math.cos(camYaw);
  return {
    ...pending[i],
    move: { x: sin * controls.y - cos * controls.x, z: cos * controls.y + sin * controls.x },
    sprint: controls.sprint, guard: controls.guard, lock: duel ? true : lock,
  };
}

function advance(players: Controls[], dt: number) {
  players.forEach(({ dodge, attack, heavy, skill }, i) => {
    const was = pending[i];
    pending[i] = { dodge: was.dodge || dodge, attack: was.attack || attack, heavy: was.heavy || heavy, skill: skill ?? was.skill };
  });
  accumulator += dt;
  while (accumulator >= STEP) {
    const inputs = players.map(toInput);
    if (duel) for (const event of stepDuel(duel, [inputs[0], inputs[1]], STEP)) reactDuel(duel, event);
    else step(world, inputs[0], STEP).forEach(react);
    pending.fill(NO_TAPS);
    accumulator -= STEP;
  }
}

function endDuel(result: PlayerId | 'draw') {
  if (result !== 'draw') wins[result]++;
  const title = result === 'draw' ? 'SERI' : `PLAYER ${result + 1} MENANG`;
  showOverlay('won', title, `Skor ${wins[0]} : ${wins[1]}. Enter buat tanding lagi.`, 'Tanding lagi');
}

function frame(now: number) {
  adapt((now - last) / 1000);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const { players, turn, taps } = input.read(dt, duel !== null);
  // Keyboard dipakai berdua: tombol R dan T gampang kesenggol di tengah duel.
  const busy = duel !== null && mode === 'play';

  if (taps.has('panel') && !busy) $('panel').hidden = !$('panel').hidden;
  if (taps.has('lock')) lock = !lock;
  if (taps.has('mute')) call(music.toggleMute() ? 'MUSIK MATI' : 'MUSIK NYALA', '#b8b1a4');
  if (mode !== 'play' && taps.has('switch')) {
    // Arah gamepad memutar fokus di antara tombol yang sedang tampil.
    const buttons = [...$('overlay').querySelectorAll('button')].filter((button) => button.offsetParent);
    buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1) % buttons.length]?.focus();
  }
  if (mode !== 'play' && taps.has('confirm')) {
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && $('overlay').contains(focused)) focused.click();
    else start();
  } else if (taps.has('pause')) {
    if (mode === 'title' && screen === 'setup') toTitle();
    else pause();
  }
  if (taps.has('retry') && mode !== 'title' && !busy) {
    reset();
    start();
  }

  if (mode === 'play') {
    advance(players, dt);
    const result = duel ? duel.result : world.result;
    if (result !== null) {
      endTimer += dt;
      if (endTimer > 1.7) {
        mode = 'over';
        if (duel?.result != null) endDuel(duel.result);
        else if (world.result === 'lost') showOverlay('lost', 'KAMU PADAM', 'Enter atau R buat bangkit lagi.', 'Bangkit');
        else showOverlay('won', 'BARA KEMBALI', 'Penjaga Abu tumbang.', 'Lawan lagi');
      }
    }
  }

  const { player, boss: b } = world;
  const bout: Bout = duel ?? world;
  const fighters = duel ? duel.fighters : [player];
  music.update(mode, duel
    ? { result: duel.result === null ? null : 'won', enraged: false, windup: false }
    : { result: world.result, enraged: b.enraged, windup: b.state === 'windup' });
  const frozen = mode === 'paused' || bout.stop > 0;
  const animDt = frozen ? 0 : dt * (bout.slow > 0 ? tuning.feel.perfectScale : 1);
  fighters.forEach((p, i) => {
    const hero = heroes[i];
    hero.pose(p, bout.tuning, animDt, duel ? duel.fighters[1 - i] : b);
    hero.edge(bladeBase, bladeTip);
    const cutting = p.state === 'attack' && hero.cutting();
    const strong = p.move === 'heavy' || p.move === 'attack3';
    swordTrails[i](animDt, cutting || (p.state === 'cast' && hero.cutting()), bladeBase, bladeTip, strong || p.state === 'cast' ? FIRE[i] : 0xd8e8ff);
    bladeTips[i].copy(bladeTip);

    ghostClocks[i] -= animDt;
    if (inIframes(bout, p) && ghostClocks[i] <= 0) {
      fx.ghost(hero.root, bout.slow > 0 ? 0x9fd8ff : 0x8fa8c8);
      ghostClocks[i] = 0.055;
    }
  });
  // Jejak pedang Pemain 2 dibiarkan habis sendiri kalau duelnya ditinggal.
  if (!duel) swordTrails[1](dt, false, bladeBase, bladeTip, 0);
  audio.update(bout, fighters, animDt);
  skills.update(fighters.some(({ kind }) => kind === 'rider') || duel ? bout : null, fighters, bladeTips, animDt);

  if (!duel) warden.pose(b, animDt, player);
  const show = !duel && $<HTMLInputElement>('show-hitbox').checked && (b.state === 'windup' || b.state === 'air' || b.state === 'active');
  telegraph(show ? attackShape(world) : null, b.state === 'windup' ? b.time / b.windup : 1);

  updateStage(now / 1000);
  fx.update(animDt);
  updateCamera(turn, dt);
  updateHud();
  updateMarkers();
  // Tanpa boss, cahaya baranya di kabut disimpan jauh di bawah arena.
  if (duel) heart.set(0, -1000, 0);
  else heart.set(b.x + Math.sin(b.facing) * 0.5, 1.9, b.z + Math.cos(b.facing) * 0.5);
  const settle = 1 - Math.exp(-dt * 5);
  const bossAlive = !duel && b.state !== 'dead';
  mood.heat += (((bossAlive && b.enraged) || bout.army.some(({ owner }) => owner === 0) ? 1 : 0) - mood.heat) * settle;
  mood.faint += ((duel ? 0 : Math.max(0, 1 - player.hp / (tuning.player.hp * 0.35))) - mood.faint) * settle;
  mood.focus += ((bout.slow > 0 ? 1 : 0) - mood.focus) * (1 - Math.exp(-dt * 18));
  if (bossAlive) fx.embers(b.x, 1.9, b.z, animDt, b.enraged ? 34 : 9);
  const quick = models.map((model) => fighters.some((p) => heroes[p.id] === model && ['attack', 'cast', 'roll', 'backstep', 'hurt'].includes(p.state)));
  post.render(now / 1000, frozen ? 0 : dt, mood, [...quick, !duel && (b.state === 'air' || b.state === 'active')], !calm.matches);
  requestAnimationFrame(frame);
}

window.game = { get world() { return world; }, get duel() { return duel; }, start };
wear();
requestAnimationFrame(frame);
