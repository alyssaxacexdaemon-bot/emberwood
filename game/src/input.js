// Keyboard and pointer input. Held keys steer the keeper; one-shot presses
// (swing, gather, build, eat, start, pause) are queued as bit flags and taken
// once by the loop, so a press between two frames is never lost and never
// counted twice. The mouse position is kept in screen pixels; the loop turns
// it into a world aim with the camera.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SWING = 4;
export const ACTION_GATHER = 8;
export const ACTION_FIRE = 16;
export const ACTION_WALL = 32;
export const ACTION_EAT_BERRY = 64;
export const ACTION_EAT_MEAT = 128;
export const ACTION_MUTE = 256;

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
  let actions = 0;
  const mouse = { x: 0, y: 0, inside: false };

  function press(code) {
    if (UP.has(code)) up = true;
    else if (DOWN.has(code)) down = true;
    else if (LEFT.has(code)) left = true;
    else if (RIGHT.has(code)) right = true;
    else if (CONFIRM.has(code)) actions |= ACTION_CONFIRM | ACTION_SWING;
    else if (PAUSE.has(code)) actions |= ACTION_PAUSE;
    else if (code === 'KeyE') actions |= ACTION_GATHER;
    else if (code === 'Digit1') actions |= ACTION_FIRE;
    else if (code === 'Digit2') actions |= ACTION_WALL;
    else if (code === 'Digit3') actions |= ACTION_EAT_BERRY;
    else if (code === 'Digit4') actions |= ACTION_EAT_MEAT;
    else if (code === 'KeyM') actions |= ACTION_MUTE;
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
    actions |= ACTION_CONFIRM | ACTION_SWING;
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
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
