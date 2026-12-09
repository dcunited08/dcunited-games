// Procedural Web Audio API synthesizer for Elves in Paradise: Elf Bowling 2.
// Zero external audio files required; unlocks on first user gesture and respects mute toggle.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.slideNode = null;
    this.slideFilter = null;
    this.slideGain = null;
    this.scoreTickStep = 0;
  }

  unlock() {
    if (this.muted) return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.015);
    }
    if (this.muted) {
      this.stopSlide();
    }
  }

  createNoiseBuffer(ctx) {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  tone(freq, startOffset, duration, { type = 'triangle', gain = 0.14, endFreq = null } = {}) {
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + Math.min(0.015, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain || ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noiseBurst(startOffset, duration, { filterFreq = 1200, filterType = 'bandpass', gain = 0.14, q = 1.2 } = {}) {
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + startOffset;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain || ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playElevatorFanfare() {
    this.tone(261.6, 0.0, 0.12, { type: 'sawtooth', gain: 0.08 });
    this.tone(329.6, 0.11, 0.12, { type: 'sawtooth', gain: 0.08 });
    this.tone(392.0, 0.22, 0.14, { type: 'sawtooth', gain: 0.09 });
    this.tone(523.3, 0.35, 0.24, { type: 'sawtooth', gain: 0.10 });
  }

  playElevatorSnag() {
    this.tone(240, 0.0, 0.16, { type: 'sawtooth', gain: 0.09, endFreq: 180 });
    this.tone(220, 0.25, 0.16, { type: 'sawtooth', gain: 0.09, endFreq: 160 });
    this.tone(520, 0.55, 0.45, { type: 'sine', gain: 0.12, endFreq: 140 });
  }

  playGrab() {
    this.tone(280, 0, 0.10, { type: 'sine', gain: 0.13, endFreq: 540 });
  }

  playLockAim() {
    this.tone(660, 0, 0.07, { type: 'square', gain: 0.08, endFreq: 880 });
  }

  playLaunch() {
    // Slingshot stretch twang + snap whoosh
    this.tone(160, 0, 0.18, { type: 'triangle', gain: 0.16, endFreq: 520 });
    this.tone(320, 0.06, 0.14, { type: 'sine', gain: 0.10, endFreq: 740 });
    this.noiseBurst(0.04, 0.20, { filterFreq: 1600, gain: 0.10 });
  }

  updateSlide(speedRatio) {
    if (this.muted || speedRatio <= 0.02) {
      this.stopSlide();
      return;
    }
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;
    if (!this.slideNode) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      src.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain || ctx.destination);
      src.start();
      this.slideNode = src;
      this.slideFilter = filter;
      this.slideGain = g;
    }
    const clamped = Math.max(0, Math.min(1, speedRatio));
    const now = ctx.currentTime;
    this.slideFilter.frequency.setTargetAtTime(340 + clamped * 920, now, 0.04);
    this.slideGain.gain.setTargetAtTime(0.015 + clamped * 0.075, now, 0.04);
  }

  stopSlide() {
    if (this.slideNode) {
      try {
        this.slideNode.stop();
        this.slideNode.disconnect();
      } catch {
        // already stopped
      }
      this.slideNode = null;
      this.slideFilter = null;
      this.slideGain = null;
    }
  }

  playCollision() {
    this.tone(185, 0, 0.12, { type: 'triangle', gain: 0.20, endFreq: 82 });
    this.tone(360, 0.04, 0.16, { type: 'sine', gain: 0.10, endFreq: 210 });
    this.noiseBurst(0, 0.07, { filterFreq: 900, gain: 0.12 });
  }

  playSideFall() {
    this.tone(700, 0, 0.45, { type: 'sine', gain: 0.11, endFreq: 190 });
    this.noiseBurst(0.42, 0.24, { filterFreq: 680, filterType: 'lowpass', gain: 0.18 });
    this.tone(120, 0.42, 0.22, { type: 'sawtooth', gain: 0.12, endFreq: 55 });
  }

  playSharkChomp() {
    // Water splash + snappy jaws chomp
    this.noiseBurst(0.05, 0.40, { filterFreq: 1400, gain: 0.18, q: 0.8 });
    this.tone(150, 0.26, 0.14, { type: 'sawtooth', gain: 0.18, endFreq: 65 });
    this.noiseBurst(0.28, 0.10, { filterFreq: 2600, gain: 0.16 });
  }

  playMoaiWhistle() {
    this.tone(1100, 0, 0.38, { type: 'sine', gain: 0.12, endFreq: 220 });
  }

  playMoaiThud() {
    // Heavy squash impact + deep "Hi there" two-syllable vocal synth cadence
    this.tone(110, 0, 0.26, { type: 'triangle', gain: 0.24, endFreq: 38 });
    this.noiseBurst(0, 0.18, { filterFreq: 320, filterType: 'lowpass', gain: 0.22 });
    this.tone(118, 0.32, 0.22, { type: 'sawtooth', gain: 0.09, endFreq: 132 });
    this.tone(102, 0.58, 0.30, { type: 'sawtooth', gain: 0.09, endFreq: 86 });
  }

  playFart() {
    this.tone(95, 0, 0.32, { type: 'sawtooth', gain: 0.13, endFreq: 58 });
    this.noiseBurst(0.02, 0.28, { filterFreq: 260, filterType: 'lowpass', gain: 0.12 });
  }

  playIcebergHit(type) {
    if (type === 'balloon') {
      this.noiseBurst(0, 0.06, { filterFreq: 2400, gain: 0.16 });
      this.tone(520, 0, 0.06, { type: 'sine', gain: 0.10, endFreq: 980 });
    } else if (type === 'headshot') {
      this.tone(784, 0, 0.09, { type: 'triangle', gain: 0.14 });
      this.tone(1046.5, 0.08, 0.18, { type: 'triangle', gain: 0.16 });
    } else if (type === 'penguin') {
      this.tone(620, 0, 0.12, { type: 'sine', gain: 0.12, endFreq: 340 });
    } else if (type === 'weak_spot_crack') {
      this.noiseBurst(0, 0.12, { filterFreq: 1800, gain: 0.14 });
    } else if (type === 'iceberg_sunk') {
      this.tone(180, 0, 0.45, { type: 'sawtooth', gain: 0.14, endFreq: 52 });
      this.noiseBurst(0.08, 0.55, { filterFreq: 850, filterType: 'lowpass', gain: 0.20 });
    }
  }

  playCoinToss() {
    this.tone(240, 0.72, 0.24, { type: 'sine', gain: 0.13, endFreq: 720 });
    this.tone(130, 1.72, 0.18, { type: 'triangle', gain: 0.16, endFreq: 65 });
  }

  playRoundComplete() {
    this.scoreTickStep = 0;
    // Retro surf-guitar riff (E major / Mixolydian quick pluck)
    const notes = [329.6, 415.3, 493.9, 554.4, 587.3, 554.4, 493.9, 415.3];
    notes.forEach((f, i) => {
      this.tone(f, i * 0.095, 0.11, { type: 'sawtooth', gain: 0.075 });
    });
  }

  playScoreTick() {
    const pitch = 520 + (this.scoreTickStep % 8) * 65;
    this.scoreTickStep += 1;
    this.tone(pitch, 0, 0.10, { type: 'square', gain: 0.08 });
    this.tone(pitch * 1.25, 0.08, 0.12, { type: 'square', gain: 0.08 });
  }

  playGameOver(santaWon) {
    if (santaWon) {
      [523.3, 659.3, 784.0, 1046.5].forEach((f, i) => {
        this.tone(f, i * 0.14, 0.28, { type: 'triangle', gain: 0.13 });
      });
    } else {
      // Classic sad trombone
      this.tone(311.1, 0.0, 0.25, { type: 'sawtooth', gain: 0.08 });
      this.tone(293.7, 0.26, 0.25, { type: 'sawtooth', gain: 0.08 });
      this.tone(277.2, 0.52, 0.25, { type: 'sawtooth', gain: 0.08 });
      this.tone(261.6, 0.78, 0.55, { type: 'sawtooth', gain: 0.09, endFreq: 246 });
    }
  }
}
