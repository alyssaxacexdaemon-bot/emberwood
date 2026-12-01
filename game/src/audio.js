// Every sound in the game, synthesised with WebAudio: no sound files, no
// network, nothing to load. A tiny synth: short oscillator blips for pickups
// and chops, a filtered noise burst for a hit, a slow descending howl for
// wolves, and a soft two-note chime when dawn breaks. On top of that, three
// looping ambience beds (wind, rain, fire) whose gains follow the world, and
// every sound runs through a master bus with a limiter so storms, fires and
// combat never clip.

export function createAudio() {
  let context = null;
  let muted = false;
  let master = null;
  let limiter = null;
  // Looping ambience nodes, built once and never stopped: only their gains move.
  let ambience = null;

  /** A small random pitch wobble, so repeated actions never sound robotic. */
  function vary() {
    return 0.88 + Math.random() * 0.24;
  }

  function ensure() {
    if (context !== null) return context;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    context = new AudioContext();
    limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    limiter.connect(context.destination);
    master = context.createGain();
    master.gain.value = 0.35;
    master.connect(limiter);
    return context;
  }

  /** A reusable 2 s loop of white noise, for the ambience beds. */
  function noiseBuffer() {
    const ctx = ensure();
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      // A touch of pink: each sample leans on the last, so the bed is soft.
      last = last * 0.94 + (Math.random() * 2 - 1) * 0.06;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  function buildAmbience() {
    const ctx = ensure();
    if (ctx === null) return null;
    const buffer = noiseBuffer();
    function bed(filterType, frequency) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      source.start();
      return gain;
    }
    return {
      wind: bed('lowpass', 380),
      rain: bed('bandpass', 1400),
      fire: bed('lowpass', 900),
    };
  }

  function tone(frequency, duration, type, volume, slideTo, pan) {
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
    if (pan !== undefined && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      panner.connect(master);
    } else {
      gain.connect(master);
    }
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
  }

  function noise(duration, volume, cutoff, pan) {
    const ctx = ensure();
    if (ctx === null || muted) return;
    if (ctx.state === 'suspended') ctx.resume();
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = vary();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    source.connect(filter);
    filter.connect(gain);
    if (pan !== undefined && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      panner.connect(master);
    } else {
      gain.connect(master);
    }
    source.start();
  }

  function ramp(gainNode, value) {
    if (gainNode === null) return;
    const ctx = context;
    if (ctx === null) return;
    gainNode.gain.linearRampToValueAtTime(value, ctx.currentTime + 0.25);
  }

  return {
    /** The chop of an axe, the crack of stone, the rustle of a picked berry. */
    chop() { noise(0.09, 0.5, 900); tone(180 * vary(), 0.08, 'triangle', 0.25, 90); },
    pickup() { tone(660, 0.09, 'sine', 0.3, 990); },
    craft() { tone(392, 0.12, 'triangle', 0.3); tone(587, 0.16, 'triangle', 0.25); },
    eat() { tone(520, 0.07, 'sine', 0.3, 700); tone(780, 0.09, 'sine', 0.22, 900); },
    hurt() { noise(0.18, 0.6, 400); tone(110 * vary(), 0.2, 'sawtooth', 0.3, 55); },
    wolfDown() { tone(220 * vary(), 0.25, 'sawtooth', 0.25, 70); noise(0.2, 0.3, 500); },
    /** A lone howl: a slow fall with a trembling tail, panned by where the wolf is. */
    howl(pan) {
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
      if (pan !== undefined && ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, pan));
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }
      oscillator.start();
      wobble.start();
      oscillator.stop(ctx.currentTime + 1.35);
      wobble.stop(ctx.currentTime + 1.35);
    },
    dawn() { tone(523, 0.18, 'sine', 0.22); setTimeout(() => tone(784, 0.3, 'sine', 0.2), 160); },
    deny() { tone(160, 0.12, 'square', 0.15, 120); },
    /** Nightfall: a low atmospheric swell, like the dark settling in. */
    night() {
      tone(110, 1.4, 'sine', 0.2, 55);
      tone(165, 1.4, 'sine', 0.1, 82);
      noise(1.2, 0.08, 300);
    },
    /** Refuelling a fire: a warm filtered whoosh and a crackle. */
    refuel() {
      noise(0.5, 0.35, 1400);
      tone(220, 0.3, 'triangle', 0.15, 440);
      setTimeout(() => noise(0.12, 0.25, 2400), 120);
    },
    /** Game over: a somber descending chord. */
    gameOver() {
      tone(392, 0.5, 'triangle', 0.22, 370);
      setTimeout(() => tone(311, 0.55, 'triangle', 0.22, 294), 220);
      setTimeout(() => tone(262, 0.9, 'triangle', 0.2, 196), 460);
    },
    /** A wolf telegraphing its lunge: a short snarl, panned by direction. */
    snarl(pan) {
      noise(0.28, 0.4, 700, pan);
      tone(95 * vary(), 0.28, 'sawtooth', 0.22, 60, pan);
    },
    /** An axe or a wolf hitting a wooden wall: a dull thud. */
    thud() {
      tone(72, 0.14, 'sine', 0.4, 42);
      noise(0.08, 0.3, 220);
    },
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    /**
     * Continuous ambience, called once per frame: rain volume follows the
     * rain, night wind rises after dark, and campfire crackle follows the
     * distance to the nearest lit fire. The beds are built once; only
     * their gains move, so nothing leaks.
     */
    updateAmbient(state, screen, elapsed) {
      const ctx = ensure();
      if (ctx === null) return;
      if (ctx.state === 'suspended') ctx.resume();
      if (ambience === null) ambience = buildAmbience();
      if (ambience === null) return;
      if (muted) {
        ramp(ambience.wind, 0);
        ramp(ambience.rain, 0);
        ramp(ambience.fire, 0);
        return;
      }
      const quiet = screen === 'title' || screen === 'over' ? 0.4 : 1;
      const windTarget = (state.isNight ? 0.09 : 0.035) * quiet;
      const rainTarget = state.rain * 0.14 * quiet;
      let fireTarget = 0;
      let nearest = null;
      let nearestDist = 420;
      for (const building of state.buildings) {
        if (building.kind !== 'fire' || building.fuel <= 0) continue;
        const d = Math.hypot(building.x - state.player.x, building.y - state.player.y);
        if (d < nearestDist) { nearestDist = d; nearest = building; }
      }
      if (nearest !== null) {
        fireTarget = 0.13 * (1 - nearestDist / 420) * (0.5 + 0.5 * (nearest.fuel / 100)) * quiet;
        // Crackle: occasional short bursts while the fire is close.
        if (Math.random() < elapsed * 7 * (1 - nearestDist / 420)) noise(0.04, 0.16, 2600);
      }
      ramp(ambience.wind, windTarget);
      ramp(ambience.rain, rainTarget);
      ramp(ambience.fire, fireTarget);
    },
  };
}
