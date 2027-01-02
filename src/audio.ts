// Semua suara disintesis, jadi ga ada file aset.
// Tiap efek disusun dari beberapa lapis (badan, serangan, ekor) dengan sedikit acak,
// lalu lewat gema arena dan limiter.
import { BOSS_ATTACKS } from './sim/tuning.ts';
import type { AttackName, BossAttack, Bout, EventData, EventName, MoveName, Player } from './sim/types.ts';

type Gait = 'run' | 'sprint' | 'guard';
/** Isi event dari sim, plus lama ancang-ancang yang sebenarnya. */
type SoundData = EventData & { windup?: number };
type Recipe =
  | [key: string, name: 'step', data: Gait, seconds: number, variations: number]
  | [key: string, name: EventName, data: SoundData, seconds: number, variations: number];

interface Voice {
  out: GainNode;
  t: number;
}
interface Layer {
  at?: number;
  from: number;
  to?: number;
  gain: number;
  attack?: number;
  length: number;
}
interface NoiseLayer extends Layer {
  type?: BiquadFilterType;
  peak?: number;
  peakAt?: number;
  q?: number;
}
interface ToneLayer extends Layer {
  type?: OscillatorType;
  dirt?: boolean;
  cutoff?: number;
  detune?: number;
}
interface GrainLayer {
  at?: number;
  count: number;
  span: number;
  from: number;
  to: number;
  gain: number;
  size?: number;
  type?: BiquadFilterType;
  q?: number;
}
interface GrowlLayer extends Layer {
  to: number;
  formant?: number;
}
interface AudioOptions {
  context?: OfflineAudioContext | null;
  shared?: { noise: AudioBuffer; impulse: AudioBuffer } | null;
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const jitter = (value: number, amount = 0.06) => value * rand(1 - amount, 1 + amount);
const TAU = Math.PI * 2;
// Ruang kosong di awal tiap render, karena ada suara yang dimajukan sedikit.
const LEAD = 0.025;

// Tiap efek dirender sekali di latar belakang, lalu tinggal diputar. Mensintesis
// puluhan osilator langsung saat boss menyerang bikin fps turun.
// [kunci, nama, data event, panjang (detik), jumlah variasi]
const RECIPES: Recipe[] = [
  ...(['attack', 'attack2', 'attack3', 'rollAttack', 'heavy'] as const).map((move): Recipe => [`swing:${move}`, 'swing', { move, rollAttack: move === 'rollAttack' }, 2, 2]),
  ['hit:light', 'hit', { damage: 16 }, 2, 3],
  ['hit:heavy', 'hit', { damage: 28 }, 2.4, 2],
  ['hurt:light', 'hurt', { damage: 24 }, 2.2, 2],
  ['hurt:heavy', 'hurt', { damage: 40 }, 2.2, 1],
  ...(['run', 'sprint', 'guard'] as const).map((gait): Recipe => [`step:${gait}`, 'step', gait, 1, 3]),
  ...(Object.entries(BOSS_ATTACKS) as [AttackName, BossAttack][]).flatMap(([attack, { windup, air = 0 }]): Recipe[] => [
    [`windup:${attack}`, 'windup', { attack, windup }, windup + air + 1.6, 1],
    [`strike:${attack}`, 'strike', { attack }, 2.8, 1],
  ]),
  ['roll', 'roll', {}, 1.8, 2],
  ['block', 'block', {}, 2.2, 2],
  ...(['backstep', 'evade', 'nostamina', 'early', 'late', 'parry', 'perfect', 'guardbreak', 'stagger'] as const).map((name): Recipe => [name, name, {}, 2.8, 1]),
  ['enrage', 'enrage', {}, 3.6, 1],
  ['death', 'death', {}, 5, 1],
  ['win', 'win', {}, 5, 1],
];

function recipeKey(name: EventName, data: SoundData = {}) {
  if (name === 'swing') return `swing:${data.move ?? 'attack'}`;
  if (name === 'hit') return (data.damage ?? 0) >= 24 ? 'hit:heavy' : 'hit:light';
  if (name === 'hurt') return (data.damage ?? 0) > 32 ? 'hurt:heavy' : 'hurt:light';
  if (name === 'windup' || name === 'strike') return `${name}:${data.attack}`;
  return name;
}

/**
 * `context` opsional, buat merender suara lewat OfflineAudioContext. `shared`
 * dipakai proses render di atas: noise dan gema dipinjam, tanpa limiter dan ambience.
 */
export function createAudio({ context = null, shared = null }: AudioOptions = {}) {
  const baked = new Map<string, AudioBuffer[]>();
  // Kosong sampai unlock(); yang bisa jalan sebelum itu mengecek `ctx` dulu.
  let ctx!: BaseAudioContext;
  let bus!: GainNode;
  let reverb!: ConvolverNode;
  let noiseBuffer!: AudioBuffer;
  let drive!: Float32Array<ArrayBuffer>;
  // Konteks yang bunyi ke speaker; null saat merender di latar belakang.
  let speaker: AudioContext | null = null;
  let ambient: { near(closeness: number): void } | null = null;
  let bossVoice: Pick<Voice, 'out'> | null = null;
  let lastBout: Bout | null = null;
  const steps = [0, 1].map(() => ({ stride: 0, shuffle: 0 }));

  function unlock() {
    if (!ctx) {
      if (!context) speaker = new AudioContext();
      ctx = context ?? speaker!;
      build();
      if (speaker) {
        // Tab disembunyikan: api dan angin ikut diam.
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) speaker?.suspend();
          else speaker?.resume();
        });
      }
    }
    speaker?.resume();
  }

  function build() {
    noiseBuffer = shared?.noise ?? makeBuffer(2, 1, () => rand(-1, 1));
    drive = curve((x) => Math.tanh(x * 3.5));

    if (shared) {
      bus = gainNode(1);
      bus.connect(ctx.destination);
      reverb = ctx.createConvolver();
      reverb.buffer = shared.impulse;
      reverb.connect(gainNode(0.8)).connect(ctx.destination);
      return;
    }

    // Limiter, lalu soft clip sebagai pagar terakhir supaya ga pernah pecah.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.14;
    // Compressor bawaan browser menaikkan volume sendiri, ini mengembalikannya.
    const trim = gainNode(0.82);
    const clip = ctx.createWaveShaper();
    clip.curve = curve((x) => (Math.abs(x) < 0.7 ? x : Math.sign(x) * (0.7 + 0.27 * Math.tanh((Math.abs(x) - 0.7) / 0.27))));
    limiter.connect(trim).connect(clip).connect(ctx.destination);

    bus = gainNode(1);
    bus.connect(limiter);

    reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse();
    const wet = gainNode(0.8);
    reverb.connect(wet).connect(limiter);

    ambient = createAmbient();
  }

  // Gema arena batu terbuka: pantulan awal pendek, ekor gelap.
  function makeImpulse(target = ctx) {
    let smoothed = 0;
    return makeBuffer(1.8, 2, (i, rate) => {
      const t = i / rate - 0.018;
      if (t < 0) return 0;
      smoothed += (rand(-1, 1) - smoothed) * Math.max(0.08, 0.7 - t * 0.6);
      return smoothed * Math.exp(-t * 3.6);
    }, target);
  }

  async function bake() {
    const rate = 44100;
    // Konteks sementara ini cuma dipakai buat membuat noise dan gema bersama.
    const scratch = new OfflineAudioContext(1, 1, rate);
    const pool = { noise: makeBuffer(2, 1, () => rand(-1, 1), scratch), impulse: makeImpulse(scratch) };
    for (const [key, name, data, seconds, variations] of RECIPES) {
      for (let n = 0; n < variations; n++) {
        const offline = new OfflineAudioContext(2, Math.ceil(rate * seconds), rate);
        const kit = createAudio({ context: offline, shared: pool });
        kit.unlock();
        if (name === 'step') kit.step(data);
        else kit.play(name, data);
        const buffer = trimmed(await offline.startRendering());
        baked.set(key, [...(baked.get(key) ?? []), buffer]);
      }
    }
  }

  /** Buang ekor yang sudah tak terdengar, dan haluskan ujungnya. */
  function trimmed(buffer: AudioBuffer) {
    const channels = [0, 1].map((c) => buffer.getChannelData(c));
    let end = buffer.length;
    while (end > 2000 && channels.every((data) => Math.abs(data[end - 1]) < 0.0008)) end--;
    const out = new AudioBuffer({ length: end, numberOfChannels: 2, sampleRate: buffer.sampleRate });
    channels.forEach((data, c) => {
      const cut = data.slice(0, end);
      for (let i = 0; i < 1000; i++) cut[end - 1 - i] *= i / 1000;
      out.copyToChannel(cut, c);
    });
    return out;
  }

  /** Putar hasil render. Mengembalikan null kalau belum siap. */
  function playBaked(key: string, speed?: number) {
    const takes = baked.get(key);
    if (!takes) return null;
    const source = ctx.createBufferSource();
    source.buffer = takes[Math.floor(Math.random() * takes.length)];
    source.playbackRate.value = speed ?? rand(0.96, 1.04);
    const out = gainNode(speed ? 1 : rand(0.92, 1.05));
    source.connect(out).connect(bus);
    source.start(0, LEAD);
    return { out };
  }

  function makeBuffer(seconds: number, channels: number, sample: (i: number, rate: number) => number, target = ctx) {
    const buffer = target.createBuffer(channels, Math.floor(target.sampleRate * seconds), target.sampleRate);
    for (let c = 0; c < channels; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = sample(i, target.sampleRate);
    }
    return buffer;
  }

  function curve(shape: (x: number) => number) {
    const points = new Float32Array(1025);
    for (let i = 0; i < points.length; i++) points[i] = shape((i / 512) - 1);
    return points;
  }

  function gainNode(value: number) {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
  }

  function filterNode(type: BiquadFilterType, frequency: number, q = 0.7) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  }

  /** Satu kejadian suara: semua lapisnya lewat sini, dengan kiriman gema sendiri. */
  function voice(room = 0.2, level = 1): Voice {
    const out = gainNode(level * rand(0.9, 1.08));
    out.connect(bus);
    if (room > 0) {
      const send = gainNode(room);
      out.connect(send).connect(reverb);
    }
    return { out, t: ctx.currentTime + 0.005 + (shared ? LEAD : 0) };
  }

  // Selubung: naik linear, turun eksponensial, lalu benar-benar nol.
  function shapeGain(start: number, peak: number, attack: number, length: number) {
    const node = ctx.createGain();
    node.gain.setValueAtTime(0, start);
    node.gain.linearRampToValueAtTime(peak, start + attack);
    node.gain.exponentialRampToValueAtTime(peak * 0.002, start + length);
    node.gain.linearRampToValueAtTime(0, start + length + 0.01);
    return node;
  }

  function sweep(param: AudioParam, start: number, from: number, to: number, length: number, peak?: number, peakAt = 0.5) {
    param.setValueAtTime(from, start);
    if (peak) {
      param.exponentialRampToValueAtTime(peak, start + length * peakAt);
    }
    param.exponentialRampToValueAtTime(to, start + length);
  }

  /** Noise tersaring. `peak` bikin sapuan naik lalu turun (buat desing). */
  function noise(v: Voice, { at = 0, type = 'bandpass', from, to = from, peak, peakAt = 0.5, q = 0.8, gain, attack = 0.004, length }: NoiseLayer) {
    const start = v.t + at;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = filterNode(type, from, q);
    const scale = jitter(1, 0.1);
    sweep(filter.frequency, start, from * scale, to * scale, length, peak && peak * scale, peakAt);
    source.connect(filter).connect(shapeGain(start, gain, attack, length)).connect(v.out);
    source.start(start, rand(0, 1.9));
    source.stop(start + length + 0.02);
  }

  /** Osilator dengan nada meluncur. `dirt` menambah distorsi, `cutoff` meredam. */
  function tone(v: Voice, { at = 0, type = 'sine', from, to = from, gain, attack = 0.003, length, dirt = false, cutoff, detune = 0.04 }: ToneLayer) {
    const start = v.t + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    const scale = jitter(1, detune);
    sweep(osc.frequency, start, from * scale, to * scale, length);
    let node: AudioNode = osc;
    if (dirt) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = drive;
      node = node.connect(shaper);
    }
    if (cutoff) node = node.connect(filterNode('lowpass', cutoff));
    node.connect(shapeGain(start, gain, attack, length)).connect(v.out);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  /** Benda berat menghantam: nada jatuh plus debum noise. */
  function thump(v: Voice, { at = 0, from = 140, to = 42, gain = 0.7, length = 0.22 }: Partial<Layer>) {
    tone(v, { at, from, to, gain, length });
    noise(v, { at, type: 'lowpass', from: from * 7, to: from, gain: gain * 0.55, length: length * 0.6 });
  }

  /** Logam: beberapa nada tak selaras, yang tinggi padam duluan. */
  function metal(v: Voice, { at = 0, base, gain, length }: { at?: number; base: number; gain: number; length: number }) {
    const partials = [1, 1.47, 2.09, 2.86, 3.93, 5.43];
    const pitch = jitter(base, 0.05);
    partials.forEach((ratio, i) => {
      tone(v, { at, from: pitch * ratio, gain: gain / (1 + i * 0.6), length: length / (1 + i * 0.35), detune: 0.012, attack: 0.001 });
    });
  }

  /** Butiran acak: kerikil, gemerincing zirah, retakan. */
  function grains(v: Voice, { at = 0, count, span, from, to, gain, size = 0.025, type = 'bandpass', q = 2 }: GrainLayer) {
    for (let i = 0; i < count; i++) {
      noise(v, {
        at: at + (span * (i + Math.random())) / count,
        type,
        from: rand(from, to),
        q,
        gain: gain * rand(0.4, 1),
        length: size * rand(0.6, 1.6),
        attack: 0.001,
      });
    }
  }

  /** Geraman si Penjaga: dua gergaji sumbang lewat formant, bergetar. */
  function growl(v: Voice, { at = 0, from, to, gain, length, attack = 0.08, formant = 480 }: GrowlLayer) {
    const start = v.t + at;
    const body = gainNode(1);
    const throat = filterNode('lowpass', formant * 2.2, 1);
    const mouth = filterNode('peaking', formant, 2);
    mouth.gain.value = 12;
    const shaper = ctx.createWaveShaper();
    shaper.curve = drive;
    const level = gainNode(0.3);
    body.connect(shaper).connect(mouth).connect(throat).connect(level).connect(shapeGain(start, gain, attack, length)).connect(v.out);

    const rattle = ctx.createOscillator();
    rattle.frequency.value = rand(24, 34);
    const depth = gainNode(0.35);
    rattle.connect(depth).connect(body.gain);
    rattle.start(start);
    rattle.stop(start + length + 0.02);

    for (const ratio of [1, 1.013 + rand(0, 0.01)]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      sweep(osc.frequency, start, jitter(from) * ratio, jitter(to) * ratio, length);
      osc.connect(body);
      osc.start(start);
      osc.stop(start + length + 0.02);
    }
  }

  // Lonceng perunggu buat momen penting.
  function bell(v: Voice, { at = 0, freq, gain, length }: { at?: number; freq: number; gain: number; length: number }) {
    [[1, 1], [2.0, 0.45], [2.76, 0.3], [5.4, 0.12]].forEach(([ratio, level], i) => {
      tone(v, { at, from: freq * ratio, gain: gain * level, length: length / (1 + i * 0.5), detune: 0.002, attack: 0.004 });
    });
  }

  function cancelBoss() {
    if (!bossVoice) return;
    const { gain } = bossVoice.out;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    bossVoice = null;
  }

  // Ancang-ancang: suaranya membengkak sepanjang windup, jadi timing bisa didengar.
  const windups: Record<AttackName, (v: Voice, length: number) => void> = {
    sweep(v, length) {
      growl(v, { from: 72, to: 110, gain: 0.3, length: length + 0.1, attack: length * 0.8 });
      grains(v, { count: 9, span: length * 0.8, from: 900, to: 2600, gain: 0.07 });
      noise(v, { at: length * 0.3, type: 'lowpass', from: 200, to: 900, gain: 0.22, attack: length * 0.6, length: length * 0.72 });
    },
    slam(v, length) {
      growl(v, { from: 55, to: 98, gain: 0.34, length: length + 0.12, attack: length * 0.85, formant: 380 });
      grains(v, { count: 14, span: length * 0.9, from: 500, to: 2000, gain: 0.08 });
      tone(v, { type: 'triangle', from: 90, to: 260, gain: 0.12, attack: length * 0.9, length: length + 0.05 });
    },
    combo1(v, length) {
      growl(v, { from: 95, to: 130, gain: 0.27, length: length + 0.05, attack: length * 0.6, formant: 620 });
      metal(v, { base: 330, gain: 0.04, length: 0.25 });
    },
    combo2(v, length) {
      growl(v, { from: 120, to: 160, gain: 0.25, length: length + 0.05, attack: length * 0.5, formant: 700 });
      grains(v, { count: 4, span: length * 0.6, from: 1200, to: 3000, gain: 0.07 });
    },
    leap(v, length) {
      growl(v, { from: 80, to: 140, gain: 0.3, length: length + 0.1, attack: length * 0.7, formant: 560 });
      // Lepas landas, lalu desing badan besar di udara.
      thump(v, { at: length, from: 110, to: 45, gain: 0.45 });
      noise(v, { at: length, from: 250, peak: 1300, peakAt: 0.55, to: 350, q: 1.2, gain: 0.4, attack: 0.25, length: BOSS_ATTACKS.leap.air! + 0.05 });
    },
    nova(v, length) {
      growl(v, { from: 48, to: 120, gain: 0.32, length: length + 0.15, attack: length * 0.9, formant: 520 });
      noise(v, { from: 180, to: 3800, q: 1.5, gain: 0.34, attack: length * 0.95, length: length + 0.02 });
      tone(v, { from: 110, to: 660, gain: 0.14, attack: length * 0.9, length: length + 0.04 });
      grains(v, { at: length * 0.3, count: 24, span: length * 0.7, from: 2000, to: 6000, gain: 0.09, size: 0.012 });
    },
  };

  function swipe(v: Voice, weight: number) {
    noise(v, { from: 160 / weight, peak: 1100 / weight, to: 220 / weight, q: 1.4, gain: 0.55 * weight, attack: 0.08, length: 0.3 });
    noise(v, { type: 'highpass', from: 1800, peak: 3200, to: 1500, gain: 0.09, attack: 0.07, length: 0.22 });
    thump(v, { at: 0.06, from: 95 / weight, to: 40, gain: 0.3 * weight });
  }

  const strikes: Record<AttackName, (v: Voice) => void> = {
    sweep(v) {
      swipe(v, 1.15);
      grains(v, { at: 0.05, count: 10, span: 0.25, from: 700, to: 2400, gain: 0.12 });
    },
    slam(v) {
      thump(v, { from: 120, to: 28, gain: 0.95, length: 0.55 });
      noise(v, { type: 'lowpass', from: 2400, to: 90, gain: 0.7, length: 0.6 });
      noise(v, { type: 'highpass', from: 2500, gain: 0.35, length: 0.05, attack: 0.001 });
      grains(v, { at: 0.08, count: 18, span: 0.55, from: 400, to: 2600, gain: 0.16, size: 0.035 });
    },
    combo1(v) {
      swipe(v, 0.95);
    },
    combo2(v) {
      swipe(v, 1.1);
      metal(v, { at: 0.04, base: 260, gain: 0.05, length: 0.3 });
    },
    leap(v) {
      strikes.slam(v);
      thump(v, { at: 0.04, from: 75, to: 25, gain: 0.6, length: 0.7 });
    },
    nova(v) {
      thump(v, { from: 160, to: 24, gain: 0.9, length: 0.8 });
      noise(v, { from: 3000, to: 160, q: 0.5, gain: 0.75, length: 0.9 });
      noise(v, { type: 'highpass', from: 5000, to: 1200, gain: 0.25, length: 0.5 });
      growl(v, { from: 110, to: 45, gain: 0.3, length: 0.8, attack: 0.01 });
      grains(v, { at: 0.1, count: 30, span: 0.9, from: 1800, to: 6000, gain: 0.1, size: 0.012 });
    },
  };

  const sounds: Record<EventName, (data?: SoundData) => void> = {
    roll() {
      const v = voice(0.14, 1.3);
      // Dorongan kaki, kain berdesir, badan berguling di batu, mendarat.
      noise(v, { type: 'lowpass', from: 900, to: 200, gain: 0.3, length: 0.08 });
      noise(v, { from: 300, peak: 1500, to: 450, gain: 0.32, attack: 0.07, length: 0.34 });
      grains(v, { at: 0.07, count: 8, span: 0.28, from: 1800, to: 4200, gain: 0.09 });
      thump(v, { at: 0.17, from: 115, to: 55, gain: 0.34, length: 0.14 });
      thump(v, { at: 0.34, from: 140, to: 50, gain: 0.44, length: 0.18 });
      grains(v, { at: 0.34, count: 6, span: 0.14, from: 600, to: 2000, gain: 0.12 });
    },
    backstep() {
      const v = voice(0.14, 1.4);
      noise(v, { from: 500, peak: 1400, to: 500, gain: 0.3, attack: 0.04, length: 0.2 });
      grains(v, { count: 4, span: 0.12, from: 2000, to: 4000, gain: 0.08 });
      thump(v, { at: 0.2, from: 130, to: 60, gain: 0.32, length: 0.12 });
      noise(v, { at: 0.21, from: 1800, to: 700, gain: 0.14, length: 0.14 });
    },
    swing({ move, rollAttack }: SoundData = {}) {
      const v = voice(0.16, 2.1);
      // Desing digeser sampai pas dengan saat bilahnya aktif, tiap gerakan beda.
      const delays: Partial<Record<MoveName, number>> = { attack2: -0.02, attack3: 0.1, rollAttack: -0.02, heavy: 0.28 };
      v.t += delays[move ?? 'attack'] ?? 0;
      const heavy = move === 'heavy' ? 1.6 : move === 'attack3' || rollAttack ? 1.3 : 1;
      // Puncak desing pas pedangnya aktif (sekitar 0,2 detik).
      noise(v, { at: 0.1, from: 500 / heavy, peak: 3000 / heavy, to: 900, peakAt: 0.55, q: 2.2, gain: 0.55 * heavy, attack: 0.09, length: 0.22 });
      noise(v, { at: 0.12, type: 'highpass', from: 4000, peak: 7000, to: 4500, gain: 0.08, attack: 0.07, length: 0.17 });
      tone(v, { at: 0.13, from: jitter(2100), to: 1700, gain: 0.025 * heavy, attack: 0.05, length: 0.3 });
      noise(v, { type: 'lowpass', from: 700, to: 250, gain: 0.16, length: 0.1 });
      if (rollAttack) noise(v, { at: 0.08, from: 180, peak: 700, to: 200, gain: 0.3, attack: 0.1, length: 0.28 });
    },
    parry() {
      const v = voice(0.5, 1.7);
      // Denting tajam dan lonceng pendek: jelas beda dari tangkisan biasa.
      noise(v, { type: 'highpass', from: 4000, gain: 0.6, attack: 0.001, length: 0.04 });
      metal(v, { base: 780, gain: 0.16, length: 0.7 });
      bell(v, { at: 0.02, freq: 1568, gain: 0.14, length: 0.9 });
      thump(v, { from: 160, to: 60, gain: 0.45, length: 0.16 });
    },
    hit({ damage = 16 }: SoundData = {}) {
      const heavy = damage >= 24;
      const v = voice(heavy ? 0.3 : 0.2, 1.8);
      // Tajam di awal, daging/zirah di tengah, debum di bawah.
      noise(v, { type: 'highpass', from: 3200, to: 1800, gain: 0.6, attack: 0.001, length: 0.05 });
      noise(v, { from: 1700, to: 280, q: 1.1, gain: 0.75, attack: 0.001, length: 0.16 });
      thump(v, { from: 210, to: 46, gain: heavy ? 0.95 : 0.75, length: heavy ? 0.32 : 0.22 });
      tone(v, { type: 'square', from: 120, to: 55, gain: 0.2, dirt: true, cutoff: 900, length: 0.09 });
      metal(v, { base: 620, gain: 0.07, length: 0.22 });
      grains(v, { at: 0.02, count: heavy ? 9 : 5, span: 0.11, from: 1200, to: 5000, gain: 0.18, size: 0.018 });
      if (heavy) thump(v, { at: 0.03, from: 80, to: 30, gain: 0.5, length: 0.4 });
    },
    perfect() {
      const v = voice(0.55);
      // Udara tersedot, lalu denting bening dan dengung rendah: waktu melambat.
      noise(v, { from: 6500, to: 500, q: 3, gain: 0.3, attack: 0.001, length: 0.6 });
      bell(v, { freq: 1318, gain: 0.2, length: 1.1 });
      bell(v, { at: 0.07, freq: 1976, gain: 0.12, length: 1.2 });
      tone(v, { from: 180, to: 45, gain: 0.35, attack: 0.02, length: 0.9 });
      noise(v, { at: 0.05, type: 'highpass', from: 8000, gain: 0.05, attack: 0.3, length: 0.9 });
    },
    evade() {
      const v = voice(0.22, 2.4);
      noise(v, { from: 700, peak: 3000, to: 600, q: 3.5, gain: 0.6, attack: 0.06, length: 0.2 });
      noise(v, { from: 250, peak: 700, to: 220, gain: 0.18, attack: 0.07, length: 0.22 });
    },
    block() {
      const v = voice(0.34, 1.9);
      noise(v, { type: 'highpass', from: 2500, gain: 0.55, attack: 0.001, length: 0.045 });
      metal(v, { base: 410, gain: 0.17, length: 0.55 });
      noise(v, { from: 900, to: 300, gain: 0.35, attack: 0.001, length: 0.12 });
      thump(v, { from: 150, to: 58, gain: 0.6, length: 0.2 });
    },
    guardbreak() {
      const v = voice(0.4);
      noise(v, { type: 'highpass', from: 2000, gain: 0.6, attack: 0.001, length: 0.07 });
      metal(v, { base: 290, gain: 0.2, length: 0.9 });
      metal(v, { at: 0.07, base: 217, gain: 0.12, length: 0.7 });
      tone(v, { type: 'sawtooth', from: 380, to: 60, gain: 0.3, dirt: true, cutoff: 1600, length: 0.45 });
      grains(v, { at: 0.03, count: 18, span: 0.4, from: 1500, to: 6000, gain: 0.2, size: 0.02 });
      thump(v, { from: 120, to: 32, gain: 0.8, length: 0.45 });
    },
    hurt({ damage = 28 }: SoundData = {}) {
      const v = voice(0.2, 1.6);
      const weight = damage > 32 ? 1.15 : 1;
      thump(v, { from: 180, to: 36, gain: 0.85 * weight, length: 0.34 });
      noise(v, { type: 'lowpass', from: 2600, to: 180, gain: 0.65, attack: 0.001, length: 0.24 });
      tone(v, { type: 'sawtooth', from: 110, to: 40, gain: 0.25, dirt: true, cutoff: 700, length: 0.3 });
      grains(v, { count: 8, span: 0.18, from: 900, to: 3500, gain: 0.16 });
      // Erangan pendek si Pengembara.
      const grunt = jitter(185, 0.1);
      tone(v, { at: 0.04, type: 'sawtooth', from: grunt, to: grunt * 0.7, gain: 0.2, attack: 0.02, cutoff: 1100, length: 0.22 });
      noise(v, { at: 0.04, from: 750, to: 550, q: 4, gain: 0.3, attack: 0.02, length: 0.2 });
    },
    cast() {
      const v = voice(0.3, 1.4);
      noise(v, { from: 200, to: 2600, q: 1.5, gain: 0.35, attack: 0.35, length: 0.45 });
      growl(v, { from: 90, to: 160, gain: 0.2, length: 0.5, attack: 0.3, formant: 600 });
    },
    flame() {
      const v = voice(0.4, 1.3);
      strikes.nova(v);
      swipe(v, 1.4);
    },
    arena() {
      const v = voice(0.6);
      strikes.slam(v);
      bell(v, { freq: 196, gain: 0.25, length: 2 });
    },
    army() {
      const v = voice(0.5);
      growl(v, { from: 60, to: 95, gain: 0.3, length: 1.4, attack: 0.4, formant: 420 });
      grains(v, { at: 0.1, count: 45, span: 1.2, from: 600, to: 2800, gain: 0.14, size: 0.025 });
    },
    bones() {
      const v = voice(0.25, 1.6);
      thump(v, { from: 150, to: 60, gain: 0.4, length: 0.12 });
      grains(v, { count: 14, span: 0.3, from: 900, to: 3500, gain: 0.2, size: 0.02 });
    },
    nostamina() {
      const v = voice(0.05);
      // Napas habis dan dua ketukan tumpul.
      noise(v, { from: 1100, to: 500, q: 1.6, gain: 0.3, attack: 0.05, length: 0.24 });
      tone(v, { type: 'triangle', from: 170, to: 150, gain: 0.25, length: 0.07 });
      tone(v, { at: 0.09, type: 'triangle', from: 135, to: 115, gain: 0.22, length: 0.09 });
    },
    early() {
      const v = voice(0.1);
      tone(v, { at: 0.08, type: 'triangle', from: 520, to: 390, gain: 0.1, length: 0.18 });
    },
    late() {
      const v = voice(0.1);
      tone(v, { at: 0.02, type: 'triangle', from: 260, to: 175, gain: 0.14, length: 0.2 });
    },
    windup({ attack = 'sweep', windup }: SoundData = {}) {
      cancelBoss();
      const v = voice(0.3);
      windups[attack](v, windup ?? BOSS_ATTACKS[attack].windup);
      bossVoice = v;
    },
    strike({ attack = 'sweep' }: SoundData = {}) {
      const big = attack === 'slam' || attack === 'leap' || attack === 'nova';
      const v = voice(big ? 0.45 : 0.25, big ? 1.15 : 1.6);
      strikes[attack](v);
    },
    stagger() {
      cancelBoss();
      const v = voice(0.4);
      metal(v, { base: 240, gain: 0.14, length: 0.9 });
      growl(v, { at: 0.05, from: 130, to: 55, gain: 0.32, length: 0.85, attack: 0.03, formant: 650 });
      // Lutut jatuh ke lantai.
      thump(v, { at: 0.3, from: 110, to: 34, gain: 0.65, length: 0.35 });
      grains(v, { at: 0.3, count: 12, span: 0.3, from: 700, to: 3000, gain: 0.13 });
    },
    enrage() {
      const v = voice(0.6);
      growl(v, { at: 0.08, from: 90, to: 135, gain: 0.42, length: 1.5, attack: 0.25, formant: 680 });
      growl(v, { at: 0.08, from: 45, to: 62, gain: 0.3, length: 1.7, attack: 0.3, formant: 300 });
      noise(v, { from: 250, peak: 2600, to: 500, peakAt: 0.3, gain: 0.45, attack: 0.3, length: 1.4 });
      thump(v, { at: 0.08, from: 90, to: 28, gain: 0.7, length: 0.9 });
      grains(v, { at: 0.1, count: 40, span: 1.3, from: 1500, to: 6000, gain: 0.12, size: 0.012 });
    },
    death() {
      cancelBoss();
      const v = voice(0.5, 0.8);
      // Berlutut, rebah (selaras animasi), lalu bara padam.
      thump(v, { at: 0.4, from: 120, to: 45, gain: 0.5, length: 0.25 });
      thump(v, { at: 1.05, from: 100, to: 30, gain: 0.75, length: 0.5 });
      grains(v, { at: 1.05, count: 12, span: 0.3, from: 1000, to: 4000, gain: 0.15 });
      metal(v, { at: 1.1, base: 520, gain: 0.06, length: 0.5 });
      noise(v, { at: 0.2, type: 'highpass', from: 5000, to: 1200, gain: 0.1, attack: 0.3, length: 2 });
      tone(v, { type: 'sawtooth', from: 98, to: 36, gain: 0.22, attack: 0.35, cutoff: 420, length: 2.6 });
      tone(v, { from: 49, to: 30, gain: 0.3, attack: 0.3, length: 2.6 });
      bell(v, { at: 0.15, freq: 146, gain: 0.18, length: 2.4 });
    },
    win() {
      cancelBoss();
      const v = voice(0.65, 0.8);
      // Penjaga tumbang jadi abu, lalu lonceng.
      growl(v, { from: 120, to: 35, gain: 0.3, length: 1.4, attack: 0.03 });
      thump(v, { at: 0.55, from: 100, to: 26, gain: 0.8, length: 0.8 });
      noise(v, { at: 0.5, type: 'lowpass', from: 2500, to: 150, gain: 0.3, attack: 0.1, length: 1.6 });
      grains(v, { at: 0.6, count: 30, span: 1.2, from: 800, to: 4000, gain: 0.09 });
      [392, 523.25, 659.25, 783.99].forEach((freq, i) => bell(v, { at: 0.9 + i * 0.2, freq, gain: 0.14, length: 2.4 - i * 0.2 }));
    },
  };

  /** Satu langkah: tumit, gesekan kerikil, dan sedikit zirah. */
  function footstep(gait: Gait) {
    if (playBaked(`step:${gait}`)) return;
    const sprint = gait === 'sprint';
    const soft = gait === 'guard';
    const v = voice(0.1, sprint ? 1 : soft ? 0.5 : 0.7);
    thump(v, { from: jitter(sprint ? 135 : 115, 0.15), to: 55, gain: sprint ? 0.26 : 0.18, length: sprint ? 0.11 : 0.09 });
    noise(v, { from: rand(900, 1700), to: 500, q: 1, gain: soft ? 0.14 : 0.18, length: soft ? 0.14 : 0.07 });
    grains(v, { at: 0.01, count: sprint ? 4 : 2, span: 0.05, from: 2000, to: 4500, gain: 0.07, size: 0.012 });
    if (sprint) grains(v, { at: 0.02, count: 2, span: 0.05, from: 3500, to: 6000, gain: 0.05 });
  }

  // Air dan angin: beberapa loop, volumenya diatur dari posisi pemain.
  function createAmbient() {
    const loop = (buffer: AudioBuffer, ...chain: AudioNode[]) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      chain.reduce<AudioNode>((from, to) => from.connect(to), source);
      source.start();
    };

    // Riak air menjilat batu: noise yang membengkak pelan, tiap alun beda panjang.
    // Alunnya kelipatan bulat dari panjang loop, jadi sambungannya ga terdengar.
    const waterLength = 11;
    const waterBuffer = makeBuffer(waterLength, 2, (i, rate) => {
      const t = (i / rate / waterLength) * TAU;
      const swell = Math.max(0, Math.sin(t * 5)) ** 3 * 0.6 + Math.max(0, Math.sin(t * 8 + 1.3)) ** 4 * 0.45;
      return rand(-1, 1) * (0.12 + swell);
    });
    // Tetesan: nada pendek yang naik cepat, seperti gelembung.
    for (let n = 0; n < 9; n++) {
      const data = waterBuffer.getChannelData(n % 2);
      const size = Math.floor(ctx.sampleRate * rand(0.04, 0.08));
      const at = Math.floor(Math.random() * (data.length - size));
      const pitch = rand(500, 1100);
      const level = rand(0.15, 0.45);
      for (let i = 0; i < size; i++) {
        const k = i / size;
        data[at + i] += Math.sin((TAU * pitch * (1 + k * 0.6) * i) / ctx.sampleRate) * level * Math.sin(Math.PI * k) * (1 - k);
      }
    }
    const lap = gainNode(0);
    loop(waterBuffer, filterNode('bandpass', 750, 0.5), lap, bus);
    const depth = gainNode(0);
    loop(noiseBuffer, filterNode('lowpass', 200), depth, bus);

    const windFilter = filterNode('bandpass', 340, 0.9);
    const wind = gainNode(0);
    loop(noiseBuffer, windFilter, wind, bus);
    wind.gain.setTargetAtTime(0.05, ctx.currentTime, 1.5);
    // Dua LFO pelan yang ga sinkron, jadi hembusannya ga terdengar berulang.
    for (const [rate, amount, target] of [[0.07, 110, windFilter.frequency], [0.113, 0.022, wind.gain]] as const) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      lfo.connect(gainNode(amount)).connect(target);
      lfo.start();
    }

    let level = -1;
    return {
      near(closeness: number) {
        if (Math.abs(closeness - level) < 0.02) return;
        level = closeness;
        lap.gain.setTargetAtTime(0.06 + closeness * 0.2, ctx.currentTime, 0.2);
        depth.gain.setTargetAtTime(0.012 + closeness * 0.04, ctx.currentTime, 0.2);
      },
    };
  }

  /**
   * Dipanggil tiap frame: langkah kaki dan jarak ke tepi air.
   * `dt` waktu animasi, supaya irama langkah sama dengan kaki di layar.
   */
  function update(bout: Bout, fighters: readonly Player[], dt: number) {
    if (!ctx) return;
    if (bout !== lastBout) {
      cancelBoss();
      lastBout = bout;
    }
    // Makin dekat ke tepi arena, makin jelas airnya.
    ambient?.near(Math.min(1, Math.max(...fighters.map((p) => Math.hypot(p.x, p.z))) / bout.tuning.arena.radius) ** 2);

    if (dt <= 0) return;
    fighters.forEach((p, i) => walk(p, steps[i], dt));
  }

  function walk(p: Player, gait: { stride: number; shuffle: number }, dt: number) {
    if (p.state === 'run') {
      // Sama dengan gait di render/hero.ts: kaki menapak tiap setengah putaran.
      const before = Math.floor((gait.stride - Math.PI / 2) / Math.PI);
      gait.stride += dt * p.speed * 2;
      if (Math.floor((gait.stride - Math.PI / 2) / Math.PI) > before) footstep(p.speed > 5 ? 'sprint' : 'run');
    } else if (p.state === 'guard' && p.speed > 0) {
      gait.shuffle += dt;
      if (gait.shuffle >= 0.42) {
        gait.shuffle = 0;
        footstep('guard');
      }
    }
  }

  /** `data` opsional: isi event dari sim (attack, damage, move, windup). */
  function play(name: EventName, data?: SoundData) {
    if (!ctx || !sounds[name]) return;
    const boss = name === 'windup';
    if (boss || ['stagger', 'death', 'win'].includes(name)) cancelBoss();
    // Ancang-ancang diputar lebih cepat atau lambat, supaya puncaknya tetap pas.
    const speed = boss && data?.attack && data.windup ? BOSS_ATTACKS[data.attack].windup / data.windup : undefined;
    const voiced = playBaked(recipeKey(name, data), speed);
    if (!voiced) sounds[name](data);
    else if (boss) bossVoice = voiced;
  }

  if (!context) {
    bake().catch((error) => console.warn('Efek suara tetap disintesis langsung:', error));
  }

  return { unlock, play, update, step: footstep };
}
