// Musik adaptif, disusun dan disintesis di tempat: ga ada file aset.
// Punya AudioContext sendiri, terpisah dari efek suara di audio.ts.

const STORAGE = 'sisa-bara.music.muted.v1';
const VOLUME = 0.3;
const LOOKAHEAD = 0.2;
const TICK = 25;

/** Yang perlu diketahui musik soal pertarungannya. */
export interface Fight {
  result: 'won' | 'lost' | null;
  enraged: boolean;
  windup: boolean;
}
export type GameMode = 'title' | 'play' | 'paused' | 'over';
type Track = 'title' | 'fight' | 'won' | 'lost';

interface Deck {
  name: Track;
  bus: GainNode;
  rage: GainNode;
  echo: GainNode;
  step: number;
  next: number;
  enraged: boolean;
}
interface Note {
  note: number;
  length: number;
  volume: number;
  type?: OscillatorType;
  attack?: number;
  release?: number;
  cutoff?: number;
  detune?: number;
  vibrato?: number;
}
interface Hit {
  length: number;
  volume: number;
  type?: BiquadFilterType;
  frequency: number;
  q?: number;
}

const NOTES: Record<string, number> = { C: 0, 'C#': 1, D: 2, E: 4, F: 5, G: 7, A: 9, Bb: 10 };
const midi = (name: string) => NOTES[name.slice(0, -1)] + 12 * (Number(name.slice(-1)) + 1);
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

// "D5:6 -:2" = not D5 sepanjang 6 langkah, lalu diam 2 langkah.
function melody(bars: string[], stepsPerBar: number) {
  const notes = new Map<number, { note: number; length: number }>();
  bars.forEach((bar, i) => {
    let at = i * stepsPerBar;
    for (const token of bar.split(' ')) {
      const [name, length] = token.split(':');
      if (name !== '-') notes.set(at, { note: midi(name), length: Number(length) });
      at += Number(length);
    }
  });
  return notes;
}

const CHORDS: Record<string, string[]> = {
  Dm: ['D3', 'A3', 'D4', 'F4'],
  Bb: ['Bb2', 'F3', 'Bb3', 'D4'],
  Gm: ['G2', 'D3', 'G3', 'Bb3'],
  A: ['A2', 'E3', 'A3', 'C#4'],
  F: ['F2', 'C3', 'F3', 'A3'],
  C: ['C3', 'G3', 'C4', 'E4'],
};
const chords = (names: string) => names.split(' ').map((name) => CHORDS[name].map(midi));

const TITLE = {
  bpm: 62,
  stepsPerBeat: 2,
  stepsPerBar: 8,
  chords: chords('Dm Bb Gm A Dm F Gm A'),
  melody: melody([
    'A4:4 D5:2 F5:2',
    'E5:2 D5:6',
    'Bb4:4 D5:2 G5:2',
    'F5:2 E5:4 -:2',
    'A5:4 G5:2 F5:2',
    'C5:4 A4:4',
    'D5:2 Bb4:2 G4:4',
    'C#5:6 -:2',
  ], 8),
};

const FIGHT = {
  bpm: 116,
  stepsPerBeat: 4,
  stepsPerBar: 16,
  chords: chords('Dm Dm Bb A Dm Dm Gm A Bb C Dm Dm Gm Bb A A'),
  melody: melody([
    'D5:6 F5:2 E5:4 D5:4',
    'A4:8 C5:4 D5:4',
    'F5:6 D5:2 Bb4:8',
    'E5:6 C#5:2 A4:8',
    'D5:6 F5:2 G5:4 A5:4',
    'A5:8 G5:4 F5:4',
    'G5:6 D5:2 Bb4:4 D5:4',
    'C#5:8 E5:8',
    'D5:4 F5:4 Bb5:8',
    'G5:4 E5:4 C5:4 E5:4',
    'F5:6 E5:2 D5:8',
    'A4:4 D5:4 F5:4 A5:4',
    'Bb5:6 A5:2 G5:8',
    'F5:6 G5:2 F5:4 D5:4',
    'E5:12 F5:4',
    'E5:8 C#5:4 A4:4',
  ], 16),
};

