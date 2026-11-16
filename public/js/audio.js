// public/js/audio.js
// All game sound synthesized with the Web Audio API. No imports, no audio files.

const sfx = (() => {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let musicTimer = null;
  let musicPlaying = false;
  let pitch = 1;      // play()'s rate for the sounds that take one

  function ensureNoiseBuffer() {
    if (noiseBuffer) return noiseBuffer;
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * 1.5));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return (noiseBuffer = buffer);
  }

  function tone(type, f0, f1, dur, vol = 1, delay = 0) {
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 0.001), t0 + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, filterType, f0, f1, vol = 1, delay = 0) {
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = ensureNoiseBuffer();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let filter = null;
    if (filterType === 'bandpass') {
      filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(f1, 0.001), t0 + dur);
      filter.Q.value = 1.2;
      src.connect(filter);
      filter.connect(g);
    } else if (filterType === 'lowpass') {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(f1, 0.001), t0 + dur);
      filter.Q.value = 0.7;
      src.connect(filter);
      filter.connect(g);
    } else if (filterType === 'highpass') {
      filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(f1, 0.001), t0 + dur);
      filter.Q.value = 0.7;
      src.connect(filter);
      filter.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  const sounds = {
    wind() {
      noise(0.012, 'bandpass', 2500, 2500, 0.35);
      tone('square', 900, 900, 0.012, 0.25);
    },
    jump() {
      tone('sine', 300, 620, 0.12, 0.5);
    },
    land() {
      tone('sine', 120, 50, 0.1, 0.6);
      noise(0.08, 'lowpass', 180, 80, 0.25);
    },
    transform() {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, t0);
      osc.frequency.exponentialRampToValueAtTime(520, t0 + 0.25);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(400, t0);
      bp.frequency.exponentialRampToValueAtTime(1200, t0 + 0.25);
      bp.Q.value = 1.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
      osc.connect(bp);
      bp.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.27);
      tone('square', 1200, 1200, 0.04, 0.3, 0.26);
      tone('square', 1730, 1730, 0.04, 0.3, 0.26);
    },
    swing() {
      noise(0.12, 'bandpass', 600, 1800, 0.4);
    },
    // weapon sounds (docs/ROUND8-WEAPONS.md section 4): one family per weapon class, each a little different every time through `pitch` (play's third argument)
    blade() { noise(0.1, 'bandpass', 900 * pitch, 3200 * pitch, 0.38); tone('triangle', 1700 * pitch, 2300 * pitch, 0.05, 0.1, 0.03); },
    blunt() { noise(0.16, 'lowpass', 900 * pitch, 250 * pitch, 0.5); tone('sine', 110 * pitch, 60, 0.12, 0.3); },
    pierce() { noise(0.07, 'highpass', 2500 * pitch, 4500 * pitch, 0.3); tone('sawtooth', 600 * pitch, 1500 * pitch, 0.06, 0.1); },
    whip() { noise(0.09, 'highpass', 1800 * pitch, 6000 * pitch, 0.38); tone('square', 3000 * pitch, 900 * pitch, 0.04, 0.12, 0.05); },
    bow() { tone('triangle', 320 * pitch, 140 * pitch, 0.09, 0.3); noise(0.06, 'highpass', 3000 * pitch, 3000 * pitch, 0.2, 0.02); },
    clang() { tone('square', 1400 * pitch, 1200 * pitch, 0.1, 0.22); tone('triangle', 2100 * pitch, 2000 * pitch, 0.16, 0.18); noise(0.04, 'highpass', 3500, 3500, 0.3); },
    hit() {
      tone('square', 220, 90, 0.08, 0.45);
      noise(0.05, 'highpass', 2000, 2000, 0.3);
    },
    heavy() {
      tone('square', 160, 80, 0.18, 0.55);
      noise(0.12, 'highpass', 1500, 1500, 0.45);
    },
    ram() {
      tone('square', 160, 80, 0.18, 0.55);
      noise(0.12, 'highpass', 1500, 1500, 0.45);
      tone('sine', 60, 60, 0.3, 0.6);
    },
    hurt() {
      tone('triangle', 500, 200, 0.2, 0.45);
    },
    pickup() {
      tone('sine', 660, 660, 0.08, 0.4);
      tone('sine', 990, 990, 0.08, 0.4, 0.08);
    },
    throw() {
      noise(0.12, 'bandpass', 900, 2600, 0.45);
    },
    thud() {
      tone('sine', 180, 180, 0.06, 0.5);
      tone('square', 2000, 2000, 0.004, 0.2);
    },
    spark() {
      noise(0.03, 'highpass', 5000, 5000, 0.35);
    },
    low() {
      tone('square', 2000, 2000, 0.004, 0.15);
    },
    chapter() {
      [523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.6, 0.35, i * 0.12));
    },
    win() {
      [523, 659, 784, 1047, 1319].forEach((f, i) => {
        const dur = i === 4 ? 0.8 : 0.1;
        tone('triangle', f, f, dur, 0.4, i * 0.1);
      });
    },
    lose() {
      [392, 330, 262].forEach((f, i) => tone('triangle', f, f, 0.25, 0.4, i * 0.18));
    },
    zap() {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 90;
      const trem = ctx.createOscillator();
      trem.type = 'square';
      trem.frequency.value = 30;
      const tremG = ctx.createGain();
      tremG.gain.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0.4;
      trem.connect(tremG);
      tremG.connect(g.gain);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      trem.start(t0);
      osc.stop(t0 + 0.32);
      trem.stop(t0 + 0.32);
    },
  };

  const MUSIC_NOTES = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5, 1318.5];
  const MUSIC_STEP = 0.5;

  function scheduleMusicStep(step) {
    const t = ctx.currentTime + 0.1;
    const f = MUSIC_NOTES[step % MUSIC_NOTES.length];
    tone('sine', f, f, 0.45, 0.08, t - ctx.currentTime);
    tone('triangle', f, f, 0.4, 0.05, t - ctx.currentTime + 0.02);
  }

  return {
    setVolume(v) { if (master) master.gain.value = Math.max(0, Math.min(1, v)); },
    init() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume();
        return;
      }
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    },
    play(name, vol = 1, rate = 1) {
      if (!ctx || !master) return;
      pitch = Number.isFinite(rate) && rate > .3 && rate < 3 ? rate : 1;
      const fn = sounds[name];
      if (typeof fn !== 'function') return;
      const saved = master.gain.value;
      master.gain.value = saved * vol;
      fn();
      master.gain.value = saved;
    },
    startMusic() {
      if (!ctx || !master) return;
      if (musicPlaying) return;
      musicPlaying = true;
      let step = 0;
      const tick = () => {
        if (!ctx || !master) {
          musicPlaying = false;
          return;
        }
        scheduleMusicStep(step);
        step = (step + 1) % MUSIC_NOTES.length;
      };
      tick();
      musicTimer = setInterval(tick, MUSIC_STEP * 1000);
    },
    stopMusic() {
      if (musicTimer) {
        clearInterval(musicTimer);
        musicTimer = null;
      }
      musicPlaying = false;
    },
  };
})();

export { sfx };
