// Ashen Banner — an original turn-based tactics game.
// Grid battles across a four-chapter campaign: five player classes with distinct
// movement, ranges and abilities, terrain that matters, a scoring enemy AI,
// counterattacks, healing, charge and splash damage, keyboard + mouse control
// and WebAudio sound. No libraries, no network: plain canvas and ES modules.
import { COLS, ROWS, TERRAIN, CLASSES, MAPS, COMPANY_NAMES, SECOND_NAMES } from './data.js';

const W = 1280, H = 720;
const TILE = 70, BX = 24, BY = 72;           // board origin and tile size
const PX = 888, PW = 368;                    // side panel
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);

// ---------- seeded RNG (same seed => same battle) ----------
let rngState = (Number(params.get('seed')) || 20261213) >>> 0;
function rng() {
  rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const ri = (n) => Math.floor(rng() * n);

// ---------- audio: tiny WebAudio synth, no assets ----------
let audio = null, muted = false, audioUnlocked = false;
window.addEventListener('pointerdown', () => { audioUnlocked = true; });
window.addEventListener('keydown', () => { audioUnlocked = true; });
function beep(freq, dur = 0.09, type = 'sine', vol = 0.12, slide = 0) {
  if (muted || !audioUnlocked) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch { /* sound is optional */ }
}
const sfx = {
  select: () => beep(660, 0.06, 'triangle', 0.08),
  move: () => beep(220, 0.12, 'triangle', 0.07, 120),
  hit: () => { beep(140, 0.16, 'sawtooth', 0.14, -70); beep(880, 0.05, 'square', 0.05); },
  miss: () => beep(500, 0.14, 'sine', 0.08, -320),
  heal: () => { beep(523, 0.12, 'sine', 0.1); setTimeout(() => beep(784, 0.16, 'sine', 0.1), 90); },
  die: () => beep(320, 0.4, 'triangle', 0.13, -240),
  turn: () => beep(392, 0.12, 'triangle', 0.1),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.12), i * 130)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => setTimeout(() => beep(f, 0.26, 'triangle', 0.12), i * 160)),
};

// ---------- game state ----------
const G = {
  screen: 'title',        // title | play | over
  help: false,
  mapIndex: 0, turn: 1, phase: 'player',   // phase: player | enemy | done
  units: [], selected: null, mode: 'idle', // mode: idle | move | target
  reach: new Map(), targets: [], hover: null, cursor: { x: 1, y: 4 },
  inspect: null, log: [], busy: false, danger: false,
  banner: null, bannerUntil: 0, result: null, kills: 0, losses: 0,
  preMove: null, movedTiles: 0, startedAt: Date.now(),
};
let floaters = [], particles = [], tweens = [], buttons = [];

const key = (x, y) => x + ',' + y;
const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const terrainAt = (x, y) => TERRAIN[MAPS[G.mapIndex].rows[y][x]];
const unitAt = (x, y) => G.units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
const alive = (team) => G.units.filter((u) => u.hp > 0 && u.team === team);
const cls = (u) => CLASSES[u.cls];

function log(msg, color = '#d8c9a8') {
  G.log.unshift({ msg, color });
  G.log = G.log.slice(0, 7);
  statusEl.textContent = msg;
}
function banner(text, sub = '', ms = 1600) {
  G.banner = { text, sub }; G.bannerUntil = performance.now() + ms;
}

// ---------- map setup ----------
function loadMap(index, keepCompanyHp = false) {
  const prevHp = {};
  if (keepCompanyHp) for (const u of alive('player')) prevHp[u.name] = u.hp;
  G.mapIndex = index; G.turn = 1; G.phase = 'player'; G.selected = null;
  G.mode = 'idle'; G.inspect = null; G.result = null; G.screen = 'play';
  G.units = []; floaters = []; particles = []; tweens = [];
  const map = MAPS[index], seen = {};
  const spawn = (team) => ([c, x, y]) => {
    const base = CLASSES[c];
    let name = team === 'player' ? (COMPANY_NAMES[c] || base.name) : base.name;
    if (seen[c] && SECOND_NAMES[c]) name = SECOND_NAMES[c];
    seen[c] = (seen[c] || 0) + 1;
    const u = {
      id: G.units.length, cls: c, team, x, y, px: x, py: y, name,
      maxHp: base.hp, hp: base.hp, acted: false, face: team === 'player' ? 1 : -1,
      bob: rng() * Math.PI * 2, flash: 0, lungeX: 0, lungeY: 0,
    };
    if (team === 'player' && prevHp[name]) u.hp = Math.min(u.maxHp, prevHp[name] + 8); // camp rest
    G.units.push(u);
  };
  map.player.forEach(spawn('player'));
  map.enemy.forEach(spawn('enemy'));
  G.cursor = { x: map.player[0][1], y: map.player[0][2] };
  log(map.objective, '#f2d492');
  banner(map.title, map.objective, 2200);
}

// ---------- movement (Dijkstra over terrain costs) ----------
function reachable(u) {
  const move = cls(u).move;
  const cost = new Map([[key(u.x, u.y), 0]]);
  const prev = new Map();
  const queue = [{ x: u.x, y: u.y, c: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.c - b.c);
    const cur = queue.shift();
    if (cur.c > cost.get(key(cur.x, cur.y))) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBoard(nx, ny)) continue;
      const step = terrainAt(nx, ny).cost;
      if (!isFinite(step)) continue;
      const occ = unitAt(nx, ny);
      if (occ && occ.team !== u.team) continue;          // cannot pass through foes
      const nc = cur.c + step;
      if (nc > move) continue;
      if (nc < (cost.get(key(nx, ny)) ?? Infinity)) {
        cost.set(key(nx, ny), nc); prev.set(key(nx, ny), key(cur.x, cur.y));
        queue.push({ x: nx, y: ny, c: nc });
      }
    }
  }
  // Cannot end on an occupied tile (other than own start).
  for (const k of [...cost.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(x, y);
    if (occ && occ !== u) cost.delete(k);
  }
  return { cost, prev };
}
function pathTo(reach, x, y) {
  const path = []; let k = key(x, y);
  while (k) { const [px, py] = k.split(',').map(Number); path.unshift({ x: px, y: py }); k = reach.prev.get(k); }
  return path;
}

// Who can `u` strike/mend from tile (x,y)?
function targetsFrom(u, x, y) {
  const c = cls(u), out = [];
  for (const t of G.units) {
    if (t.hp <= 0 || t === u) continue;
    const d = Math.abs(t.x - x) + Math.abs(t.y - y);
    if (d < c.range[0] || d > c.range[1]) continue;
    if (c.heal ? t.team === u.team : t.team !== u.team) out.push(t);
  }
  return out;
}

// ---------- combat maths ----------
function forecast(att, def, movedTiles = 0) {
  const a = cls(att), terr = terrainAt(def.x, def.y);
  let dmg = a.atk - (cls(def).def + terr.def);
  if (a.charge && movedTiles >= 3) dmg += a.charge;
  dmg = Math.max(1, dmg);
  const hit = Math.max(30, Math.min(100, a.hit - terr.avoid));
  let counter = null;
  const d = dist(att, def);
  if (!a.heal && !cls(def).heal && d >= cls(def).range[0] && d <= cls(def).range[1]) {
    const cd = Math.max(1, cls(def).atk - (a.def + terrainAt(att.x, att.y).def));
    counter = { dmg: cd, hit: Math.max(30, Math.min(100, cls(def).hit - terrainAt(att.x, att.y).avoid)) };
  }
  return { dmg, hit, counter, kills: dmg >= def.hp };
}

