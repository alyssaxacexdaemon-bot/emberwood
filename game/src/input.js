// Keyboard and pointer input. Held keys steer the keeper; one-shot presses
// (swing, gather, build, eat, cook, start, pause) are queued as bit flags
// and taken once by the loop, so a press between two frames is never lost
// and never counted twice. Presses stay live for INPUT_BUFFER_MS, so a key
// hit just before an animation cooldown ends still triggers cleanly. The
// mouse position is kept in screen pixels; the loop turns it into a world
// aim with the camera.
import { INPUT_BUFFER_MS } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SWING = 4;
export const ACTION_GATHER = 8;
export const ACTION_FIRE = 16;
export const ACTION_WALL = 32;
export const ACTION_EAT_BERRY = 64;
export const ACTION_EAT_MEAT = 128;
export const ACTION_MUTE = 256;
export const ACTION_COOK = 512;
export const ACTION_SPEAR = 1024;
export const ACTION_TORCH = 2048;
export const ACTION_TRAP = 4096;
export const ACTION_REPAIR = 8192;
export const ACTION_TITLE = 16384;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(target) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  // One-shot presses with the time they landed, so stale ones expire.
  const buffered = [];
  const mouse = { x: 0, y: 0, inside: false };

  function queue(bit) {
    buffered.push({ bit, at: performance.now() });
  }

  function press(code) {
    if (UP.has(code)) up = true;
    else if (DOWN.has(code)) down = true;
    else if (LEFT.has(code)) left = true;
    else if (RIGHT.has(code)) right = true;
    else if (CONFIRM.has(code)) { queue(ACTION_CONFIRM); queue(ACTION_SWING); }
    else if (PAUSE.has(code)) queue(ACTION_PAUSE);
    else if (code === 'KeyE') queue(ACTION_GATHER);
    else if (code === 'Digit1') queue(ACTION_FIRE);
    else if (code === 'Digit2') queue(ACTION_WALL);
    else if (code === 'Digit3') queue(ACTION_EAT_BERRY);
    else if (code === 'Digit4') queue(ACTION_EAT_MEAT);
    else if (code === 'KeyM') queue(ACTION_MUTE);
    else if (code === 'KeyC') queue(ACTION_COOK);
    else if (code === 'Digit5') queue(ACTION_SPEAR);
    else if (code === 'Digit6') queue(ACTION_TORCH);
    else if (code === 'Digit7') queue(ACTION_TRAP);
    else if (code === 'KeyR') queue(ACTION_REPAIR);
    else if (code === 'KeyT') queue(ACTION_TITLE);
    else return false;
    return true;
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (press(event.code)) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    up = false;
    down = false;
    left = false;
    right = false;
  });
  target.addEventListener('pointermove', (event) => {
    const rect = target.getBoundingClientRect();
    mouse.x = event.clientX - rect.left;
    mouse.y = event.clientY - rect.top;
    mouse.inside = true;
  });
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    mouse.x = event.clientX - rect.left;
    mouse.y = event.clientY - rect.top;
    mouse.inside = true;
    queue(ACTION_CONFIRM);
    queue(ACTION_SWING);
  });

  return {
    /** Movement as x and y in -1..1, normalised so diagonals are not faster. */
    move() {
      const x = (right ? 1 : 0) - (left ? 1 : 0);
      const y = (down ? 1 : 0) - (up ? 1 : 0);
      if (x === 0 && y === 0) return { x: 0, y: 0 };
      const length = Math.hypot(x, y);
      return { x: x / length, y: y / length };
    },
    /** The mouse position in screen pixels, and whether it has ever moved. */
    aim() {
      return mouse;
    },
    /**
     * The one-shot presses since the last call, as ACTION_* flags. A press
     * older than INPUT_BUFFER_MS has expired and is dropped, so a stale
     * press never fires long after the player hit the key.
     */
    takeActions() {
      const now = performance.now();
      let taken = 0;
      while (buffered.length > 0) {
        const entry = buffered.shift();
        if (now - entry.at <= INPUT_BUFFER_MS) taken |= entry.bit;
      }
      return taken;
    },
  };
}
