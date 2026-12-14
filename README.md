[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ruofanliu2027-cyber/makefun-tactics-game/rank.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ruofanliu2027-cyber/makefun-tactics-game/reward.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)

# Ashen Banner — a turn-based tactics campaign

Lead a five-soldier company against the ash-clan across four hand-built grid
battlefields: a raided village, a pinewood ambush, a river crossing held by
hexers, and the burned keep of Vorgath the Ashen.

## Features

- **Five player classes** with distinct movement, ranges and abilities:
  Knight (armoured anchor), Lancer (6 move, Charge bonus), Archer (range 2–3),
  Pyromancer (splash damage), Cleric (heals instead of attacking).
- **Five enemy classes** driven by a scoring AI that weighs damage, kills,
  finishing the wounded, killing your medic, counterattack risk, splash value
  and defensive terrain before it moves.
- **Terrain that matters**: pinewood, high ground, keeps and villages grant
  defence, dodge and per-turn healing; rivers and crags block movement;
  bridges are chokepoints.
- **Full tactics loop**: Dijkstra movement with path preview, damage/hit/
  counterattack forecasts before you commit, counterattacks, critical hits,
  undo-a-move, enemy threat-range overlay (X), battle log, win/lose and a
  campaign that carries wounded survivors between chapters.
- **Presentation**: hand-drawn canvas units and terrain, movement/attack
  animations, particles, floating damage numbers, title/help/victory screens,
  and synthesized WebAudio sound (no assets, no network).
- **Controls**: mouse, or keyboard only (arrows/WASD + Enter, Tab cycles
  soldiers, E ends turn, H help, M mute, R restart).

## Run it

Serve the folder and open the game, or just open `game/index.html` in Chrome:

```sh
node serve.ts          # http://localhost:8080
```

`main.ts` (Node 22) packages the entry: it copies `game/` and `screenshots/`
to the output directory and writes `dossier.json` with the vendored make.fun
library. Locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

Screenshots in `screenshots/` are real renders of the game staged through its
`?shot=battle|ambush|river|throne` scenes (see `shots.json`).

## License

MIT — see `LICENSE`. All design, code, art and names are original.
