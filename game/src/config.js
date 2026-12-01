// Emberwood — every tuning number and colour in one place.
// The world is bigger than the screen: a camera follows the keeper, so the
// danger is always just out of view until it arrives. The playfield the
// renderer shows is a fixed 1280x800 logical view, scaled to the window.
// The view matches the 1280x800 screenshots, so no letterbox bars appear.

export const WORLD = { width: 2400, height: 1600 };
export const VIEW = { width: 1280, height: 800 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** One full day: 70 s of daylight, 12 s of dusk, 38 s of night. */
export const DAY_LENGTH = 120;
export const DAYLIGHT_END = 70;
export const NIGHT_START = 82;
export const NIGHT_END = 112;

export const PLAYER = {
  radius: 24,
  speed: 265,
  hp: 100,
  hunger: 100,
  swingCooldown: 0.38,
  swingRange: 66,
  axeDamage: 15,
  invulnerable: 0.8,
  /** Hunger lost per second in daylight; night drains faster. */
  hungerDrain: 100 / 150,
  nightHungerFactor: 1.8,
  /** Health lost per second while starving. */
  starveDamage: 2,
  /** Health regained per second beside a lit campfire. */
  fireHeal: 3,
};

export const WOLF = {
  radius: 15,
  hp: 30,
  huntSpeed: 150,
  lungeSpeed: 215,
  biteDamage: 12,
  biteCooldown: 1.2,
  /** A wolf keeps this far from a lit campfire unless it lunges. */
  fireFear: 230,
  spawnInterval: 9,
  /** Wolves on the field at once: 2 plus one per day survived, capped. */
  baseCap: 2,
  maxCap: 7,
};

export const RESOURCE = {
  tree: { hp: 3, count: 80, radius: 22 },
  rock: { hp: 3, count: 30, radius: 20 },
  bush: { hp: 2, count: 26, radius: 18 },
  /** New growth each dawn, while the field is below its counts. */
  dawnGrowth: { tree: 6, rock: 3, bush: 3 },
};

export const BUILD = {
  fire: { wood: 3, stone: 2, fuel: 100, fuelDrainNight: 1.2, fuelDrainDay: 0.3, refuelWood: 1, refuelFuel: 40, warmth: 210, light: 260 },
  wall: { wood: 4, hp: 60, radius: 24 },
};

export const FOOD = {
  berry: { hunger: 25, health: 0 },
  meat: { hunger: 45, health: 5 },
};

export const SCORE = { day: 100, wolf: 10, craft: 5, gather: 1 };

export const PALETTE = {
  backdrop: '#0d0f14',
  ground: '#33502c',
  groundDark: '#2a4525',
  groundLight: '#3a5a30',
  dirt: '#5a4632',
  trunk: '#6b4a2f',
  trunkDark: '#54371f',
  canopy: '#1f5c2e',
  canopyLight: '#2a7038',
  ember: '#ff9a3c',
  emberHot: '#ffb347',
  rock: '#8a8f98',
  rockDark: '#6e737c',
  bush: '#2f7a3a',
  berry: '#e5484d',
  player: '#d8a24a',
  playerDark: '#8a5a2e',
  playerCloth: '#c98f3a',
  axe: '#c8ccd4',
  wolf: '#7a7f8a',
  wolfDark: '#565b66',
  wolfEye: '#ffd23c',
  fire: '#ff6a1a',
  fireCore: '#ffd23c',
  panel: 'rgba(24, 18, 12, 0.78)',
  panelBorder: '#d8a24a',
  text: '#f2e6c8',
  muted: '#b8a888',
  health: '#e5484d',
  healthBack: '#3a1d1d',
  hunger: '#ff9a3c',
  hungerBack: '#3a2a18',
  night: '#0a1226',
  dusk: '#7a3a1e',
  rain: 'rgba(180, 200, 220, 0.35)',
  firefly: '#ffe98a',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'emberwood.best';