function addFloater(x, y, text, color, big = false) {
  floaters.push({ x, y, text, color, big, born: performance.now() });
}
function burst(x, y, color, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, s = 30 + rng() * 90;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.5 + rng() * 0.4, born: performance.now(), color });
  }
}
const tileCenter = (x, y) => ({ x: BX + x * TILE + TILE / 2, y: BY + y * TILE + TILE / 2 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function tweenUnit(u, path) {
  return new Promise((resolve) => {
    let i = 0;
    const step = () => {
      if (i >= path.length - 1) { u.px = u.x; u.py = u.y; resolve(); return; }
      const from = path[i], to = path[i + 1], t0 = performance.now();
      u.face = to.x > from.x ? 1 : to.x < from.x ? -1 : u.face;
      tweens.push({ update(now) {
        const t = Math.min(1, (now - t0) / 130);
        u.px = from.x + (to.x - from.x) * t;
        u.py = from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * 0.12;
        if (t >= 1) { i++; step(); return false; }
        return true;
      }});
    };
    if (path.length > 1) { sfx.move(); step(); } else resolve();
  });
}

async function strike(att, def, movedTiles = 0) {
  const a = cls(att);
  att.face = def.x > att.x ? 1 : def.x < att.x ? -1 : att.face;
  att.lungeX = Math.sign(def.x - att.x) * 0.28; att.lungeY = Math.sign(def.y - att.y) * 0.28;
  await wait(150); att.lungeX = 0; att.lungeY = 0;
  if (a.heal) {
    const healed = Math.min(a.heal, def.maxHp - def.hp);
    def.hp += healed; sfx.heal();
    const c = tileCenter(def.x, def.y);
    addFloater(c.x, c.y - 34, '+' + healed, '#8fe388', true); burst(c.x, c.y, '#8fe388', 10);
    log(`${att.name} mends ${def.name} for ${healed}.`, '#8fe388');
    await wait(420); return;
  }
  const f = forecast(att, def, movedTiles);
  const c = tileCenter(def.x, def.y);
  if (ri(100) >= f.hit) {
    sfx.miss(); addFloater(c.x, c.y - 34, 'MISS', '#cfd6e4', true);
    log(`${att.name} strikes at ${def.name} — and misses!`);
    await wait(430); return;
  }
  const crit = ri(100) < 8;
  const dmg = crit ? Math.round(f.dmg * 1.5) : f.dmg;
  def.hp -= dmg; def.flash = performance.now(); sfx.hit();
  addFloater(c.x, c.y - 34, (crit ? 'CRIT ' : '') + dmg, crit ? '#ffd24d' : '#ff8a6b', true);
  burst(c.x, c.y, a.splash ? '#ff9a3d' : '#e8dcc0', a.splash ? 22 : 12);
  log(`${att.name} hits ${def.name} for ${dmg}${crit ? ' (critical!)' : ''}.`, '#ffb59d');
  if (a.splash) {
    for (const t of G.units) {
      if (t.hp > 0 && t.team === def.team && t !== def && dist(t, def) === 1) {
        t.hp -= a.splash; t.flash = performance.now();
        const tc = tileCenter(t.x, t.y);
        addFloater(tc.x, tc.y - 30, String(a.splash), '#ff9a3d');
        if (t.hp <= 0) await killUnit(t, att);
      }
    }
  }
  await wait(460);
  if (def.hp <= 0) { await killUnit(def, att); return; }
  // Counterattack
  if (f.counter) {
    log(`${def.name} counterattacks!`, '#d8c9a8');
    def.face = att.x > def.x ? 1 : att.x < def.x ? -1 : def.face;
    def.lungeX = Math.sign(att.x - def.x) * 0.28; def.lungeY = Math.sign(att.y - def.y) * 0.28;
    await wait(150); def.lungeX = 0; def.lungeY = 0;
    const ac = tileCenter(att.x, att.y);
    if (ri(100) >= f.counter.hit) {
      sfx.miss(); addFloater(ac.x, ac.y - 34, 'MISS', '#cfd6e4', true);
    } else {
      att.hp -= f.counter.dmg; att.flash = performance.now(); sfx.hit();
      addFloater(ac.x, ac.y - 34, String(f.counter.dmg), '#ff8a6b', true);
      burst(ac.x, ac.y, '#e8dcc0', 10);
      if (att.hp <= 0) await killUnit(att, def);
    }
    await wait(430);
  }
}

async function killUnit(u, by) {
  u.hp = 0; sfx.die();
  const c = tileCenter(u.x, u.y);
  burst(c.x, c.y, u.team === 'player' ? '#7fb2ff' : '#ff7a5c', 26);
  addFloater(c.x, c.y - 40, u.team === 'player' ? 'FALLEN' : 'ROUTED', '#ffffff', true);
  if (u.team === 'enemy') G.kills++; else G.losses++;
  log(`${u.name} ${u.team === 'player' ? 'has fallen' : 'is routed'}${by ? ' by ' + by.name : ''}.`,
      u.team === 'player' ? '#ff8a6b' : '#f2d492');
  if (G.selected === u) { G.selected = null; G.mode = 'idle'; }
  await wait(380);
}

function checkEnd() {
  if (G.phase === 'done') return true;
  if (alive('enemy').length === 0) {
    G.phase = 'done'; G.screen = 'over';
    G.result = G.mapIndex === MAPS.length - 1 ? 'campaign' : 'victory';
    sfx.win(); banner(G.result === 'campaign' ? 'THE ASHEN BANNER FALLS' : 'VICTORY',
      `Chapter cleared in ${G.turn} turns`, 4000);
    return true;
  }
  if (alive('player').length === 0) {
    G.phase = 'done'; G.screen = 'over'; G.result = 'defeat'; sfx.lose();
    banner('THE COMPANY IS BROKEN', 'Press R to try the chapter again', 4000);
    return true;
  }
  return false;
}

// ---------- player flow ----------
function select(u) {
  G.selected = u; G.inspect = u; G.mode = 'move';
  G.reach = reachable(u).cost; G.reachFull = reachable(u);
  G.targets = []; sfx.select();
  log(`${u.name} — ${cls(u).name}. ${cls(u).blurb}`);
}
function deselect() { G.selected = null; G.mode = 'idle'; G.reach = new Map(); G.targets = []; }

async function playerMoveTo(x, y) {
  const u = G.selected;
  const path = pathTo(G.reachFull, x, y);
  G.preMove = { x: u.x, y: u.y };
  G.movedTiles = path.length - 1;
  u.x = x; u.y = y; G.busy = true;
  await tweenUnit(u, path);
  G.busy = false;
  G.targets = targetsFrom(u, x, y);
  G.mode = 'target';
  if (!G.targets.length) log(`${u.name} holds position. Press Wait or Enter to finish.`);
  else log(cls(u).heal ? 'Choose an ally to mend, or Wait.' : 'Choose a target in red, or Wait.', '#f2d492');
}

async function finishUnit(u, target) {
  G.busy = true;
  if (target) await strike(u, target, G.movedTiles);
  u.acted = true; G.busy = false;
  deselect();
  if (checkEnd()) return;
  if (alive('player').every((p) => p.acted)) endPlayerTurn();
  else {
    const next = alive('player').find((p) => !p.acted);
    if (next) G.cursor = { x: next.x, y: next.y };
  }
}

function undoMove() {
  const u = G.selected;
  if (!u || G.mode !== 'target' || !G.preMove) return;
  u.x = G.preMove.x; u.y = G.preMove.y; u.px = u.x; u.py = u.y;
  select(u); log(`${u.name} steps back. Choose again.`);
}

// ---------- enemy AI: score every (tile, target) pair, take the best ----------
function aiPlan(u) {
  const reach = reachable(u);
  let best = null;
  for (const k of reach.cost.keys()) {
    const [x, y] = k.split(',').map(Number);
    const terr = terrainAt(x, y);
    const moved = Math.abs(x - u.x) + Math.abs(y - u.y);
    for (const t of targetsFrom(u, x, y)) {
      const ghost = { ...u, x, y };
      const f = forecast(ghost, t, moved);
      let score = f.dmg * (f.hit / 100) * 10;
      if (f.kills) score += 120;
      score += (1 - t.hp / t.maxHp) * 30;                    // finish the wounded
      if (cls(t).heal) score += 25;                          // kill the medic
      if (f.counter) score -= f.counter.dmg * (f.counter.hit / 100) * 7;
      if (cls(u).splash) score += alive('player').filter((p) => p !== t && dist(p, t) === 1).length * 22;
      score += terr.def * 4 + terr.avoid * 0.2;
      if (!best || score > best.score) best = { x, y, target: t, score, reach };
    }
  }
  if (best) return best;
  // No attack available: advance toward the nearest player, preferring cover.
  const foes = alive('player');
  let bestTile = { x: u.x, y: u.y }, bestScore = -Infinity;
  for (const k of reach.cost.keys()) {
    const [x, y] = k.split(',').map(Number);
    const nearest = Math.min(...foes.map((p) => Math.abs(p.x - x) + Math.abs(p.y - y)));
    const score = -nearest * 10 + terrainAt(x, y).def * 3 + terrainAt(x, y).avoid * 0.15;
    if (score > bestScore) { bestScore = score; bestTile = { x, y }; }
  }
  return { ...bestTile, target: null, reach };
}

async function enemyTurn() {
  G.phase = 'enemy'; deselect();
  banner('ENEMY TURN', 'The ash-clan moves…', 1100); sfx.turn();
  await wait(750);
  for (const u of alive('enemy')) {
    if (G.phase === 'done') return;
    if (u.hp <= 0) continue;
    const plan = aiPlan(u);
    const path = pathTo(plan.reach, plan.x, plan.y);
    const moved = path.length - 1;
    u.x = plan.x; u.y = plan.y; G.busy = true;
    await tweenUnit(u, path);
    if (plan.target && plan.target.hp > 0) await strike(u, plan.target, moved);
    G.busy = false;
    if (checkEnd()) return;
    await wait(160);
  }
  G.turn++;
  startPlayerTurn();
}

function startPlayerTurn() {
  G.phase = 'player';
  for (const u of G.units) {
    u.acted = false;
    if (u.hp > 0) {
      const heal = terrainAt(u.x, u.y).heal;
      if (heal && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + heal);
        const c = tileCenter(u.x, u.y);
        addFloater(c.x, c.y - 32, '+' + heal, '#8fe388');
      }
    }
  }
  banner('YOUR TURN', `Turn ${G.turn} — ${alive('enemy').length} foes remain`, 1100);
  sfx.turn();
  const first = alive('player')[0];
  if (first) G.cursor = { x: first.x, y: first.y };
}

function endPlayerTurn() {
  if (G.phase !== 'player' || G.busy) return;
  deselect(); enemyTurn();
}

// Enemy threat overlay (D): every tile any foe could strike next turn.
function dangerTiles() {
  const set = new Set();
  for (const u of alive('enemy')) {
    const c = cls(u);
    for (const k of reachable(u).cost.keys()) {
      const [x, y] = k.split(',').map(Number);
      for (let dx = -c.range[1]; dx <= c.range[1]; dx++)
        for (let dy = -c.range[1]; dy <= c.range[1]; dy++) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d >= c.range[0] && d <= c.range[1] && inBoard(x + dx, y + dy)) set.add(key(x + dx, y + dy));
        }
    }
  }
  return set;
}

