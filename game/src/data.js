// Ashen Banner — static game data: terrain, unit classes and the four campaign maps.
// Everything here is original: names, numbers and maps were designed for this game.

export const COLS = 12;
export const ROWS = 9;

// Terrain keyed by the single letters used in the map rows below.
//   cost: movement points to enter (Infinity = impassable)
//   def:  damage subtracted from hits taken while standing here
//   avoid: extra chance (percent) for an attacker to miss a unit here
//   heal: HP restored at the start of the owner's turn
export const TERRAIN = {
  '.': { name: 'Meadow', cost: 1, def: 0, avoid: 0, heal: 0 },
  'F': { name: 'Pinewood', cost: 2, def: 2, avoid: 15, heal: 0 },
  'H': { name: 'High ground', cost: 2, def: 1, avoid: 10, heal: 0 },
  '~': { name: 'River', cost: Infinity, def: 0, avoid: 0, heal: 0 },
  '=': { name: 'Stone bridge', cost: 1, def: 0, avoid: 0, heal: 0 },
  'K': { name: 'Keep', cost: 1, def: 3, avoid: 10, heal: 4 },
  'V': { name: 'Village', cost: 1, def: 1, avoid: 5, heal: 3 },
  'R': { name: 'Crags', cost: Infinity, def: 0, avoid: 0, heal: 0 },
  'S': { name: 'Ash flats', cost: 1, def: 0, avoid: 0, heal: 0 },
};

// Unit classes. range is [min, max] in Manhattan tiles. `splash` hurts neighbours of
// the target too; `heal` replaces the attack with mending an ally; `charge` adds
// damage when the unit moved at least 3 tiles before striking.
export const CLASSES = {
  knight:  { name: 'Knight',   hp: 30, atk: 11, def: 5, move: 4, range: [1, 1], hit: 90, glyph: 'knight',
             blurb: 'Armoured anchor. Shrugs off blows and holds the line.' },
  lancer:  { name: 'Lancer',   hp: 24, atk: 10, def: 3, move: 6, range: [1, 1], hit: 88, glyph: 'lancer', charge: 4,
             blurb: 'Fast rider. +4 damage after moving 3+ tiles (Charge).' },
  archer:  { name: 'Archer',   hp: 20, atk: 9,  def: 2, move: 4, range: [2, 3], hit: 92, glyph: 'archer',
             blurb: 'Longbow. Strikes at 2-3 tiles, helpless up close.' },
  pyre:    { name: 'Pyromancer', hp: 19, atk: 12, def: 1, move: 4, range: [1, 2], hit: 85, glyph: 'pyre', splash: 4,
             blurb: 'Ash-mage. Fire splashes 4 damage onto neighbours.' },
  cleric:  { name: 'Cleric',   hp: 21, atk: 5,  def: 2, move: 4, range: [1, 2], hit: 100, glyph: 'cleric', heal: 12,
             blurb: 'Mends an ally for 12 HP instead of attacking; healers draw no counterattack.' },
  // Enemy-only classes
  raider:  { name: 'Raider',   hp: 24, atk: 9,  def: 3, move: 5, range: [1, 1], hit: 86, glyph: 'raider',
             blurb: 'Ash-clan footpad with a hooked axe.' },
  slinger: { name: 'Slinger',  hp: 18, atk: 8,  def: 1, move: 4, range: [2, 2], hit: 88, glyph: 'slinger',
             blurb: 'Hurls lead shot from exactly 2 tiles.' },
  brute:   { name: 'Brute',    hp: 38, atk: 13, def: 4, move: 3, range: [1, 1], hit: 82, glyph: 'brute',
             blurb: 'A mountain of scar tissue. Slow, devastating.' },
  hexer:   { name: 'Hexer',    hp: 18, atk: 11, def: 1, move: 4, range: [1, 2], hit: 86, glyph: 'hexer', splash: 3,
             blurb: 'Curses that burst over a whole knot of soldiers.' },
  warchief:{ name: 'Warchief', hp: 44, atk: 14, def: 6, move: 4, range: [1, 1], hit: 90, glyph: 'warchief',
             blurb: 'Vorgath the Ashen. End him to end the war.' },
};

