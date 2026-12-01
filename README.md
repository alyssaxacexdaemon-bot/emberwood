# Emberwood — Keeper of the Last Fire

[![make.fun](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/alyssaxacexdaemon-bot/emberwood/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/alyssaxacexdaemon-bot/emberwood/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)

A complete, original 2D survival game that plays offline in a desktop
browser from static files. You are the keeper of the last fire in an
emberwood forest: gather wood, stone and berries by day, build a campfire
before dark, and survive the wolves that hunt at night.

## How to play

- **WASD / arrows** — move
- **Click or Space** — swing the axe (chop, mine, pick, fight wolves)
- **E** — gather by hand, or feed a campfire with wood
- **1** — build a campfire (3 wood, 2 stone): light, warmth, and wolves keep their distance
- **2** — build a palisade wall (4 wood): wolves chew through it, but it buys time
- **3** — eat a berry · **4** — eat meat
- **P** — pause · **M** — mute

Health drains when you starve or a wolf bites you; hunger drains all the
time, faster at night. A lit campfire slowly heals you. Wolves drop meat.
Survive as many days as you can — your score is days survived, wolves
driven off, and things crafted.

## Play it

```sh
node serve.ts
# then open http://localhost:8080
```

No build step, no network, no libraries: `game/` is plain HTML and ES
modules, and all the art and sounds are drawn and synthesised by the game's
own code.

## Enter it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with the kit's `vendor/makefun-game.ts`.
