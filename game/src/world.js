// Emberwood's rules and state, with no drawing and no browser in it: the
// keeper, the forest, the wolves, the campfires and walls, the day and night,
// hunger and health, the inventory and crafting. step() advances one fixed
// step and returns what happened as bit flags, so the caller can react —
// play a sound, show a message — without the world knowing about screens or
// sound. Nothing here allocates after createWorld returns, except the small
// particle and floating-text lists, which are capped.
//
// v3: campfire fuel sets the light radius and rain drains it faster; cooking,
// a stone spear and a handheld torch; wall repair and spike traps; wolves run
// a real state machine (prowl, telegraph, lunge, recover) with knockback and
// stun, and an Alpha hunts every third night; hitstop and floating feedback
// live in state so the renderer stays purely visual; every moving body keeps
// its previous position so the renderer can interpolate between steps.
import { BUILD, DAY_LENGTH, DAYLIGHT_END, FOOD, FX, NIGHT_END, NIGHT_START, PLAYER, RESOURCE, SCORE, WOLF, WORLD } from './config.js';

export const EVENT_HURT = 1;
export const EVENT_GATHER = 2;
export const EVENT_CRAFT = 4;
export const EVENT_EAT = 8;
export const EVENT_WOLF_DOWN = 16;
export const EVENT_DAY = 32;
export const EVENT_NIGHT = 64;
export const EVENT_OVER = 128;
export const EVENT_HOWL = 256;
export const EVENT_DENY = 512;
export const EVENT_REFUEL = 1024;
export const EVENT_SNARL = 2048;
export const EVENT_WALL_HIT = 4096;
export const EVENT_COOK = 8192;

const KIND_TREE = 'tree';
const KIND_ROCK = 'rock';
const KIND_BUSH = 'bush';
const GATHER_RANGE = 78;
const SWING_ARC = 1.9;

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Push a circle (x, y, radius) out of a fixed circle (cx, cy, cr). */
function pushOutOfCircle(body, cx, cy, cr) {
  const dx = body.x - cx;
  const dy = body.y - cy;
  const d = Math.hypot(dx, dy);
  const min = cr + body.radius;
  if (d >= min || d === 0) return;
  const push = (min - d) / d;
  body.x += dx * push;
  body.y += dy * push;
}