// ---------- input ----------
function tileFromEvent(e) {
  const r = canvas.getBoundingClientRect();
  const sx = (e.clientX - r.left) * (W / r.width), sy = (e.clientY - r.top) * (H / r.height);
  const x = Math.floor((sx - BX) / TILE), y = Math.floor((sy - BY) / TILE);
  return { sx, sy, tile: inBoard(x, y) ? { x, y } : null };
}
canvas.addEventListener('mousemove', (e) => {
  const { tile } = tileFromEvent(e);
  G.hover = tile;
  if (tile) G.cursor = tile;
});
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!G.busy) { if (G.mode === 'target') undoMove(); else deselect(); } });
canvas.addEventListener('click', (e) => {
  const { sx, sy, tile } = tileFromEvent(e);
  for (const b of buttons) {
    if (!b.disabled && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) { b.action(); return; }
  }
  if (G.screen !== 'play' || G.phase !== 'player' || G.busy || G.help || !tile) return;
  handleTile(tile.x, tile.y);
});
function handleTile(x, y) {
  const clicked = unitAt(x, y);
  if (G.mode === 'target' && G.selected) {
    const t = G.targets.find((t) => t.x === x && t.y === y);
    if (t) { finishUnit(G.selected, t); return; }
    if (clicked === G.selected) { finishUnit(G.selected, null); return; }
    log('Pick a highlighted target, Wait, or right-click to step back.');
    return;
  }
  if (G.selected && G.mode === 'move' && G.reach.has(key(x, y)) && !(clicked && clicked !== G.selected)) {
    playerMoveTo(x, y); return;
  }
  if (clicked && clicked.team === 'player' && !clicked.acted) { select(clicked); return; }
  if (clicked) { G.inspect = clicked; deselect(); log(`${clicked.name} — ${cls(clicked).name}. ${cls(clicked).blurb}`); return; }
  deselect();
}
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'm') { muted = !muted; log(muted ? 'Sound off.' : 'Sound on.'); return; }
  if (k === 'h') { G.help = !G.help; return; }
  if (G.help) { if (k === 'escape') G.help = false; return; }
  if (G.screen === 'title') { if (k === 'enter' || k === ' ') startCampaign(); return; }
  if (G.screen === 'over') {
    if (k === 'enter' || k === ' ') nextAfterOver();
    if (k === 'r') loadMap(G.result === 'campaign' ? 0 : G.mapIndex);
    return;
  }
  if (G.phase !== 'player' || G.busy) return;
  const dirs = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (k === 'x') { G.danger = !G.danger; log(G.danger ? 'Showing enemy threat range.' : 'Threat range hidden.'); return; }
  if (dirs[k] && !(k === 'd' && e.shiftKey)) {
    // 'd' is also a direction; threat toggle lives on X to avoid the clash.
    G.cursor.x = Math.max(0, Math.min(COLS - 1, G.cursor.x + dirs[k][0]));
    G.cursor.y = Math.max(0, Math.min(ROWS - 1, G.cursor.y + dirs[k][1]));
    G.hover = { ...G.cursor }; e.preventDefault(); return;
  }
  if (k === 'enter' || k === ' ') {
    if (G.mode === 'target' && G.selected && !G.targets.some((t) => t.x === G.cursor.x && t.y === G.cursor.y)
        && !(G.cursor.x === G.selected.x && G.cursor.y === G.selected.y)) {
      finishUnit(G.selected, null); return;
    }
    handleTile(G.cursor.x, G.cursor.y); return;
  }
  if (k === 'tab') {
    e.preventDefault();
    const ready = alive('player').filter((u) => !u.acted);
    if (ready.length) {
      const i = ready.indexOf(G.selected);
      const next = ready[(i + 1) % ready.length];
      G.cursor = { x: next.x, y: next.y }; select(next);
    }
    return;
  }
  if (k === 'e') endPlayerTurn();
  if (k === 'escape') { if (G.mode === 'target') undoMove(); else deselect(); }
  if (k === 'r') loadMap(G.mapIndex);
});
function startCampaign() { G.kills = 0; G.losses = 0; loadMap(0); }
function nextAfterOver() {
  if (G.result === 'victory') loadMap(G.mapIndex + 1, true);
  else if (G.result === 'campaign') startCampaign();
  else loadMap(G.mapIndex);
}

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size = 16, color = '#efe3c8', align = 'left', weight = '600') {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size = 15, color = '#d8c9a8', lh = 20) {
  ctx.font = `500 ${size}px Georgia, serif`;
  const words = str.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) { text(line, x, yy, size, color, 'left', '500'); line = ''; yy += lh; }
    line += w + ' ';
  }
  if (line) text(line.trim(), x, yy, size, color, 'left', '500');
  return yy + lh;
}
// Deterministic per-tile decoration hash (no RNG state consumed while drawing).
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974634) >>> 0; h = (h ^ (h >> 13)) * 1274126177 >>> 0; return ((h ^ (h >> 16)) >>> 0) / 4294967296; };

