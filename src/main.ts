import * as THREE from 'three';
import { TUNING } from './sim/tuning.ts';
import { createWorld, step, invulnerable, attackShape } from './sim/world.ts';
import type { GameEvent, Tuning, World } from './sim/types.ts';
import { createStage } from './render/scene.ts';
import { createPost } from './render/post.ts';
import { createWarden } from './render/warden.ts';
import { createHero } from './render/hero.ts';
import { cutDirection } from './render/hero-attacks.ts';
import { createEffects, createTelegraph, createSwordTrail } from './render/fx.ts';
import { createAudio } from './audio.ts';
import { createMusic } from './music.ts';
import type { GameMode } from './music.ts';
import { createInput } from './input.ts';

declare global {
  interface Window {
    /** Pegangan buat mengintip dunia dari konsol dan skrip uji. */
    game: { readonly world: World; start: () => void };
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
const hero = createHero();
const warden = createWarden();
scene.add(hero.root, warden.root);
const fx = createEffects(scene);
const telegraph = createTelegraph(scene);
const swordTrail = createSwordTrail(scene);
const bladeBase = new THREE.Vector3();
const bladeTip = new THREE.Vector3();
// Sentakan kamera searah pukulan, dan miring sedikit searah dodge.
const nudge = new THREE.Vector3();
let tilt = 0;
const heart = new THREE.Vector3();
const post = createPost({ ...stage, bodies: [hero.root, warden.root], heart });
post.compile();
const mood = { heat: 0, faint: 0, focus: 0 };
const audio = createAudio();
const music = createMusic();
const input = createInput(canvas);

let world = createWorld(tuning);
let mode: GameMode = 'title';
let lock = true;
let camYaw = Math.PI;
let shake = 0;
let fovKick = 0;
let ghostClock = 0;
let endTimer = 0;
const camPos = new THREE.Vector3(0, 4, 13);
const camLook = new THREE.Vector3(0, 1, 0);

function showOverlay(state: 'paused' | 'lost' | 'won', title: string, subtitle: string, button: string) {
  const overlay = $('overlay');
  overlay.hidden = false;
  overlay.className = state;
  $('title').textContent = title;
  $('subtitle').textContent = subtitle;
  $('start').textContent = button;
  $('controls').hidden = state === 'lost' || state === 'won';
  $('start').focus();
}

function start() {
  audio.unlock();
  if (world.result) reset();
  mode = 'play';
  $('overlay').hidden = true;
  $('hud').hidden = false;
  $('start').blur();
}

function reset() {
  world = createWorld(tuning);
  lock = true;
  camYaw = Math.PI;
  endTimer = 0;
  $('call').getAnimations().forEach((a) => a.cancel());
}

$('start').addEventListener('click', start);

function call(text: string, color: string) {
  const el = $('call');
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
function struckFrom() {
  const { player: p, boss: b } = world;
  const shape = attackShape(world);
  // Hantaman lingkaran mendorong dari pusatnya, sapuan dari badan boss.
  const origin = shape?.shape === 'circle' && Math.hypot(p.x - shape.x, p.z - shape.z) > 0.4 ? shape : b;
  const length = Math.hypot(p.x - origin.x, p.z - origin.z) || 1;
  return { origin, x: (p.x - origin.x) / length, z: (p.z - origin.z) / length };
}

function react(event: GameEvent) {
  const { player: p, boss: b } = world;
  // Windup slam diacak dan lebih cepat saat enrage, jadi durasinya ikut dikirim.
  audio.play(event.type, event.type === 'windup' ? { ...event, windup: b.windup / (b.enraged ? 1.15 : 1) } : event);
  if (event.type === 'roll' || event.type === 'backstep') {
    const rolling = event.type === 'roll';
    fx.kick(p.x, p.z, p.dirX, p.dirZ, rolling ? 11 : 7);
    fx.streaks(p.x, p.z, p.dirX, p.dirZ, 0x6f8fb4, rolling ? 11 : 6);
    // Positif kalau dodge-nya ke kanan layar.
    const rightward = p.dirZ * Math.sin(camYaw) - p.dirX * Math.cos(camYaw);
    tilt = rightward * (rolling ? 0.045 : 0.02);
    fovKick = event.type === 'roll' ? 6 : 3;
  } else if (event.type === 'perfect') {
    call('SEMPURNA', '#bfe6ff');
    flash('#9fd8ff', 0.85, 500);
    fx.ring(p.x, p.z, 3, 0xbfe6ff, 0.55);
    fx.ghost(hero.root, 0x9fd8ff, 0.8);
    fx.streaks(p.x, p.z, p.dirX, p.dirZ, 0xbfe6ff, 18);
    fovKick = -5;
  } else if (event.type === 'evade') {
    fx.sparks(p.x, 1, p.z, 0x9fd8ff, 6);
  } else if (event.type === 'hit') {
    const big = event.move === 'heavy' || event.move === 'attack3';
    const dir = cutDirection(new THREE.Vector3(), p.cut, p.facing);
    // Titik kena ada di permukaan boss yang menghadap pemain. Event `hit` selalu membawa posisi.
    const x = event.x! - Math.sin(p.facing) * 0.75;
    const z = event.z! - Math.cos(p.facing) * 0.75;
    const y = event.move === 'heavy' ? 1.9 : 1.55;
    fx.cut(x, y, z, dir, 0xfff0c8, big ? 1.9 : 1.2);
    fx.spray(x, y, z, dir, 0xffb04a, big ? 30 : 16, big ? 1.25 : 0.9);
    warden.hit(dir, big ? 1.5 : 0.85);
    nudge.copy(dir).multiplyScalar(big ? 0.32 : 0.16);
    shake = Math.max(shake, big ? 0.14 : 0.06);
  } else if (event.type === 'parry') {
    const x = p.x + Math.sin(p.facing) * 0.6;
    const z = p.z + Math.cos(p.facing) * 0.6;
    hero.parry();
    call('TANGKIS', '#ffe2a3');
    flash('#ffd98a', 0.6, 350);
    const away = new THREE.Vector3(Math.sin(p.facing), 0.25, Math.cos(p.facing));
    fx.spray(x, 1.2, z, away, 0xfff0c0, 34, 1.3);
    warden.hit(away, 1.7);
    nudge.copy(away).multiplyScalar(0.3);
    showSource(b.x, b.z, '#ffd98a');
    fx.ring(x, z, 1.6, 0xffd98a, 0.35);
    shake = Math.max(shake, 0.2);
  } else if (event.type === 'block' || event.type === 'guardbreak') {
    const push = struckFrom();
    hero.guardHit(push.x, push.z, p.facing, b.attack, event.type === 'guardbreak');
    // Percikan mental balik ke arah penyerang.
    fx.spray(p.x - push.x * 0.55, 1.2, p.z - push.z * 0.55, { x: -push.x, y: 0.3, z: -push.z }, 0xffd98a, 22);
    showSource(push.origin.x, push.origin.z, '#ffd98a');
    nudge.set(push.x * 0.25, 0, push.z * 0.25);
    shake = Math.max(shake, 0.1);
    if (event.type === 'guardbreak') call('PERISAI JEBOL', '#e0776b');
  } else if (event.type === 'hurt') {
    flash('#c0201a', 0.9, 450);
    const push = struckFrom();
    hero.hit(push.x, push.z, p.facing, b.attack);
    fx.cut(p.x, 1.15, p.z, { x: -push.z, y: -0.35, z: push.x }, 0xff5a48, 1.3);
    fx.spray(p.x, 1.1, p.z, { x: push.x, y: 0.2, z: push.z }, 0xff5a48, 20);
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
  } else if (event.type === 'nostamina') {
    $('stamina').parentElement!.animate([{ outlineColor: '#e0776b', outlineWidth: '3px' }, {}], { duration: 350 });
  } else if (event.type === 'early') call('KECEPETAN', '#e8b15c');
  else if (event.type === 'late') call('TELAT', '#e0776b');
  else if (event.type === 'stagger') call('GOYAH, HAJAR', '#e8c56a');
  else if (event.type === 'enrage') call('BARANYA MENYALA', '#ff7a4d');
}

// Layar judul: kamera di depan si Pengembara, biar wajahnya kelihatan.
function showcase() {
  const { player: p } = world;
  const wide = innerWidth > 760;
  const sway = calm.matches ? 0 : Math.sin(performance.now() / 4200) * 0.22;
  const angle = p.facing + 0.42 + sway;
  const distance = wide ? 3.3 : 4.6;
  camera.position.set(p.x + Math.sin(angle) * distance, 1.55, p.z + Math.cos(angle) * distance);
  // Geser titik pandang supaya karakternya ada di kanan, teks di kiri.
  const aside = wide ? 0.8 : 0;
  camera.lookAt(p.x - Math.cos(angle) * aside, wide ? 1.1 : 1.9, p.z + Math.sin(angle) * aside);
  camera.fov = 42;
  camera.updateProjectionMatrix();
}

function updateCamera(turn: number, dt: number) {
  const { player: p, boss: b } = world;
  if (mode === 'title') {
    showcase();
    return;
  }
  const locked = lock && b.state !== 'dead';
  if (locked) {
    const want = Math.atan2(b.x - p.x, b.z - p.z);
    const diff = Math.atan2(Math.sin(want - camYaw), Math.cos(want - camYaw));
    const near = Math.min(1, Math.hypot(b.x - p.x, b.z - p.z) / 3);
    camYaw += diff * Math.min(1, dt * 7 * near);
  } else camYaw -= turn;

  const bias = locked ? 0.38 : 0;
  const wantPos = new THREE.Vector3(p.x - Math.sin(camYaw) * 6.4, 4.4, p.z - Math.cos(camYaw) * 6.4);
  const wantLook = new THREE.Vector3(p.x + (b.x - p.x) * bias, 1.25, p.z + (b.z - p.z) * bias);
  camPos.lerp(wantPos, Math.min(1, dt * 9));
  camLook.lerp(wantLook, Math.min(1, dt * 12));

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
}

const marker = new THREE.Vector3();
// Titik kecil di badan boss selama lock-on menyala.
function updateMarker() {
  const { boss: b } = world;
  const el = $('lockon');
  marker.set(b.x, 1.9, b.z).project(camera);
  el.hidden = !lock || b.state === 'dead' || b.state === 'air' || marker.z > 1;
  if (!el.hidden) el.style.translate = `${((marker.x + 1) / 2) * innerWidth}px ${((1 - marker.y) / 2) * innerHeight}px`;
}

function updateHud() {
  const { player: p, boss: b } = world;
  const percent = (v: number, max: number) => `${(v / max) * 100}%`;
  $('hp').style.width = $('hp-lag').style.width = percent(p.hp, tuning.player.hp);
  $('stamina').style.width = percent(p.stamina, tuning.player.stamina);
  $('boss-hp').style.width = $('boss-lag').style.width = percent(b.hp, tuning.boss.hp);

  if ($('panel').hidden) return;
  const { iframeStart, iframeEnd, duration } = tuning.roll;
  $('iframes').style.left = percent(Math.min(iframeStart, duration), duration);
  $('iframes').style.width = percent(Math.max(0, Math.min(iframeEnd, duration) - iframeStart), duration);
  $('playhead').style.left = percent(p.state === 'roll' ? Math.min(p.time, duration) : 0, duration);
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

let last = performance.now();
let accumulator = 0;
let pendingDodge = false;
let pendingAttack = false;
let pendingHeavy = false;

function frame(now: number) {
  adapt((now - last) / 1000);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const controls = input.read(dt);
  const { taps } = controls;

  if (taps.has('panel')) $('panel').hidden = !$('panel').hidden;
  if (taps.has('lock')) lock = !lock;
  if (taps.has('mute')) call(music.toggleMute() ? 'MUSIK MATI' : 'MUSIK NYALA', '#b8b1a4');
  if (mode !== 'play' && taps.has('confirm')) start();
  else if (taps.has('pause')) pause();
  if (taps.has('retry') && mode !== 'title') {
    reset();
    start();
  }

  if (mode === 'play') {
    // W selalu berarti menjauh dari kamera.
    const fx0 = Math.sin(camYaw);
    const fz0 = Math.cos(camYaw);
    const move = { x: fx0 * controls.y - fz0 * controls.x, z: fz0 * controls.y + fx0 * controls.x };
    pendingDodge ||= taps.has('dodge');
    pendingAttack ||= taps.has('attack');
    pendingHeavy ||= taps.has('heavy');
    accumulator += dt;
    while (accumulator >= STEP) {
      const events = step(world, { move, dodge: pendingDodge, attack: pendingAttack, heavy: pendingHeavy, sprint: controls.sprint, guard: controls.guard, lock }, STEP);
      pendingDodge = pendingAttack = pendingHeavy = false;
      events.forEach(react);
      accumulator -= STEP;
    }

    if (world.result) {
      endTimer += dt;
      if (endTimer > 1.7) {
        mode = 'over';
        if (world.result === 'lost') showOverlay('lost', 'KAMU PADAM', 'Enter atau R buat bangkit lagi.', 'Bangkit');
        else showOverlay('won', 'BARA KEMBALI', 'Penjaga Abu tumbang.', 'Lawan lagi');
      }
    }
  }

  music.update(mode, world);
  const { player: p, boss: b } = world;
  const frozen = mode === 'paused' || world.stop > 0;
  const animDt = frozen ? 0 : dt * (world.slow > 0 ? tuning.feel.perfectScale : 1);
  hero.pose(p, tuning, animDt, b);
  warden.pose(b, animDt, p);
  audio.update(world, animDt);
  hero.edge(bladeBase, bladeTip);
  const cutting = p.state === 'attack' && hero.cutting();
  swordTrail(animDt, cutting, bladeBase, bladeTip, p.move === 'heavy' || p.move === 'attack3' ? 0xffa03c : 0xd8e8ff);

  ghostClock -= animDt;
  if ((p.state === 'roll' || p.state === 'backstep') && invulnerable(world) && ghostClock <= 0) {
    fx.ghost(hero.root, world.slow > 0 ? 0x9fd8ff : 0x8fa8c8);
    ghostClock = 0.055;
  }
  const show = $<HTMLInputElement>('show-hitbox').checked && (b.state === 'windup' || b.state === 'air' || b.state === 'active');
  telegraph(show ? attackShape(world) : null, b.state === 'windup' ? b.time / b.windup : 1);

  updateStage(now / 1000);
  fx.update(animDt);
  updateCamera(controls.turn, dt);
  updateHud();
  updateMarker();
  heart.set(b.x + Math.sin(b.facing) * 0.5, 1.9, b.z + Math.cos(b.facing) * 0.5);
  const settle = 1 - Math.exp(-dt * 5);
  mood.heat += ((b.enraged && b.state !== 'dead' ? 1 : 0) - mood.heat) * settle;
  mood.faint += (Math.max(0, 1 - p.hp / (tuning.player.hp * 0.35)) - mood.faint) * settle;
  mood.focus += ((world.slow > 0 ? 1 : 0) - mood.focus) * (1 - Math.exp(-dt * 18));
  if (b.state !== 'dead') fx.embers(b.x, 1.9, b.z, animDt, b.enraged ? 34 : 9);
  const fast = [p.state === 'attack' || p.state === 'roll' || p.state === 'backstep' || p.state === 'hurt', b.state === 'air' || b.state === 'active'];
  post.render(now / 1000, frozen ? 0 : dt, mood, fast, !calm.matches);
  requestAnimationFrame(frame);
}

window.game = { get world() { return world; }, start };
requestAnimationFrame(frame);