// The campaign. `rows` are the terrain grid (12 x 9). `player` / `enemy` list
// [class, x, y] spawns; `names` gives the player's company their names.
export const MAPS = [
  {
    title: 'I. Embers at Millbrook',
    intro: 'Raiders have torched the mill. Drive them from the village — hold the keep and the houses to mend your wounded.',
    objective: 'Rout every raider.',
    rows: [
      '....FF......',
      '..F....~~.F.',
      '......~~....',
      '.V....==..H.',
      '....F.~~....',
      '..H...~~.F..',
      '......~~....',
      '.F..V.~~..K.',
      '....F.......',
    ],
    player: [['knight', 1, 4], ['archer', 0, 3], ['lancer', 1, 6], ['cleric', 0, 5]],
    enemy: [['raider', 9, 2], ['raider', 10, 5], ['slinger', 11, 3], ['raider', 9, 7]],
  },
  {
    title: 'II. The Pinewood Ambush',
    intro: 'The road home runs through dark pines. Trees blunt blades and swallow arrows — fight from the treeline, not into it.',
    objective: 'Break the ambush. Your pyromancer joins the company.',
    rows: [
      'FF..F....FF.',
      'F...FF..F...',
      '..F....F..H.',
      '....HH......',
      '.F..HH...F..',
      '.....F....F.',
      '..F......F..',
      '.FF...V..FF.',
      '....F.......',
    ],
    player: [['knight', 1, 7], ['archer', 0, 6], ['lancer', 2, 8], ['cleric', 0, 8], ['pyre', 1, 5]],
    enemy: [['raider', 9, 1], ['raider', 10, 4], ['slinger', 11, 2], ['slinger', 10, 7], ['raider', 8, 5], ['brute', 11, 5]],
  },
  {
    title: 'III. Crossing of Cinders',
    intro: 'Two bridges, one river of meltwater. The hexers wait on the far bank — cross fast, spread out, and do not bunch up.',
    objective: 'Force the river and rout the far bank.',
    rows: [
      '....~~......',
      '.F..~~..F...',
      '....~~....H.',
      '..H.==..F...',
      '....~~......',
      '.V..~~...K..',
      '....==......',
      '..F.~~..F...',
      '....~~......',
    ],
    player: [['knight', 1, 4], ['archer', 0, 2], ['lancer', 1, 7], ['cleric', 0, 5], ['pyre', 2, 3], ['archer', 0, 7]],
    enemy: [['raider', 7, 3], ['raider', 7, 6], ['hexer', 9, 4], ['slinger', 10, 2], ['brute', 8, 5], ['raider', 10, 7], ['hexer', 11, 6]],
  },
  {
    title: 'IV. The Ashen Throne',
    intro: 'Vorgath waits among the crags where the old keep burned. Everything the company has learned comes down to this field.',
    objective: 'Slay Vorgath the Ashen and his guard.',
    rows: [
      'R...S....R..',
      '..F.SS...F..',
      '....S..H....',
      '.H..SS...K..',
      '....SS......',
      '..F.SS..F...',
      '....S....H..',
      '.V..SS......',
      'R...S....R..',
    ],
    player: [['knight', 1, 4], ['archer', 0, 2], ['lancer', 1, 7], ['cleric', 0, 5], ['pyre', 2, 3], ['archer', 0, 7], ['lancer', 2, 6]],
    enemy: [['raider', 8, 2], ['raider', 8, 6], ['hexer', 10, 3], ['slinger', 11, 5], ['brute', 9, 4], ['brute', 9, 7], ['warchief', 10, 4]],
  },
];

export const COMPANY_NAMES = {
  knight: 'Ser Branna', lancer: 'Tomas Vale', archer: 'Wren', pyre: 'Ilya Ember',
  cleric: 'Sister Odile',
};
export const SECOND_NAMES = { archer: 'Pell', lancer: 'Rurik' };
