// Every sound in the game, synthesised with WebAudio: no sound files, no
// network, nothing to load. A tiny synth: short oscillator blips for pickups
// and chops, a filtered noise burst for a hit, a slow descending howl for
// wolves, and a soft two-note chime when dawn breaks.

export function createAudio() {
  let context = null;
  let muted = false;
  let master = null;

  function ensure() {
    if (context !== null) return context;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0.35;
    master.connect(context.destination);
    return context;
  }

  function tone(frequency, duration, type, volume, slideTo) {
    const ctx = ensure();
    if (ctx === null || muted) return;
    if (ctx.state === 'suspended') ctx.resume();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + duration);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
  }

  function noise(duration, volume, cutoff) {
    const ctx = ensure();
    if (ctx === null || muted) return;
    if (ctx.state === 'suspended') ctx.resume();
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start();
  }

  return {
    /** The chop of an axe, the crack of stone, the rustle of a picked berry. */
    chop() { noise(0.09, 0.5, 900); tone(180, 0.08, 'triangle', 0.25, 90); },
    pickup() { tone(660, 0.09, 'sine', 0.3, 990); },
    craft() { tone(392, 0.12, 'triangle', 0.3); tone(587, 0.16, 'triangle', 0.25); },
    eat() { tone(520, 0.07, 'sine', 0.3, 700); tone(780, 0.09, 'sine', 0.22, 900); },
    hurt() { noise(0.18, 0.6, 400); tone(110, 0.2, 'sawtooth', 0.3, 55); },
    wolfDown() { tone(220, 0.25, 'sawtooth', 0.25, 70); noise(0.2, 0.3, 500); },
    /** A lone howl: a slow fall with a trembling tail. */
    howl() {
      const ctx = ensure();
      if (ctx === null || muted) return;
      if (ctx.state === 'suspended') ctx.resume();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const wobble = ctx.createOscillator();
      const wobbleGain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(620, ctx.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(340, ctx.currentTime + 1.1);
      wobble.frequency.value = 7;
      wobbleGain.gain.value = 14;
      wobble.connect(wobbleGain);
      wobbleGain.connect(oscillator.frequency);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.3);
      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start();
      wobble.start();
      oscillator.stop(ctx.currentTime + 1.35);
      wobble.stop(ctx.currentTime + 1.35);
    },
    dawn() { tone(523, 0.18, 'sine', 0.22); setTimeout(() => tone(784, 0.3, 'sine', 0.2), 160); },
    deny() { tone(160, 0.12, 'square', 0.15, 120); },
    toggleMute() {
      muted = !muted;
      return muted;
    },
  };
}
