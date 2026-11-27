// Campaign levels, quick-play puzzle generator and the Daily Tree.
import { getDict } from './dict.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/*
 * Level design notes
 * ------------------
 * Chapter 1 (Seedling) teaches one idea per level: change one letter → use warmth → spend a hint →
 * work with a teammate → race a rival. Puzzles are short (3–5 steps) with many routes.
 * Chapter 2 (Sapling) introduces bottlenecks: pairs with only 1–3 shortest routes, so the swarm has
 * to find the "bridge word". Seed Drop, Prune and Freeze are introduced one at a time.
 * Chapter 3 (Ancient Grove) moves to 5-letter words with warmth hidden — pure pattern spotting.
 * Each level has 3 stars: ★ reach the Crown, ★ winning path ≤ par + slack, ★ beat the clock.
 */
const L = (o) => ({ bots: [], powers: {}, slack: 2, ...o });

export const CHAPTERS = [
  {
    id: 'seedling', name: 'Seedling', subtitle: '4-letter words · warmth on', difficulty: 'easy',
    levels: [
      L({ id: 's1', name: 'First Sprout', root: 'rose', target: 'bush', mode: 'solo', time: 120, starTime: 60,
        powers: { hint: 1 }, tutorial: 'basics',
        intro: 'Change exactly one letter of a word on the tree to grow a new branch. ROSE → RUSE changes the O to a U. Reach BUSH!' }),
      L({ id: 's2', name: 'Follow the Glow', root: 'milk', target: 'wine', mode: 'solo', time: 120, starTime: 60,
        powers: { hint: 1 }, tutorial: 'warmth',
        intro: 'The dots on each word show how many letters already match the Crown. Warmer words glow orange — chase the heat.' }),
      L({ id: 's3', name: 'Many Roads', root: 'gold', target: 'mine', mode: 'solo', time: 150, starTime: 75,
        powers: { hint: 2 },
        intro: 'Any word on the tree can sprout more branches. If one path stalls, jump to another word and keep growing.' }),
      L({ id: 's4', name: 'Cold Snap', root: 'cold', target: 'warm', mode: 'solo', time: 150, starTime: 80,
        powers: { hint: 2 }, tutorial: 'hint',
        intro: 'Stuck? Press Hint (H) — the most promising open word on the tree will pulse.' }),
      L({ id: 's5', name: 'Two Gardeners', root: 'came', target: 'went', mode: 'coop', time: 150, starTime: 75,
        bots: [{ skill: 'sprout' }], powers: { hint: 2 },
        intro: 'Co-op Swarm: a teammate grows the same tree. Watch their cursor — split up and explore different branches.' }),
      L({ id: 's6', name: 'The Swarm', root: 'sand', target: 'rock', mode: 'coop', time: 150, starTime: 70,
        bots: [{ skill: 'sprout' }, { skill: 'sprout' }], powers: { hint: 2 },
        intro: 'Three gardeners, one tree. The more branches, the faster someone finds the Crown.' }),
      L({ id: 's7', name: 'First Race', root: 'fire', target: 'cold', mode: 'race', time: 150, starTime: 70,
        bots: [{ skill: 'sprout' }], powers: { hint: 1 },
        intro: 'Branch Race: every word is colour-coded to whoever placed it. First to connect the Crown wins — and you may build off a rival\'s words!' }),
      L({ id: 's8', name: 'Word Play', root: 'word', target: 'game', mode: 'race', time: 180, starTime: 90,
        bots: [{ skill: 'rookie' }, { skill: 'sprout' }], powers: { hint: 1 },
        intro: 'Two rivals this time. Steal their warm branches when they get close.' }),
    ],
  },
  {
    id: 'sapling', name: 'Sapling', subtitle: '4-letter bridge puzzles · one Leap', difficulty: 'medium',
    levels: [
      L({ id: 'm1', name: 'Heads or Tails', root: 'head', target: 'tail', mode: 'coop', time: 180, starTime: 90,
        bots: [{ skill: 'rookie' }], powers: { hint: 2, leap: 1 }, tutorial: 'leap',
        intro: 'New power: 2-Letter Leap (L). Arm it and your next word may change two letters at once. One per round — save it for a bottleneck.' }),
      L({ id: 'm2', name: 'From Seed to Tree', root: 'seed', target: 'tree', mode: 'coop', time: 180, starTime: 90,
        bots: [{ skill: 'rookie' }], powers: { hint: 1, leap: 1, seed: 1 }, tutorial: 'seed',
        intro: 'New power: Seed Drop (S). A stepping-stone word appears mid-board — build toward it and it snaps into the tree.' }),
      L({ id: 'm3', name: 'Footwork', root: 'hand', target: 'foot', mode: 'race', time: 180, starTime: 90,
        bots: [{ skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 1, leap: 1 },
        intro: 'Medium puzzles have narrow bottlenecks. Look for the one "bridge word" that unlocks the far side.' }),
      L({ id: 'm4', name: 'Teamwork', root: 'team', target: 'work', mode: 'coop', time: 180, starTime: 100, slack: 3,
        bots: [{ skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Only one shortest route exists. Divide and conquer: one player changes vowels, another consonants.' }),
      L({ id: 'm5', name: 'Dusk till Dawn', root: 'dusk', target: 'dawn', mode: 'race', time: 180, starTime: 100,
        bots: [{ skill: 'rookie' }, { skill: 'skilled' }], powers: { hint: 1, leap: 1, prune: 1, freeze: 1 }, tutorial: 'prune',
        intro: 'New race powers: Prune (P) snips a rival\'s unbranched tip. Freeze (F) locks your own word for 10s so nobody can piggyback.' }),
      L({ id: 'm6', name: 'Harbour', root: 'ship', target: 'dock', mode: 'coop', time: 210, starTime: 120, slack: 3,
        bots: [{ skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'A long haul through a narrow channel. Keep several branches alive.' }),
      L({ id: 'm7', name: 'Hope & Fear', root: 'hope', target: 'fear', mode: 'race', time: 210, starTime: 120,
        bots: [{ skill: 'rookie' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 1, leap: 1, prune: 2, freeze: 1 },
        intro: 'Four-way race. Freeze your warmest word before a rival builds off it.' }),
      L({ id: 'm8', name: 'Do No Harm', root: 'harm', target: 'free', mode: 'coop', time: 240, starTime: 140, slack: 3,
        bots: [{ skill: 'rookie' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 3, leap: 1, seed: 1 },
        intro: 'Chapter boss! HARM → FREE needs seven careful steps through tight letter clusters.' }),
      L({ id: 'm9', name: 'Into the Light', root: 'dark', target: 'glow', mode: 'race', time: 240, starTime: 150, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, prune: 2, freeze: 2 },
        intro: 'A long race with a narrow bridge. Expect sabotage.' }),
      L({ id: 'm10', name: 'Wolf in the Fold', root: 'wolf', target: 'lamb', mode: 'coop', time: 240, starTime: 150, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'rookie' }, { skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 3, leap: 1, seed: 1 },
        intro: 'Five gardeners against the clock. Hint, Seed and Leap all at your disposal.' }),
    ],
  },
  {
    id: 'grove', name: 'Ancient Grove', subtitle: '5-letter words · warmth hidden', difficulty: 'hard',
    levels: [
      L({ id: 'h1', name: 'Rail Yard', root: 'truck', target: 'train', mode: 'coop', time: 180, starTime: 100,
        bots: [{ skill: 'rookie' }], powers: { hint: 2, leap: 1 },
        intro: 'Welcome to the Grove: five letters, and no warmth glow. Trust your own pattern spotting.' }),
      L({ id: 'h2', name: 'Shoe Box', root: 'boots', target: 'shoes', mode: 'coop', time: 180, starTime: 100,
        bots: [{ skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Plurals are fair game. BOOTS → BLOTS changes one letter.' }),
      L({ id: 'h3', name: 'Sweet Tooth', root: 'sweet', target: 'treat', mode: 'race', time: 210, starTime: 120,
        bots: [{ skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 1, leap: 1, prune: 1, freeze: 1 },
        intro: 'Only one shortest path. First to find it wins.' }),
      L({ id: 'h4', name: 'Power Play', root: 'money', target: 'power', mode: 'coop', time: 210, starTime: 120,
        bots: [{ skill: 'rookie' }, { skill: 'skilled' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Money talks — but it takes a few steps to become power.' }),
      L({ id: 'h5', name: 'Deep Roots', root: 'seeds', target: 'roots', mode: 'coop', time: 210, starTime: 120,
        bots: [{ skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Grow down to the roots.' }),
      L({ id: 'h6', name: 'Kindling', root: 'spark', target: 'flame', mode: 'race', time: 210, starTime: 130,
        bots: [{ skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 1, leap: 1, prune: 2, freeze: 1 },
        intro: 'Fan the spark into a flame before your rivals do.' }),
      L({ id: 'h7', name: 'Green Thumb', root: 'plant', target: 'grows', mode: 'coop', time: 240, starTime: 140, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Six steps, few routes.' }),
      L({ id: 'h8', name: 'Bakehouse', root: 'flour', target: 'bread', mode: 'coop', time: 240, starTime: 140, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, seed: 1 },
        intro: 'Exactly one shortest route turns FLOUR into BREAD. Find the bridge.' }),
      L({ id: 'h9', name: 'Sweet Dreams', root: 'sleep', target: 'dream', mode: 'race', time: 240, starTime: 150, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, prune: 2, freeze: 2 },
        intro: 'A dreamy four-way race.' }),
      L({ id: 'h10', name: 'Migration', root: 'crane', target: 'stork', mode: 'coop', time: 270, starTime: 170, slack: 3,
        bots: [{ skill: 'skilled' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 3, leap: 1, seed: 1 },
        intro: 'Seven steps from bird to bird.' }),
      L({ id: 'h11', name: 'Edge Case', root: 'sharp', target: 'blunt', mode: 'race', time: 270, starTime: 180, slack: 3,
        bots: [{ skill: 'expert' }, { skill: 'skilled' }, { skill: 'skilled' }, { skill: 'rookie' }], powers: { hint: 2, leap: 1, prune: 2, freeze: 2 },
        intro: 'Five-player race against expert gardeners.' }),
      L({ id: 'h12', name: 'Heart of the Grove', root: 'heart', target: 'brain', mode: 'coop', time: 300, starTime: 210, slack: 4,
        bots: [{ skill: 'skilled' }, { skill: 'skilled' }, { skill: 'expert' }, { skill: 'rookie' }, { skill: 'rookie' }], powers: { hint: 3, leap: 1, seed: 2 },
        intro: 'The final challenge: a six-gardener swarm, nine steps, hidden warmth. Head and heart must work together.' }),
    ],
  },
];

export const ALL_LEVELS = CHAPTERS.flatMap(c => c.levels.map(l => ({ ...l, chapter: c.id, difficulty: c.difficulty })));

export function levelById(id) { return ALL_LEVELS.find(l => l.id === id); }
export function nextLevel(id) {
  const i = ALL_LEVELS.findIndex(l => l.id === id);
  return i >= 0 ? ALL_LEVELS[i + 1] || null : null;
}

// ---------- quick play generator ----------
export const QUICK_PRESETS = {
  easy:   { len: 4, min: 3, max: 4, minWays: 3, time: 150 },
  medium: { len: 4, min: 5, max: 7, maxWays: 4, time: 210 },
  hard:   { len: 5, min: 4, max: 7, time: 270 },
};

export const WORD_LEVELS = {
  simple:   { label: 'Simple',   icon: '🌱', desc: 'Only the most common, basic English words' },
  everyday: { label: 'Everyday', icon: '📘', desc: 'Common words most readers know' },
  advanced: { label: 'Advanced', icon: '🎓', desc: 'Rich vocabulary — rarer words appear' },
};

/**
 * Pick a random Root/Crown pair whose shortest route — using only the word level's words —
 * fits the difficulty preset. Simple puzzles start and end on the most basic words.
 */
export function generatePuzzle(difficulty, rng = Math.random, vocab = 'everyday') {
  const p = QUICK_PRESETS[difficulty];
  const d = getDict(p.len);
  const within = d.vocab(vocab);
  // Endpoint pool: basic words for Simple, very common words otherwise.
  let pool = vocab === 'simple' ? [...d.basic] : vocab === 'advanced' ? [...d.smart] : [...d.core];
  pool = pool.filter(w => d.neighbors(w, { within }).length >= (vocab === 'simple' ? 2 : 1));
  // Simple puzzles avoid plural / -s endpoints when there are enough other words (clearer for learners).
  if (vocab === 'simple') { const noS = pool.filter(w => !w.endsWith('s')); if (noS.length > 150) pool = noS; }
  const core = pool;
  for (let attempt = 0; attempt < 300; attempt++) {
    const a = core[Math.floor(rng() * core.length)];
    const dist = d.distancesFrom(a, { within });
    const options = core.filter(w => {
      const k = dist.get(w);
      return k >= p.min && k <= p.max;
    });
    if (!options.length) continue;
    for (let tries = 0; tries < 6; tries++) {
      const b = options[Math.floor(rng() * options.length)];
      const { ways } = d.countShortestPaths(a, b, { within });
      if (p.minWays && ways < p.minWays) continue;
      if (p.maxWays && ways > p.maxWays) continue;
      // Par uses every valid word; make sure obscure words don't trivialise it.
      const par = d.shortestPath(a, b).length - 1;
      if (par < p.min - 1) continue;
      return { root: a, target: b };
    }
  }
  if (vocab !== 'everyday') return generatePuzzle(difficulty, rng, 'everyday');
  return difficulty === 'hard' ? { root: 'truck', target: 'train' } : { root: 'cold', target: 'warm' };
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, '0'), d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Daily Tree: same puzzle for everyone on a given date. */
export function dailyPuzzle(key = todayKey(), vocab = 'everyday') {
  // Each word level has its own daily puzzle (same for everyone on that level).
  const rng = mulberry32(hashString('word-tree:' + key + (vocab === 'everyday' ? '' : ':' + vocab)));
  const difficulty = rng() < 0.75 ? 'medium' : 'hard';
  const { root, target } = generatePuzzle(difficulty, rng, vocab);
  const epoch = Date.UTC(2026, 0, 1);
  const [y, m, d] = key.split('-').map(Number);
  const number = Math.floor((Date.UTC(y, m - 1, d) - epoch) / 86400000) + 1;
  return { key, number, root, target, difficulty, vocab };
}

// ---------- weekly twist ----------
export const TWISTS = {
  blitz: { icon: '⚡', name: 'Blitz', desc: '60 seconds. Every word scores double.' },
  fog:   { icon: '🌫', name: 'Fog', desc: 'Words fade from view after 6 seconds. Remember your tree!' },
  lock:  { icon: '🔒', name: 'Locked Letter', desc: 'One letter can never change this round.' },
};

export function weekKey(date = new Date()) {
  // ISO-ish week number: same twist + puzzle for everyone, Monday to Sunday.
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { key: `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, week };
}

/** A puzzle where root and crown share a letter, solvable without ever changing it. */
export function generateLockPuzzle(rng = Math.random, vocab = 'everyday') {
  const d = getDict(4);
  const set = d.vocab(vocab);
  const pool = [...(vocab === 'simple' ? d.basic : d.core)];
  for (let attempt = 0; attempt < 400; attempt++) {
    const a = pool[Math.floor(rng() * pool.length)];
    const pos = Math.floor(rng() * 4);
    const within = new Set([...set].filter(w => w[pos] === a[pos]));
    const dist = d.distancesFrom(a, { within });
    const options = pool.filter(w => w[pos] === a[pos] && (dist.get(w) ?? 0) >= 3 && dist.get(w) <= 6);
    if (options.length) return { root: a, target: options[Math.floor(rng() * options.length)], lockPos: pos };
  }
  return { root: 'cold', target: 'cord', lockPos: 0 };
}

export function weeklyTwist(date = new Date(), vocab = 'everyday') {
  const { key, week } = weekKey(date);
  const order = ['fog', 'blitz', 'lock'];
  const twist = order[week % order.length];
  const rng = mulberry32(hashString('word-tree:twist:' + key + ':' + vocab));
  const p = twist === 'lock' ? generateLockPuzzle(rng, vocab) : generatePuzzle(twist === 'blitz' ? 'easy' : 'medium', rng, vocab);
  return { key, twist, ...TWISTS[twist], ...p, time: twist === 'blitz' ? 60 : 180, difficulty: twist === 'blitz' ? 'easy' : 'medium' };
}

// ---------- forest run ----------
export const RUN = { startMs: 75000, maxMs: 150000, crownBonusMs: 20000, underParBonusMs: 5000, skipCostMs: 15000 };
/** Difficulty ramp for the endless Forest Run. */
export function runDifficulty(i) {
  if (i < 3) return 'easy';
  if (i < 7) return 'medium';
  return i % 3 === 2 ? 'hard' : 'medium';
}