export function createWorld(random) {
  const player = {
    x: WORLD.width / 2, y: WORLD.height / 2, px: WORLD.width / 2, py: WORLD.height / 2,
    radius: PLAYER.radius,
    hp: PLAYER.hp, hunger: PLAYER.hunger, facing: 0, swing: 0, swingCd: 0,
    invulnerable: 0, moving: false, weapon: 'axe', torch: 0,
  };
  const inv = { wood: 0, stone: 0, berry: 0, meat: 0, roast: 0 };
  const resources = [];
  const wolves = [];
  const buildings = [];
  const particles = [];
  const floats = [];
  const fireflies = [];
  const stats = { gathered: 0, crafted: 0, wolvesDown: 0, eaten: 0 };
  const state = {
    day: 1, clock: 8, player, inv, resources, wolves, buildings,
    particles, floats, fireflies, stats, score: 0, over: false, overReason: '',
    rain: 0, rainTarget: 0, rainTimer: 25, spawnTimer: WOLF.spawnInterval,
    nightAnnounced: false, isNight: false, hitstop: 0, alphaSpawned: false,
    ghostKind: 'wall',
    ghost: { kind: 'wall', x: 0, y: 0, valid: true },
  };

  function randomPoint(margin) {
    return {
      x: margin + random() * (WORLD.width - margin * 2),
      y: margin + random() * (WORLD.height - margin * 2),
    };
  }

  function scatterResources() {
    resources.length = 0;
    const kinds = [[KIND_TREE, RESOURCE.tree], [KIND_ROCK, RESOURCE.rock], [KIND_BUSH, RESOURCE.bush]];
    for (const [kind, spec] of kinds) {
      let placed = 0;
      let tries = 0;
      while (placed < spec.count && tries < spec.count * 12) {
        tries += 1;
        const point = randomPoint(90);
        if (distance(point.x, point.y, WORLD.width / 2, WORLD.height / 2) < 220) continue;
        let crowded = false;
        for (const other of resources) {
          if (distance(point.x, point.y, other.x, other.y) < 64) { crowded = true; break; }
        }
        if (crowded) continue;
        resources.push({ kind, x: point.x, y: point.y, hp: spec.hp, maxHp: spec.hp, radius: spec.radius, seed: random() });
        placed += 1;
      }
    }
  }

  function growAtDawn() {
    const growth = RESOURCE.dawnGrowth;
    for (const [kind, spec, amount] of [[KIND_TREE, RESOURCE.tree, growth.tree], [KIND_ROCK, RESOURCE.rock, growth.rock], [KIND_BUSH, RESOURCE.bush, growth.bush]]) {
      let have = 0;
      for (const resource of resources) if (resource.kind === kind) have += 1;
      for (let i = have; i < Math.min(spec.count, have + amount); i += 1) {
        const point = randomPoint(90);
        resources.push({ kind, x: point.x, y: point.y, hp: spec.hp, maxHp: spec.hp, radius: spec.radius, seed: random() });
      }
    }
  }

  function reset() {
    player.x = WORLD.width / 2;
    player.y = WORLD.height / 2;
    player.px = player.x;
    player.py = player.y;
    player.hp = PLAYER.hp;
    player.hunger = PLAYER.hunger;
    player.facing = -Math.PI / 2;
    player.swing = 0;
    player.swingCd = 0;
    player.invulnerable = 0;
    player.moving = false;
    player.weapon = 'axe';
    player.torch = 0;
    inv.wood = 0;
    inv.stone = 0;
    inv.berry = 0;
    inv.meat = 0;
    inv.roast = 0;
    wolves.length = 0;
    buildings.length = 0;
    particles.length = 0;
    floats.length = 0;
    fireflies.length = 0;
    stats.gathered = 0;
    stats.crafted = 0;
    stats.wolvesDown = 0;
    stats.eaten = 0;
    state.day = 1;
    state.clock = 8;
    state.score = 0;
    state.over = false;
    state.overReason = '';
    state.rain = 0;
    state.rainTarget = 0;
    state.rainTimer = 25;
    state.spawnTimer = WOLF.spawnInterval;
    state.nightAnnounced = false;
    state.isNight = false;
    state.hitstop = 0;
    state.alphaSpawned = false;
    state.ghostKind = 'wall';
    state.ghost = { kind: 'wall', x: 0, y: 0, valid: true };
    scatterResources();
  }

  function addFloat(x, y, text, color) {
    if (floats.length > 24) floats.shift();
    floats.push({ x, y, text, life: 1.1, color });
  }

  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      if (particles.length > 160) return;
      const angle = random() * Math.PI * 2;
      const velocity = speed * (0.4 + random() * 0.6);
      particles.push({
        x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity - 30,
        life: 0.5 + random() * 0.4, maxLife: 0.9, size: 2 + random() * 3, color, gravity: 160,
      });
    }
  }

  function nearestFire(x, y, maxDist) {
    let best = null;
    let bestDist = maxDist;
    for (const building of buildings) {
      if (building.kind !== 'fire' || building.fuel <= 0) continue;
      const d = distance(x, y, building.x, building.y);
      if (d < bestDist) { bestDist = d; best = building; }
    }
    return best;
  }

  function nearestResource(x, y, maxDist) {
    let best = null;
    let bestDist = maxDist;
    for (const resource of resources) {
      const d = distance(x, y, resource.x, resource.y);
      if (d < bestDist) { bestDist = d; best = resource; }
    }
    return best;
  }

  function fireAt(x, y) {
    for (const building of buildings) {
      if (building.kind === 'fire' && distance(x, y, building.x, building.y) < 26) return building;
    }
    return null;
  }

  function updateScore() {
    state.score = (state.day - 1) * SCORE.day + stats.wolvesDown * SCORE.wolf + stats.crafted * SCORE.craft + stats.gathered * SCORE.gather;
  }

  function solidAt(x, y, radius) {
    for (const resource of resources) {
      if (resource.kind === KIND_BUSH) continue;
      if (distance(x, y, resource.x, resource.y) < radius + resource.radius) return resource;
    }
    for (const building of buildings) {
      if (building.kind === 'trap') continue;
      const r = building.kind === 'fire' ? 14 : BUILD.wall.radius;
      if (distance(x, y, building.x, building.y) < radius + r) return building;
    }
    return null;
  }

  function placementPoint() {
    return {
      x: player.x + Math.cos(player.facing) * 52,
      y: player.y + Math.sin(player.facing) * 52,
    };
  }

  function placementValid(kind) {
    const point = placementPoint();
    if (point.x < 40 || point.x > WORLD.width - 40 || point.y < 40 || point.y > WORLD.height - 40) return false;
    if (solidAt(point.x, point.y, 20) !== null) return false;
    return true;
  }

  function swingAxe(events) {
    const spear = player.weapon === 'spear';
    const range = (spear ? PLAYER.spearRange : PLAYER.swingRange) + 14;
    const knockback = spear ? PLAYER.spearKnockback : 26;
    player.swing = 0.28;
    player.swingCd = spear ? PLAYER.spearCooldown : PLAYER.swingCooldown;
    let hitWolf = null;
    let hitWolfDist = range;
    for (const wolf of wolves) {
      const d = distance(player.x, player.y, wolf.x, wolf.y);
      if (d > range + wolf.radius) continue;
      const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x);
      let diff = Math.abs(angle - player.facing);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < SWING_ARC && d < hitWolfDist) { hitWolf = wolf; hitWolfDist = d; }
    }
    if (hitWolf !== null) {
      hitWolf.hp -= PLAYER.axeDamage;
      hitWolf.flash = 0.18;
      hitWolf.stun = WOLF.stunTime;
      const angle = Math.atan2(hitWolf.y - player.y, hitWolf.x - player.x);
      hitWolf.x += Math.cos(angle) * knockback;
      hitWolf.y += Math.sin(angle) * knockback;
      burst(hitWolf.x, hitWolf.y, '#c0392b', 8, 120);
      if (hitWolf.hp <= 0) {
        const alpha = hitWolf.alpha === true;
        wolves.splice(wolves.indexOf(hitWolf), 1);
        stats.wolvesDown += alpha ? 2 : 1;
        inv.meat += alpha ? WOLF.alphaMeat : 2;
        addFloat(hitWolf.x, hitWolf.y - 20, alpha ? '+20 alpha!' : '+10 wolf', '#ffd23c');
        addFloat(hitWolf.x, hitWolf.y - 40, alpha ? `+${WOLF.alphaMeat} meat` : '+2 meat', '#ff9a3c');
        burst(hitWolf.x, hitWolf.y, '#7a7f8a', 14, 140);
        state.hitstop = Math.max(state.hitstop, FX.hitstopKill);
        updateScore();
        return events | EVENT_WOLF_DOWN;
      }
      return events | EVENT_GATHER;
    }
    const resource = nearestResource(player.x + Math.cos(player.facing) * 30, player.y + Math.sin(player.facing) * 30, GATHER_RANGE);
    if (resource !== null) {
      resource.hp -= 1;
      const color = resource.kind === KIND_TREE ? '#8a6a3a' : resource.kind === KIND_ROCK ? '#9aa0aa' : '#e5484d';
      burst(resource.x, resource.y, color, 7, 110);
      if (resource.hp <= 0) {
        resources.splice(resources.indexOf(resource), 1);
        if (resource.kind === KIND_TREE) { inv.wood += 1; addFloat(resource.x, resource.y - 24, '+1 wood', '#d8a24a'); }
        else if (resource.kind === KIND_ROCK) { inv.stone += 1; addFloat(resource.x, resource.y - 24, '+1 stone', '#c8ccd4'); }
        else { inv.berry += 2; addFloat(resource.x, resource.y - 24, '+2 berries', '#e5484d'); }
        stats.gathered += 1;
        updateScore();
      }
      return events | EVENT_GATHER;
    }
    return events;
  }

  function gatherByHand(events) {
    const resource = nearestResource(player.x, player.y, GATHER_RANGE);
    if (resource !== null) return swingAxe(events);
    const fire = fireAt(player.x, player.y);
    if (fire !== null && fire.fuel < BUILD.fire.fuel && inv.wood > 0) {
      inv.wood -= 1;
      fire.fuel = Math.min(BUILD.fire.fuel, fire.fuel + BUILD.fire.refuelFuel);
      addFloat(fire.x, fire.y - 30, 'fire fed', '#ffb347');
      return events | EVENT_REFUEL;
    }
    return events;
  }

  function tryBuild(kind, events) {
    state.ghostKind = kind;
    const cost = kind === 'fire' ? BUILD.fire : BUILD.wall;
    if (kind === 'fire' && (inv.wood < cost.wood || inv.stone < cost.stone)) return events | EVENT_DENY;
    if (kind === 'wall' && inv.wood < cost.wood) return events | EVENT_DENY;
    if (!placementValid(kind)) return events | EVENT_DENY;
    const point = placementPoint();
    if (kind === 'fire') {
      inv.wood -= cost.wood;
      inv.stone -= cost.stone;
      buildings.push({ kind: 'fire', x: point.x, y: point.y, hp: 0, fuel: BUILD.fire.fuel });
      addFloat(point.x, point.y - 28, 'campfire built', '#ffb347');
      burst(point.x, point.y, '#ff9a3c', 12, 90);
    } else {
      inv.wood -= cost.wood;
      buildings.push({ kind: 'wall', x: point.x, y: point.y, hp: BUILD.wall.hp, fuel: 0 });
      addFloat(point.x, point.y - 28, 'palisade built', '#d8a24a');
      burst(point.x, point.y, '#8a6a3a', 10, 80);
    }
    stats.crafted += 1;
    updateScore();
    return events | EVENT_CRAFT;
  }

  function tryCook(events) {
    const fire = nearestFire(player.x, player.y, BUILD.fire.warmth);
    if (fire === null) return events | EVENT_DENY;
    if (inv.meat <= 0) return events | EVENT_DENY;
    inv.meat -= 1;
    inv.roast += 1;
    addFloat(player.x, player.y - 28, '+roasted meat', '#ffb347');
    burst(fire.x, fire.y, '#ff9a3c', 8, 70);
    return events | EVENT_COOK;
  }

  function trySpear(events) {
    if (player.weapon === 'spear') return events | EVENT_DENY;
    if (inv.wood < BUILD.spear.wood || inv.stone < BUILD.spear.stone) return events | EVENT_DENY;
    inv.wood -= BUILD.spear.wood;
    inv.stone -= BUILD.spear.stone;
    player.weapon = 'spear';
    addFloat(player.x, player.y - 28, 'stone spear crafted', '#c8ccd4');
    stats.crafted += 1;
    updateScore();
    return events | EVENT_CRAFT;
  }

  function tryTorch(events) {
    if (player.torch > 0) return events | EVENT_DENY;
    if (inv.wood < BUILD.torch.wood || inv.berry < BUILD.torch.berry) return events | EVENT_DENY;
    inv.wood -= BUILD.torch.wood;
    inv.berry -= BUILD.torch.berry;
    player.torch = BUILD.torch.fuel;
    addFloat(player.x, player.y - 28, 'torch lit', '#ffd23c');
    stats.crafted += 1;
    updateScore();
    return events | EVENT_CRAFT;
  }

  function tryTrap(events) {
    if (inv.wood < BUILD.trap.wood) return events | EVENT_DENY;
    if (!placementValid('trap')) return events | EVENT_DENY;
    const point = placementPoint();
    inv.wood -= BUILD.trap.wood;
    buildings.push({ kind: 'trap', x: point.x, y: point.y, hp: BUILD.trap.hp, fuel: 0 });
    addFloat(point.x, point.y - 28, 'spike trap set', '#d8a24a');
    stats.crafted += 1;
    updateScore();
    return events | EVENT_CRAFT;
  }

  function tryRepair(events) {
    let best = null;
    let bestDist = 130;
    for (const building of buildings) {
      if (building.kind !== 'wall' || building.hp >= BUILD.wall.hp) continue;
      const d = distance(player.x, player.y, building.x, building.y);
      if (d < bestDist) { bestDist = d; best = building; }
    }
    if (best === null) return events | EVENT_DENY;
    if (inv.wood < BUILD.repair.wood) return events | EVENT_DENY;
    inv.wood -= BUILD.repair.wood;
    best.hp = BUILD.wall.hp;
    addFloat(best.x, best.y - 28, 'wall repaired', '#d8a24a');
    burst(best.x, best.y, '#8a6a3a', 6, 70);
    return events | EVENT_CRAFT;
  }

  function tryEat(kind, events) {
    if (kind === 'berry' && inv.berry > 0) {
      inv.berry -= 1;
      player.hunger = Math.min(PLAYER.hunger, player.hunger + FOOD.berry.hunger);
      stats.eaten += 1;
      addFloat(player.x, player.y - 28, '+berry', '#e5484d');
      return events | EVENT_EAT;
    }
    if (kind === 'meat') {
      // Roasted meat first: it is the better meal.
      if (inv.roast > 0) {
        inv.roast -= 1;
        player.hunger = Math.min(PLAYER.hunger, player.hunger + FOOD.roast.hunger);
        player.hp = Math.min(PLAYER.hp, player.hp + FOOD.roast.health);
        stats.eaten += 1;
        addFloat(player.x, player.y - 28, '+roasted meat', '#ffb347');
        return events | EVENT_EAT;
      }
      if (inv.meat > 0) {
        inv.meat -= 1;
        player.hunger = Math.min(PLAYER.hunger, player.hunger + FOOD.meat.hunger);
        player.hp = Math.min(PLAYER.hp, player.hp + FOOD.meat.health);
        stats.eaten += 1;
        addFloat(player.x, player.y - 28, '+meat', '#ff9a3c');
        return events | EVENT_EAT;
      }
    }
    return events | EVENT_DENY;
  }

  function spawnWolf() {
    const cap = Math.min(WOLF.maxCap, WOLF.baseCap + state.day);
    if (wolves.length >= cap) return;
    const edge = Math.floor(random() * 4);
    let x;
    let y;
    if (edge === 0) { x = random() * WORLD.width; y = 60; }
    else if (edge === 1) { x = random() * WORLD.width; y = WORLD.height - 60; }
    else if (edge === 2) { x = 60; y = random() * WORLD.height; }
    else { x = WORLD.width - 60; y = random() * WORLD.height; }
    // Every third night, the first wolf of the night is an Alpha.
    const alpha = state.day % 3 === 0 && !state.alphaSpawned;
    if (alpha) state.alphaSpawned = true;
    wolves.push(makeWolf(x, y, alpha));
  }

  function makeWolf(x, y, alpha) {
    return {
      x, y, px: x, py: y,
      hp: alpha ? WOLF.alphaHp : WOLF.hp,
      maxHp: alpha ? WOLF.alphaHp : WOLF.hp,
      radius: alpha ? WOLF.alphaRadius : WOLF.radius,
      alpha: alpha === true,
      mode: 'hunt', biteCd: 0, lungeCd: 3 + random() * 3, lunge: 0,
      telegraph: 0, recover: 0, stun: 0, slow: 0, trapCd: 0, feints: 0,
      lungeX: x, lungeY: y, feint: false,
      seed: random(), circleDir: random() < 0.5 ? 1 : -1, flash: 0,
    };
  }

  function updateWolves(dt, harmless) {
    let events = 0;
    for (let i = wolves.length - 1; i >= 0; i -= 1) {
      const wolf = wolves[i];
      if (wolf.biteCd > 0) wolf.biteCd -= dt;
      if (wolf.lungeCd > 0) wolf.lungeCd -= dt;
      if (wolf.trapCd > 0) wolf.trapCd -= dt;
      if (wolf.slow > 0) wolf.slow -= dt;
      if (wolf.flash > 0) wolf.flash -= dt;
      const dPlayer = distance(wolf.x, wolf.y, player.x, player.y);
      const fire = nearestFire(wolf.x, wolf.y, WOLF.fireFear + 40);
      if (wolf.mode === 'flee') {
        const angle = Math.atan2(wolf.y - WORLD.height / 2, wolf.x - WORLD.width / 2);
        wolf.x += Math.cos(angle) * WOLF.huntSpeed * 1.4 * dt;
        wolf.y += Math.sin(angle) * WOLF.huntSpeed * 1.4 * dt;
        if (wolf.x < 20 || wolf.x > WORLD.width - 20 || wolf.y < 20 || wolf.y > WORLD.height - 20) wolves.splice(i, 1);
        continue;
      }
      if (harmless) continue;
      // A stunned wolf stands still and takes the hit.
      if (wolf.stun > 0) {
        wolf.stun -= dt;
        continue;
      }
      let speed = 0;
      let targetX = player.x;
      let targetY = player.y;
      if (wolf.mode === 'telegraph') {
        // Crouch, glint, snarl — then commit.
        wolf.telegraph -= dt;
        if (wolf.telegraph <= 0) {
          wolf.lungeX = player.x;
          wolf.lungeY = player.y;
          wolf.mode = 'lunge';
          wolf.feint = wolf.alpha && wolf.feints > 0;
          wolf.lunge = wolf.feint ? 0.3 : 1.1;
          if (wolf.feint) wolf.feints -= 1;
        }
      } else if (wolf.mode === 'lunge') {
        wolf.lunge -= dt;
        const lungeSpeed = (wolf.alpha ? WOLF.alphaLungeSpeed : WOLF.lungeSpeed) * (wolf.feint ? 0.7 : 1);
        speed = lungeSpeed;
        targetX = wolf.lungeX;
        targetY = wolf.lungeY;
        if (wolf.lunge <= 0) {
          if (wolf.feint) {
            // The Alpha's double-feint: fake once, then telegraph for real.
            wolf.mode = 'telegraph';
            wolf.telegraph = WOLF.telegraphTime * 0.85;
            events |= EVENT_SNARL;
          } else {
            wolf.mode = 'recover';
            wolf.recover = WOLF.recoverTime;
          }
        }
      } else if (wolf.mode === 'recover') {
        wolf.recover -= dt;
        if (wolf.recover <= 0) wolf.mode = 'hunt';
      } else {
        // Prowl and hunt: circle the firelight, or close in.
        if (fire !== null && dPlayer > 120) {
          wolf.mode = 'circle';
        } else if (fire === null || dPlayer < 120) {
          wolf.mode = 'hunt';
        }
        speed = WOLF.huntSpeed;
        if (wolf.mode === 'circle') {
          const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x) + wolf.circleDir * dt * 0.9;
          targetX = player.x + Math.cos(angle) * (WOLF.fireFear - 10);
          targetY = player.y + Math.sin(angle) * (WOLF.fireFear - 10);
          speed = WOLF.huntSpeed * 0.8;
          const dFire = distance(player.x, player.y, fire.x, fire.y);
          if (wolf.lungeCd <= 0 && dFire > 260) {
            wolf.mode = 'telegraph';
            wolf.telegraph = WOLF.telegraphTime;
            wolf.feints = wolf.alpha ? 1 : 0;
            events |= EVENT_SNARL;
          }
        }
      }
      if (wolf.slow > 0) speed *= 0.5;
      if (speed > 0) {
        const angle = Math.atan2(targetY - wolf.y, targetX - wolf.x);
        const stepLength = speed * dt;
        wolf.x += Math.cos(angle) * stepLength;
        wolf.y += Math.sin(angle) * stepLength;
      }
      // Spike traps: a wolf that steps on one is hurt and slowed.
      if (wolf.trapCd <= 0) {
        for (let t = buildings.length - 1; t >= 0; t -= 1) {
          const trap = buildings[t];
          if (trap.kind !== 'trap') continue;
          if (distance(wolf.x, wolf.y, trap.x, trap.y) < 26 + wolf.radius) {
            trap.hp -= 1;
            wolf.hp -= BUILD.trap.damage;
            wolf.slow = BUILD.trap.slow;
            wolf.trapCd = 1.0;
            wolf.flash = 0.15;
            burst(trap.x, trap.y, '#8a6a3a', 8, 100);
            addFloat(trap.x, trap.y - 20, '-trap hit', '#d8a24a');
            if (trap.hp <= 0) buildings.splice(t, 1);
            if (wolf.hp <= 0) {
              wolves.splice(i, 1);
              stats.wolvesDown += 1;
              inv.meat += 2;
              addFloat(wolf.x, wolf.y - 20, '+10 wolf', '#ffd23c');
              updateScore();
              events |= EVENT_WOLF_DOWN;
            }
            break;
          }
        }
        if (wolves.indexOf(wolf) === -1) continue;
      }
      // Wolves cannot walk through trees, rocks or walls; they chew walls instead.
      const solid = solidAt(wolf.x, wolf.y, wolf.radius);
      if (solid !== null) {
        pushOutOfCircle(wolf, solid.x, solid.y, solid.kind === 'wall' ? BUILD.wall.radius : solid.radius);
        if (solid.kind === 'wall' && wolf.biteCd <= 0) {
          solid.hp -= 8;
          wolf.biteCd = 1.1;
          burst(solid.x, solid.y, '#8a6a3a', 5, 80);
          events |= EVENT_WALL_HIT;
          if (solid.hp <= 0) {
            buildings.splice(buildings.indexOf(solid), 1);
            burst(solid.x, solid.y, '#8a6a3a', 14, 130);
          }
        }
      }
      if (dPlayer < wolf.radius + player.radius + 6 && wolf.biteCd <= 0 && player.invulnerable <= 0
        && wolf.mode !== 'telegraph' && wolf.mode !== 'recover') {
        player.hp -= WOLF.biteDamage;
        player.invulnerable = PLAYER.invulnerable;
        wolf.biteCd = WOLF.biteCooldown;
        const knock = Math.atan2(player.y - wolf.y, player.x - wolf.x);
        player.x += Math.cos(knock) * 26;
        player.y += Math.sin(knock) * 26;
        burst(player.x, player.y, '#c0392b', 10, 130);
        state.hitstop = Math.max(state.hitstop, FX.hitstopHurt);
        state.lastHurt = true;
      }
    }
    return events;
  }

  /**
   * One fixed step. `input` carries the movement (mx, my), the aim angle and
   * the one-shot action flags. With `harmless` set (the title screen's
   * backdrop) the clock turns but nothing hunts, hungers or hurts.
   */
  function step(dt, input, harmless) {
    let events = 0;
    state.lastHurt = false;
    const wasNight = state.isNight;
    // Snapshot previous positions first: the renderer blends prev -> now.
    player.px = player.x;
    player.py = player.y;
    for (const wolf of wolves) { wolf.px = wolf.x; wolf.py = wolf.y; }

    // The clock: a new day at dawn, dusk and night announced once each.
    state.clock += dt;
    if (state.clock >= DAY_LENGTH) {
      state.clock -= DAY_LENGTH;
      state.day += 1;
      state.nightAnnounced = false;
      state.alphaSpawned = false;
      growAtDawn();
      for (const wolf of wolves) wolf.mode = 'flee';
      if (!harmless) addFloat(player.x, player.y - 40, '+100 dawn', '#ffd23c');
      events |= EVENT_DAY;
    }
    state.isNight = state.clock >= NIGHT_START && state.clock < NIGHT_END;
    if (!wasNight && state.isNight && !state.nightAnnounced) {
      state.nightAnnounced = true;
      events |= EVENT_NIGHT;
      if (!harmless) events |= EVENT_HOWL;
    }

    // Weather drifts: rain comes and goes in slow spells.
    state.rainTimer -= dt;
    if (state.rainTimer <= 0) {
      state.rainTarget = random() < 0.45 ? 0.5 + random() * 0.5 : 0;
      state.rainTimer = 20 + random() * 20;
    }
    state.rain += (state.rainTarget - state.rain) * dt * 0.2;

    // The keeper moves; the aim sets which way the axe points.
    const speed = PLAYER.speed * (input.mx !== 0 || input.my !== 0 ? 1 : 0);
    player.x += input.mx * speed * dt;
    player.y += input.my * speed * dt;
    player.x = Math.min(WORLD.width - player.radius, Math.max(player.radius, player.x));
    player.y = Math.min(WORLD.height - player.radius, Math.max(player.radius, player.y));
    player.moving = input.mx !== 0 || input.my !== 0;
    if (input.aim !== null) player.facing = input.aim;
    else if (player.moving) player.facing = Math.atan2(input.my, input.mx);
    const solid = solidAt(player.x, player.y, player.radius);
    if (solid !== null) {
      pushOutOfCircle(player, solid.x, solid.y, solid.kind === 'wall' ? BUILD.wall.radius : solid.kind === 'fire' ? 14 : solid.radius);
    }
    if (player.swing > 0) player.swing -= dt;
    if (player.swingCd > 0) player.swingCd -= dt;
    if (player.invulnerable > 0) player.invulnerable -= dt;

    // Where the next wall, fire or trap would land, and whether it fits.
    const ghost = state.ghost;
    const ghostPoint = placementPoint();
    ghost.kind = state.ghostKind || 'wall';
    ghost.x = ghostPoint.x;
    ghost.y = ghostPoint.y;
    ghost.valid = placementValid(state.ghostKind || 'wall');

    if (!harmless) {
      const actions = input.actions || 0;
      if ((actions & 4) !== 0 && player.swingCd <= 0) events = swingAxe(events);
      if ((actions & 8) !== 0) events = gatherByHand(events);
      if ((actions & 16) !== 0) events = tryBuild('fire', events);
      if ((actions & 32) !== 0) events = tryBuild('wall', events);
      if ((actions & 64) !== 0) events = tryEat('berry', events);
      if ((actions & 128) !== 0) events = tryEat('meat', events);
      if ((actions & 512) !== 0) events = tryCook(events);
      if ((actions & 1024) !== 0) events = trySpear(events);
      if ((actions & 2048) !== 0) events = tryTorch(events);
      if ((actions & 4096) !== 0) events = tryTrap(events);
      if ((actions & 8192) !== 0) events = tryRepair(events);
    }

    // Hunger drains, faster at night; starving hurts; a lit fire heals.
    if (!harmless) {
      const drain = PLAYER.hungerDrain * (state.isNight ? PLAYER.nightHungerFactor : 1);
      player.hunger = Math.max(0, player.hunger - drain * dt);
      if (player.hunger <= 0) player.hp -= PLAYER.starveDamage * dt;
      const fire = nearestFire(player.x, player.y, BUILD.fire.warmth);
      if (fire !== null && player.hp < PLAYER.hp) player.hp = Math.min(PLAYER.hp, player.hp + PLAYER.fireHeal * dt);
      // A torch burns down while it is lit.
      if (player.torch > 0) {
        player.torch -= BUILD.torch.drain * dt;
        if (player.torch <= 0) {
          player.torch = 0;
          addFloat(player.x, player.y - 28, 'the torch died', '#b8a888');
        }
      }
    }

    // Campfires burn down at night and go cold; rain makes them burn faster.
    // Walls stand until chewed through.
    for (let i = buildings.length - 1; i >= 0; i -= 1) {
      const building = buildings[i];
      if (building.kind === 'fire' && building.fuel > 0) {
        const base = state.isNight ? BUILD.fire.fuelDrainNight : BUILD.fire.fuelDrainDay;
        building.fuel -= base * (1 + state.rain * BUILD.fire.rainDrain) * dt;
        if (building.fuel <= 0) {
          building.fuel = 0;
          addFloat(building.x, building.y - 30, 'the fire died', '#b8a888');
        }
        if (random() < dt * 6) {
          particles.push({
            x: building.x + (random() - 0.5) * 14, y: building.y - 4,
            vx: (random() - 0.5) * 12 + state.rain * 24, vy: -34 - random() * 30,
            life: 0.7 + random() * 0.5, maxLife: 1.2, size: 1.5 + random() * 2,
            color: random() < 0.5 ? '#ff9a3c' : '#ffd23c', gravity: -40,
          });
        }
      }
    }

    // Wolves arrive after dusk and leave at dawn.
    if (!harmless && state.clock >= DAYLIGHT_END + 6 && state.clock < NIGHT_END) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        spawnWolf();
        state.spawnTimer = WOLF.spawnInterval;
      }
    }
    events |= updateWolves(dt, harmless);

    // Fireflies gather in the dark around the keeper.
    if (state.isNight && fireflies.length < 26 && random() < dt * 8) {
      fireflies.push({
        x: player.x + (random() - 0.5) * 900,
        y: player.y + (random() - 0.5) * 560,
        phase: random() * Math.PI * 2,
      });
    }
    if (!state.isNight) fireflies.length = 0;

    // Particles and floating words age and fade.
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = floats.length - 1; i >= 0; i -= 1) {
      const f = floats[i];
      f.life -= dt;
      f.y -= 26 * dt;
      if (f.life <= 0) floats.splice(i, 1);
    }

    if (state.lastHurt) events |= EVENT_HURT;
    if (!harmless && player.hp <= 0 && !state.over) {
      player.hp = 0;
      state.over = true;
      state.overReason = player.hunger <= 0 ? 'starved in the dark' : 'the wolves took the keeper';
      updateScore();
      events |= EVENT_OVER;
    }
    return events;
  }

  // ---- staging: the screenshot scenes build their state through these ----
  function setTime(day, clock) {
    state.day = day;
    state.clock = clock;
    state.isNight = clock >= NIGHT_START && clock < NIGHT_END;
    state.nightAnnounced = state.isNight;
  }

  function setPlayer(x, y, hp, hunger) {
    player.x = x;
    player.y = y;
    player.px = x;
    player.py = y;
    player.hp = hp;
    player.hunger = hunger;
    player.facing = Math.PI / 4;
  }

  function setWeapon(weapon) {
    player.weapon = weapon;
  }

  function setTorch(fuel) {
    player.torch = fuel;
  }

  function setInventory(wood, stone, berry, meat, roast) {
    inv.wood = wood;
    inv.stone = stone;
    inv.berry = berry;
    inv.meat = meat;
    inv.roast = roast ?? 0;
  }

  function addFire(x, y, fuel) {
    buildings.push({ kind: 'fire', x, y, hp: 0, fuel: fuel ?? BUILD.fire.fuel });
  }

  function addWall(x, y, hp) {
    buildings.push({ kind: 'wall', x, y, hp: hp ?? BUILD.wall.hp, fuel: 0 });
  }

  function addTrap(x, y) {
    buildings.push({ kind: 'trap', x, y, hp: BUILD.trap.hp, fuel: 0 });
  }

  function addWolf(x, y, mode, alpha) {
    wolves.push(makeWolf(x, y, alpha === true));
    const wolf = wolves[wolves.length - 1];
    wolf.mode = mode || 'circle';
  }

  function forceOver(reason) {
    player.hp = 0;
    state.over = true;
    state.overReason = reason;
    updateScore();
  }

  reset();
  return {
    state, reset, step, addFloat,
    setTime, setPlayer, setWeapon, setTorch, setInventory, addFire, addWall, addTrap, addWolf, forceOver,
    nearestFire, updateScore,
  };
}