export function createMusic() {
  // Kosong sampai unlock(); yang bisa jalan sebelum itu mengecek `ctx` dulu.
  let ctx!: AudioContext;
  let master!: GainNode;
  let duck!: GainNode;
  let noiseBuffer!: AudioBuffer;
  let deck: Deck | null = null;
  let wanted: Track = 'title';
  let enraged = false;
  let paused = false;
  let telegraph = false;
  let blurred = false;
  let level = 1;
  let muted = false;
  try {
    muted = localStorage.getItem(STORAGE) === '1';
  } catch {
    // Storage diblokir: musik nyala.
  }

  function glide(param: AudioParam, value: number, seconds: number) {
    const now = ctx.currentTime;
    const from = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    param.linearRampToValueAtTime(value, now + seconds);
  }

  // Jeda dikecilkan, jendela ga fokus dibisukan, ancang-ancang boss dikasih ruang.
  function applyLevel() {
    if (!ctx) return;
    const next = blurred ? 0 : paused ? 0.35 : telegraph ? 0.5 : 1;
    if (next === level) return;
    level = next;
    glide(duck.gain, next, next === 1 ? 0.5 : 0.15);
  }

  function voice(out: AudioNode, at: number, { note, length, volume, type = 'sine', attack = 0.01, release = 0.08, cutoff, detune = 0, vibrato = 0 }: Note) {
    const gain = ctx.createGain();
    const hold = at + Math.max(attack, length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + attack);
    gain.gain.setValueAtTime(volume, hold);
    gain.gain.linearRampToValueAtTime(0, hold + release);
    let input: AudioNode = gain;
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = cutoff;
      filter.connect(gain);
      input = filter;
    }
    gain.connect(out);

    for (const cents of detune ? [-detune, detune] : [0]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz(note);
      osc.detune.value = cents;
      if (vibrato) {
        const lfo = ctx.createOscillator();
        const depth = ctx.createGain();
        lfo.frequency.value = 5;
        depth.gain.value = vibrato;
        lfo.connect(depth).connect(osc.detune);
        lfo.start(at);
        lfo.stop(hold + release);
      }
      osc.connect(input);
      osc.start(at);
      osc.stop(hold + release);
    }
  }

  function hit(out: AudioNode, at: number, { length, volume, type = 'bandpass', frequency, q = 1 }: Hit) {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noiseBuffer;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, Math.random() * 0.5);
    source.stop(at + length);
  }

  function drum(out: AudioNode, at: number, from: number, to: number, length: number, volume: number) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length);
    hit(out, at, { length: 0.07, volume: volume * 0.35, type: 'lowpass', frequency: 900 });
  }

  function titleStep(d: Deck, step: number, at: number, seconds: number) {
    const inBar = step % TITLE.stepsPerBar;
    const chord = TITLE.chords[Math.floor(step / TITLE.stepsPerBar) % TITLE.chords.length];
    if (inBar === 0) {
      for (const note of chord.slice(0, 3)) {
        voice(d.bus, at, { note, length: seconds * 7, volume: 0.055, type: 'triangle', attack: 1.2, release: 1.6, cutoff: 900, detune: 5 });
      }
    }
    const pluck = chord[[0, 1, 2, 3, 2, 3, 2, 1][inBar]] + 12;
    voice(d.echo, at, { note: pluck, length: 0.02, volume: 0.07, type: 'triangle', attack: 0.006, release: 0.9 });
    const lead = TITLE.melody.get(step);
    if (lead) {
      voice(d.echo, at, { note: lead.note, length: seconds * lead.length * 0.9, volume: 0.15, attack: 0.12, release: 0.5, vibrato: 9 });
    }
  }

  function fightStep(d: Deck, step: number, at: number, seconds: number) {
    const inBar = step % 16;
    const bar = Math.floor(step / 16);
    const chord = FIGHT.chords[bar];
    const root = chord[0] < midi('C3') ? chord[0] : chord[0] - 12;
    const fill = bar % 8 === 7 && inBar >= 8;

    if (inBar === 0) {
      for (const note of chord.slice(1)) {
        voice(d.bus, at, { note, length: seconds * 15, volume: 0.032, type: 'sawtooth', attack: 0.25, release: 0.4, cutoff: 1100, detune: 8 });
      }
    }
    if (inBar % 2 === 0) {
      const octave = inBar === 6 || inBar === 14 ? 12 : 0;
      voice(d.bus, at, { note: root + octave, length: seconds * 1.2, volume: inBar % 8 === 0 ? 0.13 : 0.09, type: 'sawtooth', cutoff: 420 });
      hit(d.bus, at, { length: 0.04, volume: inBar % 4 === 0 ? 0.035 : 0.06, type: 'highpass', frequency: 6500 });
    }
    if (inBar === 0 || inBar === 6 || inBar === 8) drum(d.bus, at, 130, 48, 0.28, inBar === 6 ? 0.2 : 0.34);
    if (inBar === 4 || inBar === 12) hit(d.bus, at, { length: 0.16, volume: 0.2, frequency: 1800, q: 0.8 });
    if (fill && inBar % 2 === 0) drum(d.bus, at, 240 - inBar * 9, 80, 0.18, 0.2);

    const lead = FIGHT.melody.get(step);
    if (lead) {
      voice(d.echo, at, { note: lead.note, length: seconds * lead.length * 0.85, volume: 0.085, type: 'sawtooth', attack: 0.04, release: 0.18, cutoff: 2200, detune: 7, vibrato: 7 });
      voice(d.rage, at, { note: lead.note - 12, length: seconds * lead.length * 0.85, volume: 0.07, type: 'square', attack: 0.02, release: 0.14, cutoff: 1500, detune: 10 });
    }

    // Lapisan amarah: selalu dijadwalkan, volumenya yang dinaikkan.
    const arp = chord[[1, 2, 3, 2][inBar % 4]] + 12;
    voice(d.rage, at, { note: arp, length: seconds * 0.6, volume: 0.04, type: 'square', release: 0.04, cutoff: 2600 });
    hit(d.rage, at, { length: 0.03, volume: inBar % 2 ? 0.07 : 0.03, type: 'highpass', frequency: 8000 });
    if (inBar === 3 || inBar === 10 || inBar === 14) drum(d.rage, at, 170, 70, 0.2, 0.22);
    if (inBar === 0 && bar % 4 === 0) hit(d.rage, at, { length: 1.4, volume: 0.13, type: 'highpass', frequency: 4500 });
  }

  // Penutup: menunggu dulu sampai suara mati/menang di audio.ts lewat.
  function cue(d: Deck, result: 'won' | 'lost') {
    const at = ctx.currentTime + (result === 'won' ? 2.3 : 2.5);
    const pad = result === 'won' ? ['C3', 'G3', 'E4'] : ['D3', 'A3', 'F4'];
    // Menang ikut akor C mayor bunyi menang; kalah turun pelan ke D.
    const line = result === 'won' ? ['E5', 'G5', 'D5', 'C5'] : ['A4', 'F4', 'E4', 'D4'];
    for (const name of pad) {
      voice(d.bus, at, { note: midi(name), length: 4, volume: 0.05, type: 'triangle', attack: 1.2, release: 2.5, cutoff: 900, detune: 5 });
    }
    line.forEach((name, i) => {
      const last = i === line.length - 1;
      voice(d.echo, at + 0.4 + i * 0.75, { note: midi(name), length: last ? 2.4 : 0.6, volume: 0.13, attack: 0.08, release: last ? 2 : 0.5, vibrato: 8 });
    });
  }

  function createDeck(name: Track): Deck {
    const bus = ctx.createGain();
    const rage = ctx.createGain();
    const echo = ctx.createGain();
    const delay = ctx.createDelay(1);
    const damp = ctx.createBiquadFilter();
    const feedback = ctx.createGain();
    delay.delayTime.value = name === 'fight' ? (60 / FIGHT.bpm) * 0.75 : (60 / TITLE.bpm) * 0.75;
    damp.frequency.value = 1800;
    feedback.gain.value = 0.35;
    rage.gain.value = 0;
    rage.connect(bus);
    echo.connect(bus);
    echo.connect(delay).connect(damp).connect(bus);
    damp.connect(feedback).connect(delay);
    bus.gain.value = 0;
    bus.connect(duck);
    glide(bus.gain, 1, name === 'fight' ? 0.8 : 1.5);
    return { name, bus, rage, echo, step: 0, next: ctx.currentTime + 0.05, enraged: false };
  }

  function fadeOut(old: Deck, seconds: number) {
    glide(old.bus.gain, 0, seconds);
    setTimeout(() => old.bus.disconnect(), (seconds + LOOKAHEAD + 0.5) * 1000);
  }

  function tick() {
    if (ctx.state !== 'running') return;
    if (deck?.name !== wanted) {
      const ending = wanted === 'won' || wanted === 'lost' ? wanted : null;
      if (deck) fadeOut(deck, ending ? 0.5 : 1.4);
      deck = createDeck(wanted);
      if (ending) cue(deck, ending);
    }
    const theme = deck.name === 'title' ? TITLE : deck.name === 'fight' ? FIGHT : null;
    if (!theme) return;
    if (deck.enraged !== enraged) {
      deck.enraged = enraged;
      glide(deck.rage.gain, enraged ? 1 : 0, 2);
    }
    const seconds = 60 / theme.bpm / theme.stepsPerBeat;
    const play = theme === TITLE ? titleStep : fightStep;
    // Kalau timer sempat ditahan browser, lompati saja, jangan dikejar.
    if (deck.next < ctx.currentTime) deck.next = ctx.currentTime + 0.05;
    while (deck.next < ctx.currentTime + LOOKAHEAD) {
      play(deck, deck.step, deck.next, seconds);
      deck.step = (deck.step + 1) % (theme.chords.length * theme.stepsPerBar);
      deck.next += seconds;
    }
  }

  // Browser baru mengizinkan suara setelah ada gerakan dari pemain.
  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      master.connect(ctx.destination);
      duck = ctx.createGain();
      duck.connect(master);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      applyLevel();
      setInterval(tick, TICK);
    }
    if (!document.hidden) ctx.resume();
  }

  for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, unlock, true);
  addEventListener('blur', () => {
    blurred = true;
    applyLevel();
  });
  addEventListener('focus', () => {
    blurred = false;
    applyLevel();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ctx?.suspend();
    else ctx?.resume();
  });

  // Dipanggil tiap frame dari loop utama.
  function update(mode: GameMode, fight: Fight) {
    wanted = mode === 'title' ? 'title' : fight.result ?? 'fight';
    enraged = fight.enraged;
    paused = mode === 'paused';
    telegraph = mode === 'play' && fight.windup;
    applyLevel();
  }

  function toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem(STORAGE, muted ? '1' : '0');
    } catch {
      // Tanpa storage, pilihannya berlaku sampai halaman ditutup.
    }
    if (ctx) glide(master.gain, muted ? 0 : VOLUME, 0.15);
    return muted;
  }

  return { update, toggleMute };
}
