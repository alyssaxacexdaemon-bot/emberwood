// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens:
// title, play, paused and game over.
//
// ?seed=N fixes the forest. ?shot=start|play|night|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_CRAFT, EVENT_DAY, EVENT_DENY, EVENT_EAT, EVENT_GATHER, EVENT_HOWL, EVENT_HURT, EVENT_NIGHT, EVENT_OVER, EVENT_REFUEL, EVENT_WOLF_DOWN } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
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

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let statusTimer = 0;

  function describe() {
    const state = world.state;
    status.textContent = `Emberwood, day ${state.day}. Health ${Math.ceil(state.player.hp)}, hunger ${Math.ceil(state.player.hunger)}. ` +
      `Wood ${state.inv.wood}, stone ${state.inv.stone}, berries ${state.inv.berry}, meat ${state.inv.meat}. Score ${state.score}.`;
  }

  function playEvents(events) {
    if (events & EVENT_GATHER) audio.chop();
    if (events & EVENT_CRAFT) audio.craft();
    if (events & EVENT_EAT) audio.eat();
    if (events & EVENT_REFUEL) audio.craft();
    if (events & EVENT_HURT) audio.hurt();
    if (events & EVENT_WOLF_DOWN) audio.wolfDown();
    if (events & EVENT_HOWL) audio.howl();
    if (events & EVENT_DAY) audio.dawn();
    if (events & EVENT_DENY) audio.deny();
    if (events & EVENT_OVER) {
      if (world.state.score > best) {
        best = world.state.score;
        saveBest(best);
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

  function frame(now) {
    const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    // One-shot presses are taken once per frame and spent on the first step
    // of the frame, so a press is never lost and never counted twice.
    let actions = input.takeActions();
    if (actions & ACTION_MUTE) audio.toggleMute();
    if (screen === SCREEN_TITLE) {
      world.step(elapsed, { mx: 0, my: 0, aim: null, actions: 0 }, true);
      if (actions & ACTION_CONFIRM) {
        world.reset();
        screen = SCREEN_PLAY;
        describe();
      }
    } else if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
      } else {
        accumulator += elapsed;
        const move = input.move();
        while (accumulator >= STEP) {
          const stepActions = actions;
          actions = 0;
          const events = world.step(STEP, { mx: move.x, my: move.y, aim: aimAngle(), actions: stepActions }, false);
          playEvents(events);
          accumulator -= STEP;
          if (world.state.over) {
            screen = SCREEN_OVER;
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
      if (actions & ACTION_PAUSE) screen = SCREEN_PLAY;
    } else if (screen === SCREEN_OVER) {
      if (actions & ACTION_CONFIRM) {
        world.reset();
        screen = SCREEN_PLAY;
        describe();
      }
    }
    renderer.draw(world.state, screen, best);
    requestAnimationFrame(frame);
  }

  describe();
  requestAnimationFrame(frame);
}

if (shot !== null) runShot(shot);
else runGame();
