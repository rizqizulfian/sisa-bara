// Semua suara disintesis, jadi ga ada file aset.
export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;

  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    ctx.resume();
  }

  function envelope(volume, attack, length, delay) {
    const gain = ctx.createGain();
    const start = ctx.currentTime + delay;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(master);
    return { gain, start };
  }

  function noise({ from, to, length, volume, type = 'bandpass', q = 1, attack = 0.02, delay = 0 }) {
    if (!ctx) return;
    const { gain, start } = envelope(volume, attack, length, delay);
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    source.connect(filter).connect(gain);
    source.start(start);
    source.stop(start + length);
  }

  function tone({ from, to = from, length, volume, type = 'sine', attack = 0.005, delay = 0 }) {
    if (!ctx) return;
    const { gain, start } = envelope(volume, attack, length, delay);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + length);
  }

  const sounds = {
    roll() {
      noise({ from: 350, to: 1900, length: 0.24, volume: 0.5, q: 0.8, attack: 0.06 });
      noise({ from: 900, to: 180, length: 0.2, volume: 0.35, type: 'lowpass', delay: 0.2 });
      tone({ from: 120, to: 50, length: 0.16, volume: 0.45, delay: 0.24 });
    },
    backstep() {
      noise({ from: 1400, to: 400, length: 0.18, volume: 0.35 });
    },
    swing() {
      noise({ from: 800, to: 3200, length: 0.2, volume: 0.3, q: 2, delay: 0.12 });
    },
    hit() {
      noise({ from: 4000, to: 600, length: 0.14, volume: 0.7, type: 'highpass' });
      tone({ from: 190, to: 45, length: 0.22, volume: 0.9, type: 'triangle' });
    },
    perfect() {
      tone({ from: 1320, length: 0.7, volume: 0.3 });
      tone({ from: 1976, length: 0.9, volume: 0.2, delay: 0.04 });
      noise({ from: 6000, to: 900, length: 0.5, volume: 0.25, q: 3 });
    },
    evade() {
      noise({ from: 2400, to: 700, length: 0.16, volume: 0.3, q: 4 });
    },
    hurt() {
      tone({ from: 140, to: 40, length: 0.35, volume: 1, type: 'sawtooth' });
      noise({ from: 1200, to: 150, length: 0.25, volume: 0.6, type: 'lowpass' });
    },
    windup() {
      tone({ from: 70, to: 105, length: 0.5, volume: 0.22, type: 'sawtooth', attack: 0.15 });
    },
    strike() {
      noise({ from: 500, to: 120, length: 0.3, volume: 0.55, type: 'lowpass' });
    },
    stagger() {
      tone({ from: 440, to: 110, length: 0.6, volume: 0.4, type: 'square' });
      noise({ from: 3000, to: 300, length: 0.45, volume: 0.45 });
    },
    block() {
      tone({ from: 880, to: 620, length: 0.18, volume: 0.35, type: 'square' });
      noise({ from: 5000, to: 1500, length: 0.12, volume: 0.55, type: 'highpass' });
      tone({ from: 120, to: 60, length: 0.2, volume: 0.6 });
    },
    guardbreak() {
      tone({ from: 320, to: 70, length: 0.5, volume: 0.6, type: 'square' });
      noise({ from: 3500, to: 200, length: 0.4, volume: 0.65 });
    },
    nostamina() {
      tone({ from: 160, length: 0.09, volume: 0.25, type: 'square' });
    },
    death() {
      tone({ from: 110, to: 38, length: 2.2, volume: 0.6, type: 'sawtooth', attack: 0.3 });
    },
    win() {
      [392, 523, 659].forEach((f, i) => tone({ from: f, length: 1.8, volume: 0.25, delay: i * 0.18, attack: 0.05 }));
    },
  };

  return { unlock, play: (name) => sounds[name]?.() };
}
