// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens:
// title, play, paused and game over.
//
// ?seed=N fixes the forest. ?shot=start|play|night|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
//
// v3: presses are held in a pending set until a step actually runs, so
// nothing is lost on 120/144 Hz screens; the game-over screen cannot be
// skipped by mashing Space; the game auto-pauses when the tab loses focus;
// every sound has a visual partner; and the renderer blends between steps.
import { BEST_DAYS_KEY, BEST_KEY, BEST_WOLVES_KEY, OVER_LOCKOUT_MS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_COOK, EVENT_CRAFT, EVENT_DAY, EVENT_DENY, EVENT_EAT, EVENT_GATHER, EVENT_HOWL, EVENT_HURT, EVENT_NIGHT, EVENT_OVER, EVENT_REFUEL, EVENT_SNARL, EVENT_WALL_HIT, EVENT_WOLF_DOWN } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_REPAIR, ACTION_TITLE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();
// A small handle for automated play-testing (read-only state, no cheats in
// the game itself): a test driver can read the world and stage scenarios.
window.__emberwood = { world };

function readStored(key) {
  try {
    return Number.parseInt(window.localStorage.getItem(key) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveStored(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    // Paint enough frames for the panel fade-in to finish before the shot
    // is taken; two frames would leave the panel nearly invisible.
    renderer.draw(world.state, scene.screen, scene.best, 1, { seed, bestDays: 0, bestWolves: 0 });
    painted += 1;
    if (painted < 20) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readStored(BEST_KEY);
  let bestDays = readStored(BEST_DAYS_KEY);
  let bestWolves = readStored(BEST_WOLVES_KEY);
  let newBest = false;
  let accumulator = 0;
  let last = performance.now();
  let statusTimer = 0;
  let overSince = 0;
  let interacted = false;
  // Presses wait here until a fixed step actually runs: on a 120/144 Hz
  // screen some frames run zero steps, and a press taken every frame would
  // be thrown away on those frames.
  let pendingActions = 0;

  // Alt-tabbing away pauses the game, so the keeper never dies while the
  // player is looking at another window.
  const autoPause = () => { if (screen === SCREEN_PLAY) screen = SCREEN_PAUSED; };
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

  function describe() {
    const state = world.state;
    status.textContent = `Emberwood, day ${state.day}. Health ${Math.ceil(state.player.hp)}, hunger ${Math.ceil(state.player.hunger)}. ` +
      `Wood ${state.inv.wood}, stone ${state.inv.stone}, berries ${state.inv.berry}, meat ${state.inv.meat}, roast ${state.inv.roast}. Score ${state.score}.`;
  }

  function wolfPan() {
    const state = world.state;
    let nearest = null;
    let nearestDist = Infinity;
    for (const wolf of state.wolves) {
      const d = Math.abs(wolf.x - state.player.x);
      if (d < nearestDist) { nearestDist = d; nearest = wolf; }
    }
    if (nearest === null) return 0;
    return Math.max(-1, Math.min(1, (nearest.x - state.player.x) / 600));
  }

  function telegraphPan() {
    const state = world.state;
    for (const wolf of state.wolves) {
      if (wolf.mode === 'telegraph') {
        return Math.max(-1, Math.min(1, (wolf.x - state.player.x) / 600));
      }
    }
    return wolfPan();
  }

  function playEvents(events) {
    if (events & EVENT_GATHER) { audio.chop(); renderer.pop?.(); }
    if (events & EVENT_CRAFT) audio.craft();
    if (events & EVENT_EAT) audio.eat();
    if (events & EVENT_COOK) audio.eat();
    if (events & EVENT_REFUEL) audio.refuel();
    if (events & EVENT_HURT) { audio.hurt(); renderer.shake?.(0.25); renderer.flash?.('red'); }
    if (events & EVENT_WOLF_DOWN) { audio.wolfDown(); renderer.shake?.(0.15); }
    if (events & EVENT_HOWL) audio.howl(wolfPan());
    if (events & EVENT_SNARL) audio.snarl(telegraphPan());
    if (events & EVENT_WALL_HIT) audio.thud();
    if (events & EVENT_DAY) { audio.dawn(); renderer.dawnWash?.(); }
    if (events & EVENT_NIGHT) audio.night();
    if (events & EVENT_DENY) audio.deny();
    if (events & EVENT_OVER) {
      audio.gameOver();
      if (world.state.score > best) {
        best = world.state.score;
        saveStored(BEST_KEY, best);
        newBest = true;
      }
      const days = world.state.day - 1;
      if (days > bestDays) {
        bestDays = days;
        saveStored(BEST_DAYS_KEY, bestDays);
      }
      if (world.state.stats.wolvesDown > bestWolves) {
        bestWolves = world.state.stats.wolvesDown;
        saveStored(BEST_WOLVES_KEY, bestWolves);
      }
    }
  }

  function aimAngle() {
    const mouse = input.aim();
    if (!mouse.inside) return null;
    const cam = renderer.cameraBox();
    const worldX = (mouse.x - cam.offsetX) / cam.scale + cam.x;
    const worldY = (mouse.y - cam.offsetY) / cam.scale + cam.y;
    return Math.atan2(worldY - world.state.player.y, worldX - world.state.player.x);
  }

  function startPlay() {
    world.reset();
    screen = SCREEN_PLAY;
    accumulator = 0;
    newBest = false;
    pendingActions = 0;
    describe();
  }

  function frame(now) {
    const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    const fresh = input.takeActions();
    if (fresh !== 0) interacted = true;
    pendingActions |= fresh;
    // Mute acts at once, on any screen.
    if (pendingActions & ACTION_MUTE) {
      audio.toggleMute();
      pendingActions &= ~ACTION_MUTE;
    }
    if (screen === SCREEN_TITLE) {
      // The title backdrop steps in fixed 1/60 s chunks, so a frame stall
      // never makes the particles jump.
      accumulator += elapsed;
      let titleSteps = 0;
      while (accumulator >= STEP && titleSteps < 4) {
        world.step(STEP, { mx: 0, my: 0, aim: null, actions: 0 }, true);
        accumulator -= STEP;
        titleSteps += 1;
      }
      if (titleSteps === 4) accumulator = 0;
      if (pendingActions & ACTION_CONFIRM) startPlay();
    } else if (screen === SCREEN_PLAY) {
      if (pendingActions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        pendingActions = 0;
      } else if (world.state.hitstop > 0) {
        // A brief freeze after a kill or a hit: the world holds still.
        world.state.hitstop -= elapsed;
      } else {
        accumulator += elapsed;
        if (accumulator > STEP * 5) accumulator = STEP * 5;
        const move = input.move();
        while (accumulator >= STEP) {
          const stepActions = pendingActions;
          pendingActions = 0;
          const events = world.step(STEP, { mx: move.x, my: move.y, aim: aimAngle(), actions: stepActions }, false);
          playEvents(events);
          accumulator -= STEP;
          if (world.state.over) {
            screen = SCREEN_OVER;
            overSince = now;
            pendingActions = 0;
            describe();
            break;
          }
        }
        statusTimer += elapsed;
        if (statusTimer > 1) {
          statusTimer = 0;
          describe();
        }
      }
    } else if (screen === SCREEN_PAUSED) {
      if (pendingActions & ACTION_PAUSE) {
        screen = SCREEN_PLAY;
        accumulator = 0;
        pendingActions = 0;
      } else if (pendingActions & ACTION_REPAIR) {
        startPlay();
      } else if (pendingActions & ACTION_TITLE) {
        world.reset();
        screen = SCREEN_TITLE;
        accumulator = 0;
        pendingActions = 0;
      }
    } else if (screen === SCREEN_OVER) {
      // The score screen cannot be skipped by mashing Space: restarts are
      // ignored for a moment after the keeper dies, and a press made during
      // that moment does not fire later — only a fresh press restarts.
      if (pendingActions & (ACTION_CONFIRM | ACTION_REPAIR)) {
        if (now - overSince > OVER_LOCKOUT_MS) startPlay();
        else pendingActions &= ~(ACTION_CONFIRM | ACTION_REPAIR);
      }
    }
    if (interacted) audio.updateAmbient(world.state, screen, elapsed);
    renderer.draw(world.state, screen, best, accumulator / STEP, {
      muted: audio.isMuted(), newBest, seed, bestDays, bestWolves,
    });
    requestAnimationFrame(frame);
  }

  describe();
  requestAnimationFrame(frame);
}

if (shot !== null) runShot(shot);
else runGame();
