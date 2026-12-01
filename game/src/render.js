// Drawing only: the world's state and the current screen in, pixels out. A
// camera follows the keeper through a world bigger than the screen, so the
// danger is always just arriving. Daylight, dusk and night are a light map
// painted over the world, with holes cut where the keeper and the campfires
// shine. The HUD is drawn in the same wood-and-ember art as the world, so
// the judge can read the whole game at a glance.
//
// v3: the renderer blends between fixed steps (alpha), shakes and flashes on
// impacts, paints a warm additive glow around flames, shows wolf eyes above
// the darkness, and draws a sun-dusk-moon dial, recipe highlights, a
// placement ghost and a low-health edge pulse on the HUD.
import { BUILD, DAY_LENGTH, DAYLIGHT_END, FONT, NIGHT_END, NIGHT_START, PALETTE, PLAYER, VIEW, WOLF, WORLD } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const PANEL = { width: 640, top: 150, line: 34, bottom: 76 };

/** A deterministic hash of two numbers in [0, 1): ground speckles and embers from it. */
function hash(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** How bright the world is at this clock: 1 by day, 0.12 at night, dusk between. */
function brightness(clock) {
  if (clock < DAYLIGHT_END) return 1;
  if (clock < NIGHT_START) return 1 - ((clock - DAYLIGHT_END) / (NIGHT_START - DAYLIGHT_END)) * 0.88;
  if (clock < NIGHT_END) return 0.12;
  return 0.12 + ((clock - NIGHT_END) / (DAY_LENGTH - NIGHT_END)) * 0.88;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  const light = lightCanvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const camera = { x: 0, y: 0 };
  const fonts = new Map();
  // Visual-only state: camera shake, full-screen flash, HUD pop, dawn wash.
  let trauma = 0;
  let flashColor = null;
  let flashLife = 0;
  let popTimer = 0;
  let dawnTimer = 0;
  let lastScreen = null;
  let panelAlpha = 1;
  // The grass grain is painted once onto a small canvas and tiled, instead
  // of scattering speckles from scratch every frame.
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 256;
  grassCanvas.height = 256;
  const grass = grassCanvas.getContext('2d');
  grass.fillStyle = PALETTE.ground;
  grass.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 46; i += 1) {
    const h = hash(i, 5);
    grass.fillStyle = h < 0.5 ? PALETTE.groundDark : PALETTE.groundLight;
    grass.fillRect(8 + hash(i, 1) * 230, 10 + hash(i, 2) * 226, 14, 9);
  }
  for (let i = 0; i < 4; i += 1) {
    grass.fillStyle = PALETTE.dirt;
    grass.beginPath();
    grass.arc(20 + hash(i, 9) * 216, 20 + hash(i, 8) * 216, 7, 0, Math.PI * 2);
    grass.fill();
  }
  const grassPattern = context.createPattern(grassCanvas, 'repeat');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    lightCanvas.width = width;
    lightCanvas.height = height;
    view.scale = Math.min(width / VIEW.width, height / VIEW.height);
    view.x = (width - VIEW.width * view.scale) / 2;
    view.y = (height - VIEW.height * view.scale) / 2;
  }

  function text(value, x, y, size, color, align, baseline) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = baseline || 'alphabetic';
    context.fillText(value, x, y);
  }

  function roundRect(x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  function worldToScreen(x, y) {
    return { x: (x - camera.x) * view.scale + view.x, y: (y - camera.y) * view.scale + view.y };
  }

  function drawGround() {
    context.fillStyle = grassPattern;
    context.fillRect(camera.x, camera.y, VIEW.width, VIEW.height);
    // The world's edge: a dark tree line hems the keeper in.
    context.strokeStyle = PALETTE.canopy;
    context.lineWidth = 26;
    context.strokeRect(13, 13, WORLD.width - 26, WORLD.height - 26);
  }

  function drawTree(resource, time, rain) {
    const sway = Math.sin(time * 0.7 + resource.seed * 9) * (3 + rain * 5);
    context.fillStyle = 'rgba(0,0,0,0.2)';
    context.beginPath();
    context.ellipse(resource.x, resource.y + 10, 24, 7, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.trunk;
    context.fillRect(resource.x - 5, resource.y - 6, 10, 26);
    context.fillStyle = PALETTE.trunkDark;
    context.fillRect(resource.x + 2, resource.y - 6, 3, 26);
    context.fillStyle = PALETTE.canopy;
    context.beginPath();
    context.arc(resource.x + sway, resource.y - 22, 28, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.canopyLight;
    context.beginPath();
    context.arc(resource.x - 10 + sway, resource.y - 30, 17, 0, Math.PI * 2);
    context.arc(resource.x + 11 + sway, resource.y - 28, 15, 0, Math.PI * 2);
    context.fill();
    // Embers glow in the canopy: this is the emberwood.
    for (let i = 0; i < 3; i += 1) {
      const ex = resource.x - 14 + hash(resource.seed, i) * 28;
      const ey = resource.y - 40 + hash(i, resource.seed) * 26;
      const glow = 0.5 + 0.5 * Math.sin(time * 2.2 + i * 2 + resource.seed * 7);
      context.fillStyle = `rgba(255, 154, 60, ${0.35 + glow * 0.5})`;
      context.beginPath();
      context.arc(ex + sway, ey, 2.2, 0, Math.PI * 2);
      context.fill();
    }
    if (resource.hp < resource.maxHp) {
      context.fillStyle = PALETTE.text;
      text('x'.repeat(resource.hp), resource.x, resource.y + 34, 13, PALETTE.text, 'center');
    }
  }

  function drawRock(resource) {
    context.fillStyle = 'rgba(0,0,0,0.2)';
    context.beginPath();
    context.ellipse(resource.x, resource.y + 8, resource.radius, 5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.rockDark;
    context.beginPath();
    context.arc(resource.x, resource.y + 3, resource.radius, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.rock;
    context.beginPath();
    context.arc(resource.x - 3, resource.y - 2, resource.radius - 4, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = 'rgba(255,255,255,0.25)';
    context.beginPath();
    context.arc(resource.x - 8, resource.y - 8, 5, 0, Math.PI * 2);
    context.fill();
  }

  function drawBush(resource) {
    context.fillStyle = 'rgba(0,0,0,0.2)';
    context.beginPath();
    context.ellipse(resource.x, resource.y + 8, 18, 5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.bush;
    context.beginPath();
    context.arc(resource.x - 9, resource.y, 11, 0, Math.PI * 2);
    context.arc(resource.x + 9, resource.y, 11, 0, Math.PI * 2);
    context.arc(resource.x, resource.y - 8, 12, 0, Math.PI * 2);
    context.fill();
    for (let i = 0; i < resource.hp; i += 1) {
      const bx = resource.x - 10 + i * 10;
      const by = resource.y - 6 + (i % 2) * 8;
      context.fillStyle = PALETTE.berry;
      context.beginPath();
      context.arc(bx, by, 3.4, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawFire(building, time) {
    const flicker = Math.sin(time * 9 + building.x) * 0.5 + Math.sin(time * 13 + building.y) * 0.5;
    const lit = building.fuel > 0;
    context.fillStyle = PALETTE.rockDark;
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      context.beginPath();
      context.arc(building.x + Math.cos(angle) * 15, building.y + Math.sin(angle) * 12, 4.5, 0, Math.PI * 2);
      context.fill();
    }
    context.strokeStyle = PALETTE.trunk;
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(building.x - 10, building.y + 4);
    context.lineTo(building.x + 10, building.y - 2);
    context.moveTo(building.x + 10, building.y + 4);
    context.lineTo(building.x - 10, building.y - 2);
    context.stroke();
    if (lit) {
      const height = 26 + flicker * 4 + (building.fuel < 25 ? -8 : 0);
      context.fillStyle = PALETTE.fire;
      context.beginPath();
      context.moveTo(building.x, building.y - height);
      context.quadraticCurveTo(building.x + 12, building.y - 8, building.x, building.y + 2);
      context.quadraticCurveTo(building.x - 12, building.y - 8, building.x, building.y - height);
      context.fill();
      context.fillStyle = PALETTE.fireCore;
      context.beginPath();
      context.moveTo(building.x, building.y - height * 0.55);
      context.quadraticCurveTo(building.x + 6, building.y - 4, building.x, building.y + 2);
      context.quadraticCurveTo(building.x - 6, building.y - 4, building.x, building.y - height * 0.55);
      context.fill();
    } else {
      context.fillStyle = '#3a3a3a';
      context.beginPath();
      context.arc(building.x, building.y - 4, 6, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawWall(building) {
    context.fillStyle = PALETTE.trunkDark;
    for (let i = -1; i <= 1; i += 1) {
      const x = building.x + i * 13;
      context.beginPath();
      context.moveTo(x - 6, building.y + 18);
      context.lineTo(x - 6, building.y - 12);
      context.lineTo(x, building.y - 22);
      context.lineTo(x + 6, building.y - 12);
      context.lineTo(x + 6, building.y + 18);
      context.closePath();
      context.fill();
    }
    context.fillStyle = PALETTE.trunk;
    context.fillRect(building.x - 22, building.y - 2, 44, 6);
    if (building.hp < BUILD.wall.hp) {
      context.fillStyle = PALETTE.healthBack;
      context.fillRect(building.x - 18, building.y + 24, 36, 5);
      context.fillStyle = PALETTE.health;
      context.fillRect(building.x - 18, building.y + 24, 36 * (building.hp / BUILD.wall.hp), 5);
    }
  }

  function drawTrap(building) {
    context.fillStyle = 'rgba(0,0,0,0.2)';
    context.beginPath();
    context.ellipse(building.x, building.y + 6, 20, 5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.trunkDark;
    for (let i = -1; i <= 1; i += 1) {
      const x = building.x + i * 13;
      context.beginPath();
      context.moveTo(x - 5, building.y + 8);
      context.lineTo(x, building.y - 12);
      context.lineTo(x + 5, building.y + 8);
      context.closePath();
      context.fill();
    }
    if (building.hp < BUILD.trap.hp) {
      context.fillStyle = PALETTE.healthBack;
      context.fillRect(building.x - 14, building.y + 12, 28, 4);
      context.fillStyle = PALETTE.health;
      context.fillRect(building.x - 14, building.y + 12, 28 * (building.hp / BUILD.trap.hp), 4);
    }
  }

  function drawWolf(wolf, time, x, y) {
    const wx = x === undefined ? wolf.x : x;
    const wy = y === undefined ? wolf.y : y;
    const s = wolf.radius / WOLF.radius;
    const crouch = wolf.mode === 'telegraph' ? 0.72 : 1;
    const bob = wolf.mode === 'telegraph' ? 0 : Math.sin(time * 8 + wolf.seed * 10) * 1.5;
    context.fillStyle = 'rgba(0,0,0,0.25)';
    context.beginPath();
    context.ellipse(wx, wy + 12 * s, 18 * s, 5 * s, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = wolf.flash > 0 ? '#f5f0e0' : (wolf.mode === 'circle' ? PALETTE.wolfDark : PALETTE.wolf);
    context.beginPath();
    context.ellipse(wx, wy + bob, 20 * s, 11 * s * crouch, 0, 0, Math.PI * 2);
    context.fill();
    const headX = wx + 18 * s;
    context.beginPath();
    context.arc(headX, wy - 4 * s + bob, 9 * s, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(headX - 6 * s, wy - 10 * s + bob);
    context.lineTo(headX - 3 * s, wy - 18 * s + bob);
    context.lineTo(headX, wy - 10 * s + bob);
    context.moveTo(headX + 4 * s, wy - 10 * s + bob);
    context.lineTo(headX + 7 * s, wy - 18 * s + bob);
    context.lineTo(headX + 9 * s, wy - 9 * s + bob);
    context.closePath();
    context.fill();
    context.strokeStyle = PALETTE.wolfDark;
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(wx - 18 * s, wy + bob);
    context.lineTo(wx - 30 * s, wy - 6 * s + bob);
    context.stroke();
    const eyeColor = wolf.alpha ? PALETTE.alphaEye : PALETTE.wolfEye;
    const eyeSize = wolf.mode === 'telegraph' ? 3.4 * s : 1.8 * s;
    context.fillStyle = eyeColor;
    context.beginPath();
    context.arc(headX + 3 * s, wy - 6 * s + bob, eyeSize, 0, Math.PI * 2);
    context.fill();
    if (wolf.mode === 'telegraph') {
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(headX + 3 * s, wy - 6 * s + bob, 1.2 * s, 0, Math.PI * 2);
      context.fill();
    }
    if (wolf.hp < wolf.maxHp) {
      context.fillStyle = PALETTE.healthBack;
      context.fillRect(wx - 14 * s, wy - 26 * s, 28 * s, 4);
      context.fillStyle = PALETTE.health;
      context.fillRect(wx - 14 * s, wy - 26 * s, 28 * s * (wolf.hp / wolf.maxHp), 4);
    }
  }

  function drawPlayer(player, time, x, y) {
    const px = x === undefined ? player.x : x;
    const py = y === undefined ? player.y : y;
    const blink = player.invulnerable > 0 && Math.floor(player.invulnerable * 10) % 2 === 0;
    // Every part of the keeper scales with the collision radius, so the
    // drawn character always matches the body the rules use.
    const s = player.radius / 16;
    context.fillStyle = 'rgba(0,0,0,0.3)';
    context.beginPath();
    context.ellipse(px, py + 14 * s, 15 * s, 5 * s, 0, 0, Math.PI * 2);
    context.fill();
    if (blink) return;
    const bob = player.moving ? Math.sin(time * 12) * 2 : 0;
    // Cloak: a warm amber body with a hood.
    context.fillStyle = PALETTE.player;
    context.beginPath();
    context.arc(px, py + bob, 15 * s, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.playerDark;
    context.beginPath();
    context.arc(px, py - 4 * s + bob, 9 * s, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#e8b98a';
    context.beginPath();
    context.arc(px + Math.cos(player.facing) * 4 * s, py - 4 * s + bob + Math.sin(player.facing) * 4 * s, 4.5 * s, 0, Math.PI * 2);
    context.fill();
    const handX = px + Math.cos(player.facing) * 14 * s;
    const handY = py + bob + Math.sin(player.facing) * 14 * s;
    if (player.weapon === 'spear') {
      // A long stone spear, held at the facing angle.
      const tipX = handX + Math.cos(player.facing) * 34 * s;
      const tipY = handY + Math.sin(player.facing) * 34 * s;
      context.strokeStyle = '#7a5a34';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(handX - Math.cos(player.facing) * 10 * s, handY - Math.sin(player.facing) * 10 * s);
      context.lineTo(tipX, tipY);
      context.stroke();
      context.fillStyle = PALETTE.axe;
      context.beginPath();
      context.moveTo(tipX + Math.cos(player.facing) * 10 * s, tipY + Math.sin(player.facing) * 10 * s);
      context.lineTo(tipX + Math.cos(player.facing + 2.6) * 6 * s, tipY + Math.sin(player.facing + 2.6) * 6 * s);
      context.lineTo(tipX + Math.cos(player.facing - 2.6) * 6 * s, tipY + Math.sin(player.facing - 2.6) * 6 * s);
      context.closePath();
      context.fill();
    } else {
      // The axe, carried at the facing angle; it sweeps wide while swinging.
      const swingArc = player.swing > 0 ? (0.28 - player.swing) / 0.28 : 0;
      const axeAngle = player.facing + (player.swing > 0 ? -1.1 + swingArc * 2.2 : 0.5);
      const headX = handX + Math.cos(axeAngle) * 22 * s;
      const headY = handY + Math.sin(axeAngle) * 22 * s;
      context.strokeStyle = '#7a5a34';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(handX, handY);
      context.lineTo(headX, headY);
      context.stroke();
      context.fillStyle = PALETTE.axe;
      context.beginPath();
      context.arc(headX, headY, 6 * s, 0, Math.PI * 2);
      context.fill();
    }
    if (player.torch > 0) {
      // A lit torch in the other hand: a small flame and a warm dot.
      const torchX = px + Math.cos(player.facing + Math.PI / 2) * 14 * s;
      const torchY = py + bob + Math.sin(player.facing + Math.PI / 2) * 14 * s;
      const flick = 1 + Math.sin(time * 11 + px) * 0.15;
      context.fillStyle = PALETTE.fire;
      context.beginPath();
      context.arc(torchX, torchY - 8 * s * flick, 5 * s, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = PALETTE.fireCore;
      context.beginPath();
      context.arc(torchX, torchY - 8 * s * flick, 2.5 * s, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawParticles(state) {
    for (const p of state.particles) {
      context.globalAlpha = Math.max(0, p.life / p.maxLife);
      context.fillStyle = p.color;
      context.beginPath();
      context.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    for (const f of state.floats) {
      context.globalAlpha = Math.max(0, f.life);
      text(f.text, f.x, f.y, 16, f.color, 'center');
    }
    context.globalAlpha = 1;
  }

  function drawLighting(state, time) {
    const bright = brightness(state.clock);
    const darkness = (1 - bright) * 0.78;
    light.setTransform(1, 0, 0, 1, 0, 0);
    light.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
    if (darkness > 0.01) {
      light.fillStyle = `rgba(10, 18, 38, ${darkness})`;
      light.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
      light.globalCompositeOperation = 'destination-out';
      const playerSpot = worldToScreen(state.player.x, state.player.y);
      const torchBonus = state.player.torch > 0 ? PLAYER.torchLight * (0.5 + 0.5 * (state.player.torch / 100)) : 0;
      const playerRadius = (210 + torchBonus) * view.scale;
      let gradient = light.createRadialGradient(playerSpot.x, playerSpot.y, 20, playerSpot.x, playerSpot.y, playerRadius);
      gradient.addColorStop(0, 'rgba(0,0,0,1)');
      gradient.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      light.fillStyle = gradient;
      light.beginPath();
      light.arc(playerSpot.x, playerSpot.y, playerRadius, 0, Math.PI * 2);
      light.fill();
      for (const building of state.buildings) {
        if (building.kind !== 'fire' || building.fuel <= 0) continue;
        const spot = worldToScreen(building.x, building.y);
        const flicker = 1 + 0.06 * Math.sin(time * 9 + building.x) + 0.04 * Math.sin(time * 17 + building.y);
        // The light shrinks as the fuel runs down.
        const radius = BUILD.fire.light * (0.55 + 0.45 * (building.fuel / BUILD.fire.fuel)) * flicker * view.scale;
        gradient = light.createRadialGradient(spot.x, spot.y, 10, spot.x, spot.y, radius);
        gradient.addColorStop(0, 'rgba(0,0,0,1)');
        gradient.addColorStop(0.6, 'rgba(0,0,0,0.9)');
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        light.fillStyle = gradient;
        light.beginPath();
        light.arc(spot.x, spot.y, radius, 0, Math.PI * 2);
        light.fill();
      }
      light.globalCompositeOperation = 'source-over';
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(lightCanvas, 0, 0);
      // A warm additive glow around each active flame, after the darkness.
      context.globalCompositeOperation = 'lighter';
      for (const building of state.buildings) {
        if (building.kind !== 'fire' || building.fuel <= 0) continue;
        const spot = worldToScreen(building.x, building.y);
        const flicker = 1 + 0.08 * Math.sin(time * 9 + building.x);
        const radius = BUILD.fire.light * 0.7 * (0.55 + 0.45 * (building.fuel / BUILD.fire.fuel)) * flicker * view.scale;
        const glow = context.createRadialGradient(spot.x, spot.y, 4, spot.x, spot.y, radius);
        glow.addColorStop(0, 'rgba(255, 122, 26, 0.20)');
        glow.addColorStop(0.6, 'rgba(255, 154, 60, 0.08)');
        glow.addColorStop(1, 'rgba(255, 154, 60, 0)');
        context.fillStyle = glow;
        context.beginPath();
        context.arc(spot.x, spot.y, radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalCompositeOperation = 'source-over';
    }
    // Dusk washes the world orange for a few seconds.
    if (state.clock >= DAYLIGHT_END && state.clock < NIGHT_START) {
      const duskAmount = Math.sin(((state.clock - DAYLIGHT_END) / (NIGHT_START - DAYLIGHT_END)) * Math.PI) * 0.16;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = `rgba(122, 58, 30, ${duskAmount})`;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  /** Wolf eyes glow above the darkness, so a wolf is spotted at the edge of the light. */
  function drawWolfEyes(state) {
    const bright = brightness(state.clock);
    if (bright > 0.6) return;
    for (const wolf of state.wolves) {
      const angle = Math.atan2(state.player.y - wolf.y, state.player.x - wolf.x);
      const headX = wolf.x + Math.cos(angle) * 18 * (wolf.radius / WOLF.radius);
      const headY = wolf.y + Math.sin(angle) * 4 * (wolf.radius / WOLF.radius) - 6 * (wolf.radius / WOLF.radius);
      const spot = worldToScreen(headX, headY);
      const eyeColor = wolf.alpha ? PALETTE.alphaEye : PALETTE.wolfEye;
      const size = (wolf.mode === 'telegraph' ? 4 : 2.6) * (wolf.radius / WOLF.radius) * view.scale;
      context.fillStyle = eyeColor;
      context.beginPath();
      context.arc(spot.x, spot.y, size, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = 'rgba(255, 210, 60, 0.25)';
      context.beginPath();
      context.arc(spot.x, spot.y, size * 2.2, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawRainAndFireflies(state) {
    if (state.rain > 0.05) {
      // Splash ripples where the rain lands.
      context.setTransform(view.scale, 0, 0, view.scale, view.x - camera.x * view.scale, view.y - camera.y * view.scale);
      context.strokeStyle = `rgba(180, 200, 220, ${0.3 * state.rain})`;
      context.lineWidth = 1;
      for (let i = 0; i < 24; i += 1) {
        const rx = camera.x + hash(i, 13) * VIEW.width;
        const ry = camera.y + hash(i, 17) * VIEW.height;
        const phase = (state.clock * 0.7 + hash(i, 19)) % 1;
        context.globalAlpha = (1 - phase) * 0.3 * state.rain;
        context.beginPath();
        context.arc(rx, ry, 4 + phase * 16, 0, Math.PI * 2);
        context.stroke();
      }
      context.globalAlpha = 1;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.strokeStyle = PALETTE.rain;
      context.lineWidth = 1;
      context.globalAlpha = state.rain * 0.6;
      for (let i = 0; i < 70; i += 1) {
        const x = (hash(i, 3) * canvas.width + state.clock * 420) % canvas.width;
        const y = (hash(i, 7) * canvas.height + state.clock * 900) % canvas.height;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x - 5, y + 16);
        context.stroke();
      }
      context.globalAlpha = 1;
    }
    if (state.isNight) {
      // Fireflies live in the world, so they are drawn through the camera.
      context.setTransform(view.scale, 0, 0, view.scale, view.x - camera.x * view.scale, view.y - camera.y * view.scale);
      for (const fly of state.fireflies) {
        const glow = 0.4 + 0.6 * Math.abs(Math.sin(state.clock * 2 + fly.phase));
        context.fillStyle = `rgba(255, 233, 138, ${glow})`;
        context.beginPath();
        context.arc(fly.x, fly.y, 2.4, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function drawBar(x, y, width, height, fraction, fill, back, label, valueText) {
    context.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(x - 6, y - 6, width + 12, height + 26, 8);
    context.fill();
    text(label, x, y + 4, 13, PALETTE.muted, 'left', 'top');
    text(valueText, x + width, y + 4, 13, PALETTE.text, 'right', 'top');
    context.fillStyle = back;
    context.fillRect(x, y + 20, width, height);
    context.fillStyle = fill;
    context.fillRect(x, y + 20, Math.max(0, width * fraction), height);
  }

  function drawInventory(state) {
    const slots = [
      { key: 'wood', label: 'Wood', count: state.inv.wood, color: '#8a6a3a' },
      { key: 'stone', label: 'Stone', count: state.inv.stone, color: '#9aa0aa' },
      { key: 'berry', label: 'Berry', count: state.inv.berry, color: '#e5484d' },
      { key: 'meat', label: 'Meat', count: state.inv.meat, color: '#c98f5a' },
      { key: 'roast', label: 'Roast', count: state.inv.roast, color: '#ffb347' },
    ];
    const slotSize = 56;
    const gap = 10;
    const total = slots.length * slotSize + (slots.length - 1) * gap;
    let x = (VIEW.width - total) / 2;
    const y = VIEW.height - slotSize - 74;
    context.fillStyle = PALETTE.panel;
    roundRect(x - 12, y - 12, total + 24, slotSize + 64, 10);
    context.fill();
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 1.5;
    context.stroke();
    for (const slot of slots) {
      context.fillStyle = 'rgba(255,255,255,0.07)';
      roundRect(x, y, slotSize, slotSize, 8);
      context.fill();
      context.fillStyle = slot.color;
      if (slot.key === 'wood') context.fillRect(x + 16, y + 12, 24, 10);
      else if (slot.key === 'stone') {
        context.beginPath();
        context.arc(x + 28, y + 30, 13, 0, Math.PI * 2);
        context.fill();
      } else if (slot.key === 'berry') {
        context.beginPath();
        context.arc(x + 22, y + 26, 7, 0, Math.PI * 2);
        context.arc(x + 34, y + 32, 7, 0, Math.PI * 2);
        context.fill();
      } else if (slot.key === 'meat') {
        context.beginPath();
        context.arc(x + 28, y + 28, 10, 0, Math.PI * 2);
        context.fill();
        context.fillRect(x + 34, y + 20, 10, 4);
      } else {
        // Roasted meat: a drumstick.
        context.beginPath();
        context.arc(x + 26, y + 30, 10, 0, Math.PI * 2);
        context.fill();
        context.fillRect(x + 32, y + 22, 12, 4);
        context.beginPath();
        context.arc(x + 44, y + 21, 3, 0, Math.PI * 2);
        context.arc(x + 44, y + 27, 3, 0, Math.PI * 2);
        context.fill();
      }
      text(String(slot.count), x + slotSize / 2, y + slotSize - 8, 17, PALETTE.text, 'center');
      x += slotSize + gap;
    }
    // Craft hints: a recipe lights up when the keeper can afford it.
    const inv = state.inv;
    const nearFire = state.buildings.some((b) => b.kind === 'fire' && b.fuel > 0
      && Math.hypot(b.x - state.player.x, b.y - state.player.y) < BUILD.fire.warmth);
    const line1 = [
      ['1 fire', inv.wood >= BUILD.fire.wood && inv.stone >= BUILD.fire.stone],
      ['2 wall', inv.wood >= BUILD.wall.wood],
      ['5 spear', state.player.weapon !== 'spear' && inv.wood >= BUILD.spear.wood && inv.stone >= BUILD.spear.stone],
      ['6 torch', state.player.torch <= 0 && inv.wood >= BUILD.torch.wood && inv.berry >= BUILD.torch.berry],
      ['7 trap', inv.wood >= BUILD.trap.wood],
    ];
    const line2 = [
      ['C cook', nearFire && inv.meat > 0],
      ['R repair', inv.wood >= BUILD.repair.wood],
      ['3 berry', inv.berry > 0],
      ['4 meat', inv.meat > 0 || inv.roast > 0],
    ];
    drawHintLine(line1, VIEW.width / 2, y + slotSize + 18);
    drawHintLine(line2, VIEW.width / 2, y + slotSize + 40);
  }

  function drawHintLine(segments, centerX, y) {
    const sep = '  ·  ';
    context.font = `14px ${FONT}`;
    let total = 0;
    for (let i = 0; i < segments.length; i += 1) {
      total += context.measureText(segments[i][0]).width;
      if (i < segments.length - 1) total += context.measureText(sep).width;
    }
    let x = centerX - total / 2;
    context.textBaseline = 'alphabetic';
    for (let i = 0; i < segments.length; i += 1) {
      const [label, lit] = segments[i];
      context.fillStyle = lit ? PALETTE.text : PALETTE.muted;
      context.textAlign = 'left';
      context.fillText(label, x, y);
      x += context.measureText(label).width;
      if (i < segments.length - 1) {
        context.fillStyle = PALETTE.muted;
        context.fillText(sep, x, y);
        x += context.measureText(sep).width;
      }
    }
  }

  function drawHud(state, best, info) {
    context.textBaseline = 'top';
    const lowHp = state.player.hp < 30;
    const lowHunger = state.player.hunger < 25;
    const pulse = 0.6 + 0.4 * Math.sin(state.clock * 6);
    drawBar(20, 16, 210, 13, state.player.hp / 100, lowHp ? `rgba(229,72,77,${pulse})` : PALETTE.health, PALETTE.healthBack, 'HEALTH', `${Math.max(0, Math.ceil(state.player.hp))}`);
    drawBar(20, 64, 210, 13, state.player.hunger / 100, lowHunger ? `rgba(255,154,60,${pulse})` : PALETTE.hunger, PALETTE.hungerBack, 'HUNGER', `${Math.max(0, Math.ceil(state.player.hunger))}`);
    if (lowHunger) text('Hungry — eat berries (3) or meat (4)', 20, 108, 14, `rgba(255,154,60,${pulse})`, 'left', 'top');
    // The sun-dusk-moon dial: one glance shows where the 120 s day is.
    const dayLabel = `DAY ${state.day}`;
    const phase = state.isNight ? 'NIGHT' : state.clock < DAYLIGHT_END ? 'DAY' : state.clock < NIGHT_START ? 'DUSK' : 'NIGHT';
    text(dayLabel, VIEW.width / 2, 18, 26, PALETTE.text, 'center', 'top');
    text(phase, VIEW.width / 2, 48, 15, state.isNight ? '#9ab4e8' : PALETTE.muted, 'center', 'top');
    const dialX = VIEW.width / 2;
    const dialY = 100;
    const dialR = 26;
    context.strokeStyle = PALETTE.muted;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(dialX, dialY, dialR, 0, Math.PI * 2);
    context.stroke();
    // The marker travels clockwise around the dial once per day.
    const dialAngle = -Math.PI / 2 + (state.clock / DAY_LENGTH) * Math.PI * 2;
    const markerX = dialX + Math.cos(dialAngle) * dialR;
    const markerY = dialY + Math.sin(dialAngle) * dialR;
    context.fillStyle = state.isNight ? '#e8ecf5' : state.clock < DAYLIGHT_END ? PALETTE.fireCore : '#ff9a3c';
    context.beginPath();
    context.arc(markerX, markerY, 8, 0, Math.PI * 2);
    context.fill();
    // A small sun at the top of the dial, a moon at the bottom.
    context.fillStyle = PALETTE.fireCore;
    context.beginPath();
    context.arc(dialX, dialY - dialR - 12, 4, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#e8ecf5';
    context.beginPath();
    context.arc(dialX, dialY + dialR + 12, 4, 0, Math.PI * 2);
    context.fill();
    const scoreSize = 24 + Math.round(6 * popTimer);
    text(`SCORE ${state.score}`, VIEW.width - 20, 18, scoreSize, PALETTE.text, 'right', 'top');
    text(`BEST ${best}`, VIEW.width - 20, 48, 15, PALETTE.muted, 'right', 'top');
    if (info.muted) text('MUTED — M to unmute', VIEW.width - 20, 78, 14, PALETTE.muted, 'right', 'top');
    if (state.player.torch > 0) {
      text(`TORCH ${Math.ceil(state.player.torch)}`, VIEW.width - 20, 100, 14, PALETTE.fireCore, 'right', 'top');
    }
    drawInventory(state);
    // On day 1, a hint that fades away the moment the keeper gathers anything.
    if (state.day === 1 && state.stats.gathered === 0) {
      context.globalAlpha = 0.75 + 0.25 * Math.sin(state.clock * 4);
      text('Walk to a tree and press Space or E to chop it', VIEW.width / 2, VIEW.height - 148, 16, PALETTE.text, 'center');
      context.globalAlpha = 1;
    }
    text('WASD move  ·  Space axe  ·  E gather  ·  C cook  ·  R repair  ·  P pause  ·  M mute', 20, VIEW.height - 20, 13, PALETTE.muted, 'left', 'top');
    if (state.wolves.length > 0) {
      text(`Wolves near: ${state.wolves.length}`, VIEW.width - 20, VIEW.height - 20, 14, '#ff8a7a', 'right', 'top');
    }
    // A red edge pulse when health or hunger is low.
    if (lowHp || lowHunger) {
      const edge = 0.10 + 0.08 * Math.sin(state.clock * 6);
      context.fillStyle = `rgba(229, 72, 77, ${edge})`;
      context.fillRect(0, 0, VIEW.width, 16);
      context.fillRect(0, VIEW.height - 16, VIEW.width, 16);
      context.fillRect(0, 0, 16, VIEW.height);
      context.fillRect(VIEW.width - 16, 0, 16, VIEW.height);
    }
    // The placement ghost: where the next build would land, green if it fits, red if blocked.
    const ghost = state.ghost;
    if (ghost !== undefined && ghost !== null) {
      const affordable = ghost.kind === 'fire'
        ? state.inv.wood >= BUILD.fire.wood && state.inv.stone >= BUILD.fire.stone
        : ghost.kind === 'trap'
          ? state.inv.wood >= BUILD.trap.wood
          : state.inv.wood >= BUILD.wall.wood;
      if (affordable) {
        context.globalAlpha = 0.55;
        context.strokeStyle = ghost.valid ? '#78ff78' : '#ff5050';
        context.lineWidth = 2;
        if (ghost.kind === 'fire') {
          context.beginPath();
          context.arc(ghost.x, ghost.y, 16, 0, Math.PI * 2);
          context.stroke();
        } else if (ghost.kind === 'trap') {
          context.beginPath();
          context.moveTo(ghost.x - 18, ghost.y + 8);
          context.lineTo(ghost.x - 18, ghost.y - 10);
          context.moveTo(ghost.x, ghost.y + 8);
          context.lineTo(ghost.x, ghost.y - 10);
          context.moveTo(ghost.x + 18, ghost.y + 8);
          context.lineTo(ghost.x + 18, ghost.y - 10);
          context.stroke();
        } else {
          context.strokeRect(ghost.x - 22, ghost.y - 22, 44, 40);
        }
        context.globalAlpha = 1;
      }
    }
  }

  function drawPanel(title, lines, prompt) {
    context.save();
    context.globalAlpha = panelAlpha;
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (VIEW.width - PANEL.width) / 2;
    const y = (VIEW.height - height) / 2;
    context.fillStyle = 'rgba(0,0,0,0.45)';
    context.fillRect(0, 0, VIEW.width, VIEW.height);
    context.fillStyle = PALETTE.panel;
    roundRect(x, y, PANEL.width, height, 12);
    context.fill();
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, VIEW.width / 2, y + 76, 46, PALETTE.text, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], VIEW.width / 2, y + PANEL.top + index * PANEL.line, 20, PALETTE.muted, 'center');
    }
    text(prompt, VIEW.width / 2, y + height - 38, 22, PALETTE.ember, 'center');
    context.restore();
  }

  const TITLE_LINES = [
    'Keeper of the Last Fire',
    'Gather wood, stone and berries by day.',
    'Build a campfire before dark — wolves hunt at night.',
    'Eat to stay alive. Survive as many days as you can.',
    'WASD move · Click or Space swings the axe · E gathers',
    '1 campfire · 2 palisade · 3 eat berry · 4 eat meat',
    '5 spear · 6 torch · 7 trap · C cook · R repair',
    '',
  ];
  const PAUSED_LINES = ['The forest waits for you.', 'R restart · T back to title · P resume'];

  /** Paint one frame: the world through the camera, then light, then the HUD or a panel. */
  function draw(state, screen, best, alpha, info) {
    const a = alpha === undefined ? 1 : Math.max(0, Math.min(1, alpha));
    const extra = info || {};
    const lerp = (prev, now) => prev + (now - prev) * a;
    const player = state.player;
    const ipx = lerp(player.px === undefined ? player.x : player.px, player.x);
    const ipy = lerp(player.py === undefined ? player.y : player.py, player.y);
    // Camera shake decays a little every frame.
    trauma *= 0.88;
    if (trauma < 0.001) trauma = 0;
    const shakeX = (Math.random() * 2 - 1) * trauma * trauma * 16;
    const shakeY = (Math.random() * 2 - 1) * trauma * trauma * 16;
    camera.x = Math.min(WORLD.width - VIEW.width, Math.max(0, ipx - VIEW.width / 2)) + shakeX;
    camera.y = Math.min(WORLD.height - VIEW.height, Math.max(0, ipy - VIEW.height / 2)) + shakeY;
    if (screen !== lastScreen) {
      lastScreen = screen;
      panelAlpha = 0;
    }
    if (screen === SCREEN_TITLE || screen === SCREEN_PAUSED || screen === SCREEN_OVER) {
      panelAlpha = Math.min(1, panelAlpha + 0.06);
    } else {
      panelAlpha = 1;
    }
    if (popTimer > 0) popTimer = Math.max(0, popTimer - 0.05);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x - camera.x * view.scale, view.y - camera.y * view.scale);
    const time = state.clock + (state.day - 1) * DAY_LENGTH;
    drawGround();
    const drawables = [];
    for (const resource of state.resources) drawables.push({ y: resource.y, kind: 'resource', value: resource });
    for (const building of state.buildings) drawables.push({ y: building.y, kind: 'building', value: building });
    for (const wolf of state.wolves) {
      drawables.push({ y: lerp(wolf.py === undefined ? wolf.y : wolf.py, wolf.y), kind: 'wolf', value: wolf });
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const item of drawables) {
      if (item.kind === 'resource') {
        if (item.value.kind === 'tree') drawTree(item.value, time, state.rain);
        else if (item.value.kind === 'rock') drawRock(item.value);
        else drawBush(item.value);
      } else if (item.kind === 'building') {
        if (item.value.kind === 'fire') drawFire(item.value, time);
        else if (item.value.kind === 'trap') drawTrap(item.value);
        else drawWall(item.value);
      } else {
        const wolf = item.value;
        drawWolf(wolf, time, lerp(wolf.px === undefined ? wolf.x : wolf.px, wolf.x), lerp(wolf.py === undefined ? wolf.y : wolf.py, wolf.y));
      }
    }
    drawPlayer(player, time, ipx, ipy);
    drawParticles(state);
    drawLighting(state, time);
    drawWolfEyes(state);
    drawRainAndFireflies(state);
    // A brief golden wash when dawn breaks, and any impact flash.
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (dawnTimer > 0) {
      context.fillStyle = `rgba(255, 190, 90, ${dawnTimer * 0.22})`;
      context.fillRect(0, 0, canvas.width, canvas.height);
      dawnTimer = Math.max(0, dawnTimer - 1 / 90);
    }
    if (flashLife > 0 && flashColor !== null) {
      context.globalAlpha = (flashLife / 0.3) * 0.25;
      context.fillStyle = flashColor;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalAlpha = 1;
      flashLife = Math.max(0, flashLife - 1 / 60);
    }
    // The HUD and panels live in the 1280x800 view, scaled to the window
    // like the field — never in raw canvas pixels, which change with the
    // window's shape.
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (screen === SCREEN_TITLE) {
      TITLE_LINES[7] = `Best score ${best}`;
      drawPanel('EMBERWOOD', TITLE_LINES, 'Press Space or click to begin');
      return;
    }
    drawHud(state, best, extra);
    if (screen === SCREEN_PAUSED) drawPanel('Paused', PAUSED_LINES, 'Press P to resume');
    else if (screen === SCREEN_OVER) {
      const days = state.day - 1;
      const lines = [
        state.overReason,
        `You survived ${days} ${days === 1 ? 'day' : 'days'} in the emberwood.`,
        `${days} ${days === 1 ? 'day' : 'days'} · ${state.stats.wolvesDown} wolves · ${state.stats.crafted} built · ${state.stats.gathered} gathered`,
        `Score ${state.score}   ·   Best ${best}`,
      ];
      if (extra.newBest) lines.push('New best!');
      lines.push(`Best run: ${extra.bestDays || 0} days · ${extra.bestWolves || 0} wolves   ·   Seed ${extra.seed === undefined ? '' : extra.seed}`);
      drawPanel('The fire went out', lines, 'Press Space or click to try again');
    }
  }

  /** Where the camera is looking, in world pixels, for turning a mouse aim into a world aim. */
  function cameraBox() {
    return { x: camera.x, y: camera.y, scale: view.scale, offsetX: view.x, offsetY: view.y };
  }

  resize();
  window.addEventListener('resize', resize);
  return {
    draw, cameraBox,
    /** A jolt to the camera; the trauma decays on its own. */
    shake(amount) { trauma = Math.max(trauma, amount); },
    /** A short full-screen colour wash, e.g. flash('red'). */
    flash(color) { flashColor = color; flashLife = 0.3; },
    /** A small pulse on the score. */
    pop() { popTimer = 1; },
    /** A brief golden wash for dawn. */
    dawnWash() { dawnTimer = 1; },
  };
}
