import type { AttackName, BossAttack } from './types.ts';

// Semua angka yang menentukan rasa permainan. Waktu dalam detik, jarak dalam meter.
const LIGHT = {
  cost: 16,
  duration: 0.56,
  lungeStart: 0.05,
  activeStart: 0.2,
  activeEnd: 0.32,
  cancelRoll: 0.32,
  cancelGuard: 0.36,
  cancelAttack: 0.36,
  cancelMove: 0.44,
  range: 2.3,
  arc: 110,
  damage: 16,
  poise: 16,
  lunge: 0.9,
};

export const TUNING = {
  player: {
    hp: 100,
    stamina: 100,
    staminaRegen: 45,
    staminaDelay: 0.55,
    runSpeed: 4.8,
    sprintSpeed: 7.2,
    sprintCost: 12,
    sprintResume: 25, // habis napas: sprint baru bisa lagi di angka ini, atau setelah Shift dilepas
    radius: 0.45,
  },
  roll: {
    cost: 22,
    duration: 0.62,
    distance: 4.4,
    ease: 2.4, // makin besar: meledak di awal, pelan di akhir
    iframeStart: 0.03,
    iframeEnd: 0.4,
    cancelAttack: 0.44,
    cancelRoll: 0.47,
    cancelMove: 0.52,
  },
  backstep: {
    cost: 14,
    duration: 0.44,
    distance: 2.1,
    ease: 2.2,
    iframeStart: 0.02,
    iframeEnd: 0.22,
    cancelAttack: 0.3,
    cancelRoll: 0.34,
    cancelMove: 0.36,
  },
  // Kombo tiga tebasan: attack -> attack2 -> attack3 (tusukan penutup).
  attack: LIGHT,
  attack2: { ...LIGHT, duration: 0.54, activeStart: 0.18, activeEnd: 0.3, cancelRoll: 0.3, cancelGuard: 0.34, cancelAttack: 0.34, cancelMove: 0.42, damage: 18 },
  attack3: {
    ...LIGHT, cost: 20, duration: 0.8, lungeStart: 0.14, activeStart: 0.32, activeEnd: 0.44,
    cancelRoll: 0.48, cancelGuard: 0.54, cancelAttack: 0.6, cancelMove: 0.64,
    arc: 80, damage: 28, poise: 36, lunge: 1.4,
  },
  // window: sehabis roll/backstep, serangan masih dihitung serangan roll selama ini.
  rollAttack: { ...LIGHT, activeStart: 0.16, activeEnd: 0.28, damage: 24, poise: 24, lunge: 2.0, window: 0.18 },
  // Serangan berat: ancang-ancang lama, sakit, cepat bikin boss goyah.
  heavy: {
    ...LIGHT, cost: 30, duration: 0.98, lungeStart: 0.3, activeStart: 0.46, activeEnd: 0.56,
    cancelRoll: 0.68, cancelGuard: 0.72, cancelAttack: 0.74, cancelMove: 0.8,
    range: 2.5, arc: 80, damage: 38, poise: 55, lunge: 1.2,
  },
  // Kombo masih nyambung kalau tombolnya telat sedikit setelah ayunan selesai.
  comboGrace: 0.2,
  hurt: { duration: 0.5, cancelRoll: 0.32, knockback: 0.6, knockTime: 0.22 },
  // Tameng: aman dari depan, tapi makan stamina dan bikin lambat.
  guard: {
    arc: 140,
    damageScale: 0.15,
    staminaPerDamage: 1.2,
    moveSpeed: 2.2,
    regenScale: 0.35,
    // Tangkisan pas: perisai diangkat sesaat sebelum sapuan kena.
    parryWindow: 0.16,
    parryRearm: 0.4, // perisai harus turun selama ini dulu, jadi ga bisa di-spam
    parryPoise: 45,
  },
  feel: {
    buffer: 0.3, // tombol yang dipencet kecepetan tetap diingat selama ini
    perfectWindow: 0.24,
    perfectSlow: 0.5,
    perfectScale: 0.32,
    hitStop: 0.075,
    hurtStop: 0.11,
    parryStop: 0.12,
    parrySlow: 0.25,
  },
  boss: {
    hp: 520,
    radius: 0.95,
    speed: 3.0,
    poise: 90,
    staggerTime: 2.0,
    staggerBonus: 1.6,
  },
  arena: { radius: 20 },
};

// Duel dua pemain: semua gerakan sama dengan di atas, cuma ini yang beda.
export const DUEL = {
  hp: 180,
  start: 3, // jarak mulai dari tengah arena
  hurtCancelRoll: 0.22, // lebih cepat dari tebasan kombo berikutnya, jadi rentetan bisa diputus dengan roll
  maxChain: 3, // setelah kena beruntun sebanyak ini, kebal sampai berdiri lagi
  parryStun: 0.9,
  breakStun: 0.8,
};

// Raja Berkuda: lebih besar dan lebih cepat, punya tiga skill.
export const RIDER = {
  radius: 0.7,
  speedScale: 1.2,
  // Urutannya skill 1, skill 2, ultimate. `release` = saat efeknya keluar.
  skills: [
    { cooldown: 6, ready: 0, release: 0.45, duration: 0.9 },
    { cooldown: 16, ready: 0, release: 0.5, duration: 0.85 },
    { cooldown: 40, ready: 15, release: 0.9, duration: 1.4 },
  ],
  flame: { damage: 30, range: 4.5, arc: 120 },
  honor: { radius: 4.5, reach: 9, time: 7 },
  ultimate: { radius: 6.5, reach: 12, time: 9 },
  army: { count: 5, rise: 0.7, speed: 3.4, reach: 1.3, windup: 0.5, recover: 0.5, damage: 7, stun: 0.25, strikes: 2, life: 8, fade: 0.8 },
  // Seberapa bikin boss goyah. Di dalam lingkaran api, keseimbangannya juga ga pulih.
  poise: { flame: 40, bones: 8 },
};

// windup = telegraf, active = saat kena, recovery = celah buat menyerang balik.
// parry = sapuan yang bisa ditangkis pas; hantaman dan ledakan cuma bisa ditahan.
export const BOSS_ATTACKS: Record<AttackName, BossAttack> = {
  sweep: { windup: 0.75, active: 0.16, recovery: 0.75, damage: 28, shape: 'arc', range: 3.6, arc: 200, parry: true },
  slam: { windup: 1.3, active: 0.14, recovery: 1.1, damage: 42, shape: 'circle', offset: 2.3, range: 2.1 },
  combo1: { windup: 0.6, active: 0.14, recovery: 0.12, damage: 20, shape: 'arc', range: 3.4, arc: 150, parry: true, next: 'combo2' },
  combo2: { windup: 0.42, active: 0.14, recovery: 0.85, damage: 24, shape: 'arc', range: 3.6, arc: 180, parry: true },
  leap: { windup: 0.6, air: 0.55, active: 0.14, recovery: 1.0, damage: 36, shape: 'circle', offset: 0, range: 3.0 },
  nova: { windup: 1.15, active: 0.18, recovery: 1.2, damage: 36, shape: 'circle', offset: 0, range: 4.8 },
};
