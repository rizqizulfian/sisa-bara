import * as THREE from 'three';
import { TUNING } from './sim/tuning.js';
import { createWorld, step, invulnerable, attackShape } from './sim/world.js';
import { createStage } from './render/scene.js';
import { createWarden } from './render/warden.js';
import { createHero } from './render/hero.js';
import { createEffects, createTelegraph } from './render/fx.js';
import { createAudio } from './audio.js';
import { createMusic } from './music.js';
import { createInput } from './input.js';

const STEP = 1 / 120;
const STORAGE = 'sisa-bara.tuning.v1';
const SLIDERS = [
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

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const tuning = structuredClone(TUNING);
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(STORAGE)) ?? {};
} catch {
  // Simpanan rusak atau storage diblokir: pakai angka bawaan.
}
for (const [group, key] of SLIDERS) {
  const value = saved[`${group}.${key}`];
  if (Number.isFinite(value)) tuning[group][key] = value;
}

const { renderer, scene, camera, update: updateStage } = createStage(canvas, tuning.arena.radius);
const hero = createHero();
const warden = createWarden();
scene.add(hero.root, warden.root);
const fx = createEffects(scene);
const telegraph = createTelegraph(scene);
const audio = createAudio();
const music = createMusic();
const input = createInput(canvas);

let world = createWorld(tuning);
let mode = 'title';
let lock = true;
let camYaw = Math.PI;
let shake = 0;
let fovKick = 0;
let ghostClock = 0;
let endTimer = 0;
const camPos = new THREE.Vector3(0, 4, 13);
const camLook = new THREE.Vector3(0, 1, 0);

function showOverlay(state, title, subtitle, button) {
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

function call(text, color) {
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
function flash(color, strength, duration) {
  if (calm.matches) return;
  const el = $('flash');
  el.style.setProperty('--flash', color);
  el.animate([{ opacity: strength }, { opacity: 0 }], { duration, easing: 'ease-out' });
}

function react(event) {
  const { player: p, boss: b } = world;
  // Windup slam diacak dan lebih cepat saat enrage, jadi durasinya ikut dikirim.
  audio.play(event.type, event.type === 'windup' ? { ...event, windup: b.windup / (b.enraged ? 1.15 : 1) } : event);
  if (event.type === 'roll' || event.type === 'backstep') {
    fx.dust(p.x, p.z, event.type === 'roll' ? 14 : 7);
    fovKick = event.type === 'roll' ? 6 : 3;
  } else if (event.type === 'perfect') {
    call('SEMPURNA', '#bfe6ff');
    flash('#9fd8ff', 0.85, 500);
    fx.ring(p.x, p.z, 3, 0xbfe6ff, 0.55);
    fx.ghost(hero.root, 0x9fd8ff, 0.8);
    fovKick = -5;
  } else if (event.type === 'evade') {
    fx.sparks(p.x, 1, p.z, 0x9fd8ff, 6);
  } else if (event.type === 'hit') {
    const big = event.move === 'heavy' || event.move === 'attack3';
    fx.sparks(event.x, 1.6, event.z, 0xffc266, big ? 32 : 18);
    shake = Math.max(shake, big ? 0.24 : 0.12);
  } else if (event.type === 'parry') {
    const x = p.x + Math.sin(p.facing) * 0.6;
    const z = p.z + Math.cos(p.facing) * 0.6;
    hero.parry();
    call('TANGKIS', '#ffe2a3');
    flash('#ffd98a', 0.6, 350);
    fx.sparks(x, 1.2, z, 0xfff0c0, 34);
    fx.ring(x, z, 1.6, 0xffd98a, 0.35);
    shake = Math.max(shake, 0.2);
  } else if (event.type === 'block' || event.type === 'guardbreak') {
    hero.guardHit();
    fx.sparks(p.x + Math.sin(p.facing) * 0.6, 1.2, p.z + Math.cos(p.facing) * 0.6, 0xffd98a, 22);
    shake = Math.max(shake, 0.18);
    if (event.type === 'guardbreak') call('PERISAI JEBOL', '#e0776b');
  } else if (event.type === 'hurt') {
    flash('#c0201a', 0.9, 450);
    fx.sparks(p.x, 1.1, p.z, 0xe0473a, 14);
    shake = 0.34;
  } else if (event.type === 'strike') {
    const shape = attackShape(world);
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
    $('stamina').parentElement.animate([{ outlineColor: '#e0776b', outlineWidth: '3px' }, {}], { duration: 350 });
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

function updateCamera(turn, dt) {
  const { player: p, boss: b } = world;
  if (mode === 'title') {
    showcase(dt);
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
  camera.lookAt(camLook);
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
  const percent = (v, max) => `${(v / max) * 100}%`;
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
    Object.assign(slider, { type: 'range', min, max, step: stepSize, value: tuning[group][key] });
    value.textContent = tuning[group][key];
    slider.addEventListener('input', () => {
      tuning[group][key] = saved[`${group}.${key}`] = Number(slider.value);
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
  for (const [group, key] of SLIDERS) tuning[group][key] = TUNING[group][key];
  buildPanel();
});
buildPanel();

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

function frame(now) {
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

  ghostClock -= animDt;
  if ((p.state === 'roll' || p.state === 'backstep') && invulnerable(world) && ghostClock <= 0) {
    fx.ghost(hero.root, world.slow > 0 ? 0x9fd8ff : 0x8fa8c8);
    ghostClock = 0.055;
  }
  const show = $('show-hitbox').checked && (b.state === 'windup' || b.state === 'air' || b.state === 'active');
  telegraph(show ? attackShape(world) : null, b.state === 'windup' ? b.time / b.windup : 1);

  canvas.classList.toggle('slow', world.slow > 0);
  updateStage(now / 1000, animDt);
  fx.update(animDt);
  updateCamera(controls.turn, dt);
  updateHud();
  updateMarker();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.game = { get world() { return world; }, start };
requestAnimationFrame(frame);