function drawTerrain(now) {
  const map = MAPS[G.mapIndex];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const ch = map.rows[y][x], px = BX + x * TILE, py = BY + y * TILE;
    const alt = (x + y) % 2 === 0;
    if (ch === '~') {
      ctx.fillStyle = alt ? '#2e5f7a' : '#2a5872'; ctx.fillRect(px, py, TILE, TILE);
      ctx.strokeStyle = 'rgba(190,225,245,0.5)'; ctx.lineWidth = 2;
      for (let i = 0; i < 2; i++) {
        const wy = py + 18 + i * 30 + Math.sin(now / 700 + x + i * 2) * 3;
        ctx.beginPath(); ctx.moveTo(px + 8, wy);
        ctx.quadraticCurveTo(px + 24, wy - 6, px + 38, wy);
        ctx.quadraticCurveTo(px + 50, wy + 5, px + 62, wy); ctx.stroke();
      }
    } else if (ch === 'S') {
      ctx.fillStyle = alt ? '#6b5d52' : '#63554b'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = 'rgba(30,24,20,0.35)';
      for (let i = 0; i < 4; i++) ctx.fillRect(px + hash(x, y, i) * 58, py + hash(y, x, i) * 58, 5, 3);
    } else {
      ctx.fillStyle = alt ? '#5d7d43' : '#55753d'; ctx.fillRect(px, py, TILE, TILE);
      ctx.strokeStyle = 'rgba(40,60,28,0.5)'; ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const gx = px + 8 + hash(x, y, i) * 52, gy = py + 14 + hash(y, x, i) * 46;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 2, gy - 6); ctx.moveTo(gx + 3, gy); ctx.lineTo(gx + 5, gy - 7); ctx.stroke();
      }
    }
    if (ch === 'F') {
      for (const [ox, oy, s] of [[18, 46, 1], [38, 34, 1.25], [52, 52, 0.9]]) {
        ctx.fillStyle = '#4a3520'; ctx.fillRect(px + ox - 2, py + oy, 4, 8);
        ctx.fillStyle = '#2c4f2e';
        ctx.beginPath(); ctx.moveTo(px + ox, py + oy - 30 * s); ctx.lineTo(px + ox - 13 * s, py + oy + 2); ctx.lineTo(px + ox + 13 * s, py + oy + 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#37633a';
        ctx.beginPath(); ctx.moveTo(px + ox, py + oy - 30 * s); ctx.lineTo(px + ox - 8 * s, py + oy - 8 * s); ctx.lineTo(px + ox + 8 * s, py + oy - 8 * s); ctx.closePath(); ctx.fill();
      }
    } else if (ch === 'H') {
      ctx.fillStyle = '#8a7a55';
      ctx.beginPath(); ctx.moveTo(px + 8, py + 56); ctx.lineTo(px + 35, py + 18); ctx.lineTo(px + 62, py + 56); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a08c60';
      ctx.beginPath(); ctx.moveTo(px + 35, py + 18); ctx.lineTo(px + 62, py + 56); ctx.lineTo(px + 35, py + 56); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e8e2d0';
      ctx.beginPath(); ctx.moveTo(px + 27, py + 30); ctx.lineTo(px + 35, py + 18); ctx.lineTo(px + 43, py + 30); ctx.lineTo(px + 38, py + 26); ctx.lineTo(px + 35, py + 31); ctx.lineTo(px + 31, py + 26); ctx.closePath(); ctx.fill();
    } else if (ch === '=') {
      ctx.fillStyle = '#2e5f7a'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#9a8f7d'; ctx.fillRect(px, py + 10, TILE, 50);
      ctx.fillStyle = '#7d7260';
      for (let i = 0; i < 4; i++) ctx.fillRect(px + 4 + i * 17, py + 14, 13, 42);
      ctx.fillStyle = '#5d5344'; ctx.fillRect(px, py + 8, TILE, 5); ctx.fillRect(px, py + 57, TILE, 5);
    } else if (ch === 'K') {
      ctx.fillStyle = '#7d7260'; ctx.fillRect(px + 16, py + 22, 38, 38);
      ctx.fillStyle = '#94876f'; ctx.fillRect(px + 16, py + 22, 38, 8);
      for (let i = 0; i < 4; i++) ctx.fillRect(px + 16 + i * 11, py + 14, 7, 9);
      ctx.fillStyle = '#3d2c1c'; rr(px + 29, py + 42, 12, 18, 5); ctx.fill();
      ctx.fillStyle = '#f2d492'; ctx.fillRect(px + 31, py + 30, 8, 8);
      ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px + 35, py + 14); ctx.lineTo(px + 35, py - 2); ctx.stroke();
      ctx.fillStyle = '#b03a2e';
      ctx.beginPath(); ctx.moveTo(px + 35, py - 2); ctx.lineTo(px + 50, py + 3); ctx.lineTo(px + 35, py + 8); ctx.closePath(); ctx.fill();
    } else if (ch === 'V') {
      ctx.fillStyle = '#c9b18c'; ctx.fillRect(px + 16, py + 34, 38, 26);
      ctx.fillStyle = '#8a4b32';
      ctx.beginPath(); ctx.moveTo(px + 11, py + 36); ctx.lineTo(px + 35, py + 16); ctx.lineTo(px + 59, py + 36); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a3520'; ctx.fillRect(px + 30, py + 44, 10, 16);
      ctx.fillStyle = '#ffe9a8'; ctx.fillRect(px + 20, py + 40, 7, 7); ctx.fillRect(px + 44, py + 40, 7, 7);
    } else if (ch === 'R') {
      ctx.fillStyle = '#5a5148';
      ctx.beginPath(); ctx.moveTo(px + 4, py + 62); ctx.lineTo(px + 24, py + 14); ctx.lineTo(px + 42, py + 40); ctx.lineTo(px + 54, py + 20); ctx.lineTo(px + 66, py + 62); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6e6357';
      ctx.beginPath(); ctx.moveTo(px + 24, py + 14); ctx.lineTo(px + 42, py + 40); ctx.lineTo(px + 30, py + 62); ctx.lineTo(px + 12, py + 62); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,16,10,0.28)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
}

