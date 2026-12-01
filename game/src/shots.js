// The screenshot scenes behind ?shot=start|play|night|end. Each one builds
// its state through the world's own staging calls — a lit campfire, walls,
// an inventory, wolves closing in — then lets the real rules settle for a
// few frames, so the frame is what the game really looks like and the same
// seed always gives the same frame. The end scene is different: it plays a
// real night forward with a keeper who stands still, until the game is over.
import { STEP } from './config.js';
import { EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY } from './render.js';

const SETTLE_STEPS = 45;
const END_LIMIT_SECONDS = 600;
const IDLE = { mx: 0, my: 0, aim: null, actions: 0 };

function settle(world, steps) {
  for (let index = 0; index < steps; index += 1) world.step(STEP, IDLE, true);
}

/**
 * Set `world` to the named scene (start, play, night or end; any other name
 * is start) and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'play') {
    world.setTime(1, 66);
    world.setPlayer(1150, 900, 82, 61);
    world.setWeapon('spear');
    world.setTorch(60);
    world.setInventory(9, 5, 2, 2, 1);
    world.addFire(1080, 960, 65);
    world.addWall(1200, 830);
    world.addTrap(1130, 1010);
    world.addWolf(1500, 780, 'hunt');
    world.addWolf(820, 1100, 'circle');
    settle(world, SETTLE_STEPS);
    world.addFloat(1130, 980, '+1 wood', '#d8a24a');
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'night') {
    // The night shot: a roaring campfire, walls and a trap, an Alpha wolf
    // and two more at the edge of the light, fireflies, floating feedback.
    world.setTime(2, 96);
    world.updateScore();
    world.setPlayer(1200, 800, 64, 38);
    world.setTorch(50);
    world.setInventory(4, 2, 1, 3, 1);
    world.addFire(1260, 860, 95);
    world.addWall(1150, 740);
    world.addWall(1330, 720);
    world.addTrap(1210, 950);
    world.addWolf(1000, 650, 'circle');
    world.addWolf(1450, 620, 'circle');
    world.addWolf(1380, 1020, 'hunt');
    world.addWolf(1180, 580, 'telegraph', true);
    settle(world, SETTLE_STEPS);
    world.addFloat(1000, 620, '+10 wolf', '#ffd23c');
    world.addFloat(1450, 590, '+2 meat', '#ff9a3c');
    return { screen: SCREEN_PLAY, best: 140 };
  }
  if (name === 'end') {
    world.setTime(2, 92);
    world.setPlayer(1200, 800, 18, 0);
    world.setInventory(2, 1, 0, 1);
    world.addFire(1260, 860, 20);
    world.addWolf(1050, 700, 'hunt');
    world.addWolf(1350, 900, 'hunt');
    for (let index = 0; index < END_LIMIT_SECONDS / STEP; index += 1) {
      if (world.step(STEP, IDLE, false) & EVENT_OVER) break;
    }
    if (!world.state.over) world.forceOver('the wolves took the keeper');
    return { screen: SCREEN_OVER, best: 140 };
  }
  // The cover: a bright morning, everything the game is in one frame.
  world.setTime(1, 16);
  world.setPlayer(1200, 800, 96, 84);
  world.setWeapon('spear');
  world.setTorch(80);
  world.setInventory(6, 4, 3, 1, 1);
  world.addFire(1290, 845, 80);
  world.addWall(1120, 720);
  world.addWall(1370, 745);
  world.addTrap(1240, 920);
  world.addWolf(1620, 640, 'circle');
  settle(world, SETTLE_STEPS);
  return { screen: SCREEN_PLAY, best: 0 };
}