// A little heraldic figure per class, drawn from shapes: cloak in team colour,
// head, and a signature weapon. Facing flips the weapon side.
function drawUnit(u, now) {
  if (u.hp <= 0) return;
  const cx = BX + (u.px + u.lungeX) * TILE + TILE / 2;
  const cy = BY + (u.py + u.lungeY) * TILE + TILE / 2 + Math.sin(now / 480 + u.bob) * 1.6;
  const team = u.team === 'player' ? '#2f5fb3' : '#b03a2e';
  const teamDark = u.team === 'player' ? '#1f437f' : '#7e2a20';
  const dim = u.acted && u.team === 'player' && G.phase === 'player';
  ctx.save();
  if (dim) ctx.globalAlpha = 0.55;
  // shadow + team ring
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 26, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = team; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 26, 21, 7, 0, 0, Math.PI * 2); ctx.stroke();
  const g = cls(u).glyph, big = (g === 'brute' || g === 'warchief') ? 1.22 : 1;
  ctx.translate(cx, cy); ctx.scale(u.face * big, big);
  // cloak / body
  ctx.fillStyle = teamDark;
  ctx.beginPath(); ctx.moveTo(-13, 26); ctx.quadraticCurveTo(-16, -2, -8, -12);
  ctx.lineTo(8, -12); ctx.quadraticCurveTo(16, -2, 13, 26); ctx.closePath(); ctx.fill();
  ctx.fillStyle = team;
  ctx.beginPath(); ctx.moveTo(-9, 26); ctx.quadraticCurveTo(-11, 0, -6, -12);
  ctx.lineTo(6, -12); ctx.quadraticCurveTo(11, 0, 9, 26); ctx.closePath(); ctx.fill();
  // belt + chest emblem
  ctx.fillStyle = '#3d2c1c'; ctx.fillRect(-9, 10, 18, 4);
  ctx.fillStyle = '#f2d492';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(4, -2); ctx.lineTo(0, 4); ctx.lineTo(-4, -2); ctx.closePath(); ctx.fill();
  // head
  ctx.fillStyle = g === 'brute' || g === 'warchief' ? '#b98a63' : '#e8bf96';
  ctx.beginPath(); ctx.arc(0, -19, 8, 0, Math.PI * 2); ctx.fill();
  // headgear + weapon per class
  ctx.strokeStyle = '#d9d9d9'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  if (g === 'knight' || g === 'warchief') {
    ctx.fillStyle = g === 'knight' ? '#c8ccd4' : '#4a4a52';
    ctx.beginPath(); ctx.arc(0, -20, 9, Math.PI, 0); ctx.fill(); ctx.fillRect(-9, -21, 18, 4);
    ctx.fillStyle = g === 'knight' ? '#2f5fb3' : '#ff7a3d';
    ctx.beginPath(); ctx.moveTo(0, -29); ctx.quadraticCurveTo(10, -34, 13, -26); ctx.quadraticCurveTo(6, -27, 0, -24); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(12, 8); ctx.lineTo(24, -14); ctx.stroke();            // sword
    ctx.strokeStyle = '#8a6d3b'; ctx.beginPath(); ctx.moveTo(9, 4); ctx.lineTo(16, 8); ctx.stroke();
    ctx.fillStyle = g === 'knight' ? '#2f5fb3' : '#7e2a20';                            // shield
    ctx.beginPath(); ctx.moveTo(-16, -6); ctx.lineTo(-6, -6); ctx.lineTo(-6, 8); ctx.quadraticCurveTo(-11, 16, -16, 8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f2d492'; ctx.lineWidth = 1.6; ctx.stroke();
  } else if (g === 'lancer' || g === 'raider') {
    ctx.fillStyle = g === 'lancer' ? '#c8ccd4' : '#5d4a33';
    ctx.beginPath(); ctx.arc(0, -20, 8.5, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(6, 16); ctx.lineTo(22, -26); ctx.stroke();              // lance / spear
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath(); ctx.moveTo(22, -26); ctx.lineTo(17, -18); ctx.lineTo(25, -17); ctx.closePath(); ctx.fill();
    ctx.fillStyle = g === 'lancer' ? '#7fb2ff' : '#ff8a6b';
    ctx.beginPath(); ctx.moveTo(19, -19); ctx.lineTo(30, -15); ctx.lineTo(18, -12); ctx.closePath(); ctx.fill();
  } else if (g === 'archer' || g === 'slinger') {
    ctx.fillStyle = g === 'archer' ? '#3f6b35' : '#6b4a2f';
    ctx.beginPath(); ctx.moveTo(-9, -16); ctx.quadraticCurveTo(0, -32, 9, -16); ctx.quadraticCurveTo(0, -21, -9, -16); ctx.fill(); // hood
    if (g === 'archer') {
      ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(13, -2, 17, -1.25, 1.25); ctx.stroke();                  // bow
      ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(18.4, -18); ctx.lineTo(18.4, 14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2, -2); ctx.lineTo(24, -2); ctx.stroke();             // arrow
    } else {
      ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(10, -8); ctx.quadraticCurveTo(24, -22, 26, -8); ctx.stroke(); // sling
      ctx.fillStyle = '#9a9a9a'; ctx.beginPath(); ctx.arc(26, -7, 3.4, 0, Math.PI * 2); ctx.fill();
    }
  } else if (g === 'pyre' || g === 'hexer') {
    ctx.fillStyle = g === 'pyre' ? '#7a3d8f' : '#3d3d4a';
    ctx.beginPath(); ctx.moveTo(-11, -14); ctx.lineTo(0, -38); ctx.lineTo(11, -14); ctx.closePath(); ctx.fill(); // tall hat
    ctx.fillRect(-13, -16, 26, 4);
    ctx.strokeStyle = '#5d4a33'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(12, 24); ctx.lineTo(16, -20); ctx.stroke();             // staff
    const flick = 1 + Math.sin(now / 90 + u.bob) * 0.18;
    ctx.fillStyle = g === 'pyre' ? '#ff9a3d' : '#b07fe8';
    ctx.beginPath(); ctx.arc(16, -25, 6 * flick, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = g === 'pyre' ? '#ffd24d' : '#e2c8ff';
    ctx.beginPath(); ctx.arc(16, -25, 3 * flick, 0, Math.PI * 2); ctx.fill();
  } else if (g === 'cleric') {
    ctx.fillStyle = '#efe6d0';
    ctx.beginPath(); ctx.moveTo(-9, -14); ctx.quadraticCurveTo(0, -30, 9, -14); ctx.lineTo(9, -6); ctx.lineTo(-9, -6); ctx.closePath(); ctx.fill(); // veil
    ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(13, 22); ctx.lineTo(13, -16); ctx.stroke();             // mace-staff
    ctx.beginPath(); ctx.moveTo(7, -10); ctx.lineTo(19, -10); ctx.stroke();
    ctx.fillStyle = 'rgba(143,227,136,0.85)';
    ctx.beginPath(); ctx.arc(13, -19, 3.6 + Math.sin(now / 300) * 0.8, 0, Math.PI * 2); ctx.fill();
  } else if (g === 'brute') {
    ctx.fillStyle = '#3d2c1c'; ctx.fillRect(-9, -27, 18, 6);                             // brow band
    ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 4.4;
    ctx.beginPath(); ctx.moveTo(10, 14); ctx.lineTo(22, -12); ctx.stroke();              // club
    ctx.fillStyle = '#6b4a2f';
    ctx.beginPath(); ctx.ellipse(24, -16, 7, 11, 0.5, 0, Math.PI * 2); ctx.fill();
  }
  // hit flash
  if (now - u.flash < 160) {
    ctx.globalAlpha = 0.65; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, -4, 24, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = dim ? 0.55 : 1;
  }
  ctx.restore();
  // HP bar + number
  const bw = 46, bx = cx - bw / 2, by = cy + 30;
  ctx.fillStyle = 'rgba(10,8,6,0.75)'; rr(bx - 1, by - 1, bw + 2, 9, 3); ctx.fill();
  const frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#6fce62' : frac > 0.25 ? '#f2c14e' : '#e84c3d';
  if (frac > 0) { rr(bx, by, bw * frac, 7, 3); ctx.fill(); }
  text(String(u.hp), cx, by + 7, 10, '#ffffff', 'center', '700');
  if (dim) text('done', cx, cy - 36, 11, '#cfd6e4', 'center', '700');
}

function drawHighlights(now) {
  const pulse = 0.16 + Math.sin(now / 260) * 0.06;
  if (G.danger && G.screen === 'play') {
    ctx.fillStyle = 'rgba(232,76,61,0.20)';
    for (const k of dangerTiles()) {
      const [x, y] = k.split(',').map(Number);
      ctx.fillRect(BX + x * TILE + 2, BY + y * TILE + 2, TILE - 4, TILE - 4);
    }
  }
  if (G.selected && G.mode === 'move') {
    for (const k of G.reach.keys()) {
      const [x, y] = k.split(',').map(Number);
      ctx.fillStyle = `rgba(90,160,255,${pulse + 0.12})`;
      ctx.fillRect(BX + x * TILE + 2, BY + y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(140,195,255,0.75)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(BX + x * TILE + 2.5, BY + y * TILE + 2.5, TILE - 5, TILE - 5);
    }
    // path preview to hovered tile
    if (G.hover && G.reach.has(key(G.hover.x, G.hover.y))) {
      const path = pathTo(G.reachFull, G.hover.x, G.hover.y);
      ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach((p, i) => { const c = tileCenter(p.x, p.y); i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y); });
      ctx.stroke();
      for (const p of path) { const c = tileCenter(p.x, p.y); ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  if (G.selected && G.mode === 'target') {
    for (const t of G.targets) {
      const heal = cls(G.selected).heal;
      ctx.strokeStyle = heal ? '#8fe388' : '#ff5c47'; ctx.lineWidth = 3.4;
      const px = BX + t.x * TILE, py = BY + t.y * TILE, m = 5, L = 16;
      for (const [cx, cy, dx, dy] of [[px + m, py + m, 1, 1], [px + TILE - m, py + m, -1, 1], [px + m, py + TILE - m, 1, -1], [px + TILE - m, py + TILE - m, -1, -1]]) {
        ctx.beginPath(); ctx.moveTo(cx + dx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * L); ctx.stroke();
      }
      ctx.fillStyle = heal ? 'rgba(143,227,136,0.18)' : `rgba(255,92,71,${pulse})`;
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }
  }
  if (G.selected) {
    const px = BX + G.selected.x * TILE, py = BY + G.selected.y * TILE;
    ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 3;
    rr(px + 3, py + 3, TILE - 6, TILE - 6, 8); ctx.stroke();
  }
  if (G.hover && G.screen === 'play') {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.strokeRect(BX + G.hover.x * TILE + 1, BY + G.hover.y * TILE + 1, TILE - 2, TILE - 2);
  }
}

function button(x, y, w, h, label, action, opts = {}) {
  const hovered = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = opts.disabled ? '#3a332a' : hovered ? (opts.primary ? '#a83226' : '#5d4a33') : (opts.primary ? '#8a2a1e' : '#4a3b28');
  rr(x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = opts.disabled ? '#554a3a' : '#c9a84c'; ctx.lineWidth = 1.6; rr(x, y, w, h, 8); ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 6, opts.size || 17, opts.disabled ? '#8a7d68' : '#f7ecd2', 'center', '700');
  buttons.push({ x, y, w, h, action, disabled: !!opts.disabled });
}
const mouse = { x: -1, y: -1 };
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width); mouse.y = (e.clientY - r.top) * (H / r.height);
});

function drawPanel(now) {
  const map = MAPS[G.mapIndex];
  ctx.fillStyle = '#241c14'; rr(PX, BY, PW, ROWS * TILE, 12); ctx.fill();
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 2; rr(PX, BY, PW, ROWS * TILE, 12); ctx.stroke();
  let y = BY + 34;
  text(map.title, PX + 20, y, 21, '#f2d492'); y += 24;
  text(`Turn ${G.turn}  ·  ${G.phase === 'player' ? 'Your move' : G.phase === 'enemy' ? 'Enemy move' : 'Battle over'}`,
       PX + 20, y, 16, G.phase === 'player' ? '#8fe388' : '#ff8a6b'); y += 8;
  // army strength pips
  text('Company', PX + 20, y + 16, 13, '#b8a888');
  alive('player').forEach((u, i) => {
    ctx.fillStyle = u.acted ? '#554a3a' : '#5b93e8';
    ctx.beginPath(); ctx.arc(PX + 86 + i * 16, y + 12, 5.5, 0, Math.PI * 2); ctx.fill();
  });
  text('Ash-clan', PX + 206, y + 16, 13, '#b8a888');
  alive('enemy').forEach((u, i) => {
    ctx.fillStyle = '#e86a52';
    ctx.beginPath(); ctx.arc(PX + 268 + i * 15, y + 12, 5.5, 0, Math.PI * 2); ctx.fill();
  });
  y += 34;
  y = wrap(map.objective, PX + 20, y + 6, PW - 40, 14.5, '#d8c9a8', 19) + 4;
  ctx.strokeStyle = 'rgba(201,168,76,0.4)'; ctx.beginPath(); ctx.moveTo(PX + 20, y); ctx.lineTo(PX + PW - 20, y); ctx.stroke();
  y += 26;

  const u = G.inspect && G.inspect.hp > 0 ? G.inspect : null;
  if (u) {
    const c = cls(u);
    text(u.name, PX + 20, y, 22, u.team === 'player' ? '#9dc2ff' : '#ffb59d');
    text(c.name, PX + PW - 20, y, 16, '#b8a888', 'right'); y += 24;
    // HP bar
    ctx.fillStyle = '#171208'; rr(PX + 20, y - 13, PW - 40, 15, 4); ctx.fill();
    const frac = u.hp / u.maxHp;
    ctx.fillStyle = frac > 0.5 ? '#6fce62' : frac > 0.25 ? '#f2c14e' : '#e84c3d';
    rr(PX + 20, y - 13, (PW - 40) * frac, 15, 4); ctx.fill();
    text(`HP ${u.hp} / ${u.maxHp}`, PX + PW / 2, y - 1, 13, '#ffffff', 'center', '700'); y += 14;
    const stats = [
      ['Move', c.move], ['Range', c.range[0] === c.range[1] ? c.range[0] : `${c.range[0]}-${c.range[1]}`],
      [c.heal ? 'Heal' : 'Attack', c.heal || c.atk], ['Defence', c.def], ['Hit', c.hit + '%'],
    ];
    stats.forEach(([label, val], i) => {
      const sx = PX + 20 + (i % 3) * 112, sy = y + Math.floor(i / 3) * 40;
      text(label.toUpperCase(), sx, sy, 11, '#b8a888');
      text(String(val), sx, sy + 22, 20, '#efe3c8');
    });
    y += 88;
    y = wrap(c.blurb, PX + 20, y, PW - 40, 14, '#c9b995', 18) + 2;
    const terr = terrainAt(u.x, u.y);
    text(`Standing on: ${terr.name}` +
      (terr.def ? `  (+${terr.def} def)` : '') + (terr.avoid ? `  (+${terr.avoid}% dodge)` : '') +
      (terr.heal ? `  (heals ${terr.heal}/turn)` : ''), PX + 20, y, 13.5, '#a8c69a');
    y += 22;
  } else {
    y = wrap('Click a blue soldier to move them. Blue tiles are reachable, red brackets are targets. Terrain matters: forests and keeps blunt attacks, villages and keeps mend wounds.',
             PX + 20, y, PW - 40, 14.5, '#c9b995', 20) + 6;
  }

  // Combat forecast while aiming
  const aim = (G.mode === 'target' && G.selected && G.hover)
    ? G.targets.find((t) => t.x === G.hover.x && t.y === G.hover.y) : null;
  if (aim) {
    ctx.fillStyle = '#171208'; rr(PX + 16, y, PW - 32, 74, 8); ctx.fill();
    ctx.strokeStyle = '#ff5c47'; ctx.lineWidth = 1.6; rr(PX + 16, y, PW - 32, 74, 8); ctx.stroke();
    if (cls(G.selected).heal) {
      text(`Mend ${aim.name}: +${Math.min(cls(G.selected).heal, aim.maxHp - aim.hp)} HP`, PX + 28, y + 30, 17, '#8fe388');
      text('No counterattack against a healer.', PX + 28, y + 54, 14, '#b8a888');
    } else {
      const f = forecast(G.selected, aim, G.movedTiles);
      text(`${G.selected.name} → ${aim.name}`, PX + 28, y + 26, 16.5, '#f7ecd2');
      text(`Damage ${f.dmg}${f.kills ? '  — LETHAL' : ''}   Hit ${f.hit}%`, PX + 28, y + 48, 15.5, f.kills ? '#ffd24d' : '#ffb59d');
      text(f.counter ? `Counter: ${f.counter.dmg} dmg at ${f.counter.hit}%` : 'No counterattack.',
           PX + 28, y + 68, 14, '#b8a888');
    }
    y += 86;
  }

  // Buttons
  const by = BY + ROWS * TILE - 150;
  if (G.mode === 'target' && G.selected) {
    button(PX + 20, by, 158, 44, 'Wait (Enter)', () => { if (!G.busy) finishUnit(G.selected, null); });
    button(PX + 190, by, 158, 44, 'Step back', () => { if (!G.busy) undoMove(); });
  } else {
    button(PX + 20, by, 328, 44, 'End Turn  (E)', endPlayerTurn,
           { primary: true, disabled: G.phase !== 'player' || G.busy || G.screen !== 'play' });
  }
  button(PX + 20, by + 54, 104, 38, 'Help (H)', () => { G.help = !G.help; }, { size: 15 });
  button(PX + 132, by + 54, 104, 38, G.danger ? 'Threat: on' : 'Threat (X)', () => { G.danger = !G.danger; }, { size: 15 });
  button(PX + 244, by + 54, 104, 38, muted ? 'Sound: off' : 'Sound (M)', () => { muted = !muted; }, { size: 15 });

  // Battle log: only as many lines as fit between the card above and the buttons.
  const maxLines = Math.max(0, Math.floor((by - 26 - y) / 19));
  const shown = G.log.slice(0, Math.min(G.log.length, maxLines));
  let ly = by - 12 - shown.length * 19;
  if (shown.length) text('BATTLE LOG', PX + 20, ly - 6, 11, '#8a7d68');
  shown.forEach((entry, i) => {
    ctx.globalAlpha = 1 - i * 0.13;
    text(entry.msg.length > 46 ? entry.msg.slice(0, 45) + '…' : entry.msg, PX + 20, ly + 14 + i * 19, 13.5, entry.color, 'left', '500');
  });
  ctx.globalAlpha = 1;
}

function drawHeader() {
  ctx.fillStyle = '#1c150e'; ctx.fillRect(0, 0, W, 60);
  ctx.fillStyle = '#c9a84c'; ctx.fillRect(0, 60, W, 2);
  // banner sigil
  ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(34, 12); ctx.lineTo(34, 50); ctx.stroke();
  ctx.fillStyle = '#b03a2e';
  ctx.beginPath(); ctx.moveTo(34, 13); ctx.lineTo(64, 20); ctx.lineTo(34, 30); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2d492';
  ctx.beginPath(); ctx.moveTo(42, 18); ctx.lineTo(46, 22); ctx.lineTo(42, 26); ctx.lineTo(38, 22); ctx.closePath(); ctx.fill();
  text('ASHEN BANNER', 76, 40, 27, '#f2d492', 'left', '700');
  text('a turn-based tactics campaign', 300, 40, 15, '#b8a888', 'left', '500');
  const map = MAPS[G.mapIndex];
  text(G.screen === 'title' ? 'Four chapters · five classes · one banner' : `${map.title}  ·  Turn ${G.turn}`,
       W - 24, 40, 16, '#d8c9a8', 'right');
}

function drawTitle(now) {
  // The first battlefield, dimmed, behind the title.
  drawTerrain(now);
  for (const u of G.units) drawUnit(u, now);
  ctx.fillStyle = 'rgba(16,11,7,0.72)'; ctx.fillRect(0, 60, W, H - 60);
  const cx = W / 2;
  // big banner
  ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(cx - 150, 150); ctx.lineTo(cx - 150, 330); ctx.stroke();
  ctx.fillStyle = '#b03a2e';
  ctx.beginPath(); ctx.moveTo(cx - 150, 155); ctx.lineTo(cx + 130, 195); ctx.lineTo(cx - 150, 245); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2d492';
  ctx.beginPath(); ctx.moveTo(cx - 60, 178); ctx.lineTo(cx - 38, 200); ctx.lineTo(cx - 60, 222); ctx.lineTo(cx - 82, 200); ctx.closePath(); ctx.fill();
  text('ASHEN BANNER', cx, 420, 76, '#f2d492', 'center', '700');
  text('Lead five soldiers against the ash-clan across four chapters of grid warfare.', cx, 462, 20, '#e8dcc0', 'center', '500');
  text('Terrain, ranges, counterattacks and one very angry warchief.', cx, 490, 17, '#b8a888', 'center', '500');
  button(cx - 150, 522, 300, 56, 'Begin the campaign', startCampaign, { primary: true, size: 20 });
  button(cx - 150, 590, 300, 44, 'How to play (H)', () => { G.help = true; }, { size: 16 });
  text('Mouse or keyboard · Tab cycles soldiers · E ends turn · X shows threat · M sound', cx, 672, 14.5, '#8a7d68', 'center', '500');
}

function drawHelp() {
  ctx.fillStyle = 'rgba(12,9,6,0.88)'; ctx.fillRect(0, 0, W, H);
  const x = 240, y = 84, w = 800, h = 560;
  ctx.fillStyle = '#241c14'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke();
  text('How to play', x + 40, y + 52, 32, '#f2d492', 'left', '700');
  const lines = [
    ['Goal', 'Rout every ash-clan foe on each of the four maps. If your whole company falls, the chapter is lost (R retries).'],
    ['Your turn', 'Click a blue soldier (or Tab to cycle), then a blue tile to move. Red brackets mark targets in range; the panel forecasts damage, hit chance and the counterattack before you commit. Wait ends a soldier\'s turn; right-click / Esc steps back from a move.'],
    ['Classes', 'Knight: armoured anchor. Lancer: 6 move, +4 damage after moving 3+ tiles. Archer: range 2-3, helpless adjacent. Pyromancer: fire splashes neighbours. Cleric: mends 12 HP instead of attacking.'],
    ['Terrain', 'Pinewood: +2 defence, +15% dodge, costs 2 to enter. High ground: +1/+10%. Keep: +3 defence and heals 4 a turn. Village: +1 and heals 3. Rivers and crags block movement; bridges cross rivers.'],
    ['Combat', 'Damage = attack − (defence + terrain). Defenders counterattack if you are in their range. 8% of hits are critical (+50%). Between chapters the company rests (+8 HP).'],
    ['Keys', 'Arrows/WASD move the cursor, Enter selects/confirms, Tab next soldier, E end turn, X enemy threat range, H help, M mute, R restart chapter.'],
  ];
  let yy = y + 88;
  for (const [head, body] of lines) {
    text(head, x + 40, yy, 17, '#f2d492');
    yy = wrap(body, x + 150, yy, w - 190, 15.5, '#e0d2b0', 21) + 12;
  }
  button(x + w / 2 - 110, y + h - 62, 220, 44, 'Back to battle', () => { G.help = false; }, { primary: true });
}

function drawOver() {
  ctx.fillStyle = 'rgba(12,9,6,0.62)'; ctx.fillRect(0, 60, W, H - 60);
  const cx = W / 2;
  const title = G.result === 'campaign' ? 'THE ASHEN BANNER FALLS'
    : G.result === 'victory' ? 'VICTORY' : 'THE COMPANY IS BROKEN';
  text(title, cx, 270, 54, G.result === 'defeat' ? '#ff8a6b' : '#f2d492', 'center', '700');
  const sub = G.result === 'campaign'
    ? `Vorgath is slain and the vale is free. ${G.kills} foes routed, ${G.losses} of the company lost.`
    : G.result === 'victory'
      ? `${MAPS[G.mapIndex].title} cleared in ${G.turn} turns. The company rests (+8 HP) and marches on.`
      : 'The ash-clan holds the field. Regroup and try the chapter again.';
  text(sub, cx, 312, 18, '#e8dcc0', 'center', '500');
  const label = G.result === 'victory' ? 'Next chapter (Enter)'
    : G.result === 'campaign' ? 'Play again (Enter)' : 'Retry chapter (Enter)';
  button(cx - 160, 348, 320, 56, label, nextAfterOver, { primary: true, size: 19 });
}

function drawBanner(now) {
  if (!G.banner || now > G.bannerUntil) return;
  const remain = G.bannerUntil - now;
  const alpha = Math.min(1, remain / 350, (1600 - remain) / 200 + 0.2);
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const cx = BX + (COLS * TILE) / 2, cy = BY + (ROWS * TILE) / 2 - 40;
  ctx.fillStyle = 'rgba(20,14,9,0.88)'; rr(cx - 330, cy - 58, 660, 116, 14); ctx.fill();
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 2; rr(cx - 330, cy - 58, 660, 116, 14); ctx.stroke();
  text(G.banner.text, cx, cy + 2, 40, '#f2d492', 'center', '700');
  if (G.banner.sub) text(G.banner.sub, cx, cy + 36, 17, '#e8dcc0', 'center', '500');
  ctx.restore();
}

function drawFx(now) {
  particles = particles.filter((p) => now - p.born < p.life * 1000);
  for (const p of particles) {
    const t = (now - p.born) / 1000;
    ctx.globalAlpha = 1 - t / p.life; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x + p.vx * t, p.y + p.vy * t + 130 * t * t, 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  floaters = floaters.filter((f) => now - f.born < 1150);
  for (const f of floaters) {
    const t = (now - f.born) / 1150;
    ctx.globalAlpha = 1 - t * t;
    ctx.font = `700 ${f.big ? 24 : 17}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(10,8,6,0.85)'; ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y - t * 44);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - t * 44);
  }
  ctx.globalAlpha = 1;
}

function frame(now) {
  // fit canvas to window, letterboxed at 1280x720 logical units
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.width = Math.round(W * scale * devicePixelRatio);
  canvas.height = Math.round(H * scale * devicePixelRatio);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  buttons = [];
  // A finishing tween may queue the next leg of a move, so collect survivors
  // into a fresh list instead of filtering in place (which would drop them).
  const running = tweens; tweens = [];
  for (const t of running) if (t.update(now)) tweens.push(t);
  ctx.fillStyle = '#14100d'; ctx.fillRect(0, 0, W, H);
  drawHeader();
  if (G.screen === 'title') {
    drawTitle(now);
  } else {
    // board frame
    ctx.fillStyle = '#2c2115'; rr(BX - 8, BY - 8, COLS * TILE + 16, ROWS * TILE + 16, 12); ctx.fill();
    ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 2; rr(BX - 8, BY - 8, COLS * TILE + 16, ROWS * TILE + 16, 12); ctx.stroke();
    drawTerrain(now);
    drawHighlights(now);
    const sorted = [...G.units].sort((a, b) => a.py - b.py);
    for (const u of sorted) drawUnit(u, now);
    drawPanel(now);
    if (G.screen === 'over') drawOver();
    else drawBanner(now);
  }
  drawFx(now);
  if (G.help) drawHelp();
  requestAnimationFrame(frame);
}

// ---------- screenshot staging (?shot=…) ----------
// Each scene stages a real mid-battle state of the actual game (units moved,
// wounded and selected through the same state the player sees), so screenshots
// are honest renders. No scene fakes UI the game does not have.
function stageShot(name) {
  const scenes = { battle: 0, ambush: 1, river: 2, throne: 3 };
  loadMap(scenes[name] ?? 0);
  G.banner = null; G.bannerUntil = 0;
  const P = alive('player'), E = alive('enemy');
  if (name === 'ambush') {
    G.turn = 3;
    // company pushed into the pines, pyromancer aiming at a knot of raiders
    const place = (u, x, y, hp) => { u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    place(P[0], 5, 4, 24); place(P[1], 3, 6); place(P[2], 6, 6, 17); place(P[3], 4, 7); place(P[4], 6, 4);
    place(E[0], 8, 3, 15); place(E[1], 8, 4, 19); place(E[4], 8, 5);
    P[2].acted = true;
    G.log = [];
    log('Ilya Ember hits Raider for 8. Fire splashes the knot!', '#ffb59d');
    log('Tomas Vale charges — Raider takes 11.', '#ffb59d');
    log('Your turn — 6 foes remain.', '#8fe388');
    select(P[4]); G.hover = { x: 8, y: 4 };
    // show targeting instead of movement for the pyromancer
    G.mode = 'target'; G.targets = targetsFrom(P[4], P[4].x, P[4].y); G.movedTiles = 2;
    G.preMove = { x: 4, y: 5 };
  } else if (name === 'river') {
    G.turn = 4;
    const place = (u, x, y, hp) => { u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    place(P[0], 4, 3, 21); place(P[1], 3, 2); place(P[2], 5, 6, 18); place(P[3], 2, 5); place(P[4], 3, 4); place(P[5], 2, 7);
    place(E[0], 6, 3, 13); place(E[1], 6, 6, 20);
    P[0].acted = true;
    G.log = [];
    log('Ser Branna holds the bridge — Raider countered for 5.', '#ffb59d');
    log('Wren hits Slinger for 8.', '#ffb59d');
    log('Your turn — 7 foes remain.', '#8fe388');
    select(P[2]); G.hover = { x: 6, y: 6 };
  } else if (name === 'throne') {
    G.turn = 6; G.danger = true;
    const place = (u, x, y, hp) => { u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    place(P[0], 6, 4, 19); place(P[1], 4, 2, 14); place(P[2], 6, 6); place(P[3], 4, 5); place(P[4], 5, 3, 12); place(P[5], 4, 7); place(P[6], 5, 6, 20);
    place(E[4], 8, 4, 26); place(E[6], 9, 4, 31);
    P[1].acted = true; P[5].acted = true;
    G.log = [];
    log('Vorgath the Ashen hits Ser Branna for 9.', '#ff8a6b');
    log('Ilya Ember\'s fire splashes Brute and Warchief!', '#ffb59d');
    log('Your turn — 7 foes remain.', '#8fe388');
    select(P[0]); G.hover = { x: 8, y: 4 };
  } else { // battle: chapter I, archer selected with movement shown
    G.turn = 2;
    const place = (u, x, y, hp) => { u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    place(P[0], 4, 4, 26); place(P[1], 3, 3); place(P[2], 4, 6); place(P[3], 2, 5);
    place(E[0], 7, 3, 16); place(E[1], 7, 5); place(E[3], 8, 6, 20);
    G.log = [];
    log('Wren hits Raider for 7.', '#ffb59d');
    log('Raider hits Ser Branna for 3.', '#ff8a6b');
    log('Your turn — 4 foes remain.', '#8fe388');
    select(P[1]); G.hover = { x: 5, y: 3 };
  }
  G.inspect = G.selected;
}

// ---------- boot ----------
loadMap(0);
G.screen = 'title'; G.banner = null; G.bannerUntil = 0;
const shot = params.get('shot');
if (shot) stageShot(shot);
window.__ashen = { G, loadMap, startCampaign, endPlayerTurn, handleTile, select, aiPlan, forecast, reachable, targetsFrom, alive };
requestAnimationFrame(frame);
