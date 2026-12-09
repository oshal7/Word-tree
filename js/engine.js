// Word Tree game engine. Pure logic, no DOM. Deterministic given a clock + rng,
// so it can run in the browser, in tests, or later on an authoritative server.
import { getDict, hamming, matches } from './dict.js';

export const DIFFICULTY = {
  easy:   { label: 'Easy',   warmth: true,  leapMode: 'one' },
  medium: { label: 'Medium', warmth: true,  leapMode: 'one' },
  hard:   { label: 'Hard',   warmth: false, leapMode: 'one' },
};

export const POWER_INFO = {
  hint:   { name: 'Hint Pulse',     key: 'H', desc: 'Highlights the most promising open word on the tree.' },
  leap:   { name: '2-Letter Leap',  key: 'L', desc: 'Your next word may change two letters at once.' },
  seed:   { name: 'Seed Drop',      key: 'S', desc: 'Reveals a stepping-stone word floating mid-board.' },
  prune:  { name: 'Prune',          key: 'P', desc: "Remove a rival's unbranched tip word." },
  freeze: { name: 'Freeze',         key: 'F', desc: 'Lock one of your words for 10s so rivals cannot build on it.' },
};

export const FREEZE_MS = 10000;

// ---- Scoring -------------------------------------------------------------
// Every word scores, so even a lost race leaves a score to beat:
//   10 per word · +5 per letter that newly matches the Crown · +25 BRIDGE (the tree's
//   closest branch gets a step nearer the Crown) · +5 for building on a rival's branch ·
//   +100 for the Crown. Words placed within COMBO_MS of your previous word build a combo
//   that multiplies the points (×2 … ×5).
export const COMBO_MS = 4000;
export const SCORE = { word: 10, warm: 5, bridge: 25, steal: 5, crown: 100, maxCombo: 5 };

// Fruit ripens on random words now and then; whoever builds from that word first collects it.
export const FRUIT = {
  points: { icon: '🍎', label: '+50 points' },
  hint: { icon: '🍐', label: '+1 Hint' },
  time: { icon: '🍊', label: '+10 seconds' },
};
const FRUIT_LIFE_MS = 15000;

class Emitter {
  constructor() { this.handlers = new Map(); }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }
  emit(type, payload) {
    for (const fn of this.handlers.get(type) || []) fn(payload);
    for (const fn of this.handlers.get('*') || []) fn(type, payload);
  }
}

/**
 * config: {
 *   root, target, mode: 'coop'|'race'|'solo', difficulty: 'easy'|'medium'|'hard',
 *   timeLimitMs, players: [{id, name, color, isBot, powers:{hint,leap,seed,prune,freeze}}],
 *   now?: () => ms, rng?: () => [0,1)
 * }
 */
export class Game extends Emitter {
  constructor(config) {
    super();
    const root = config.root.toLowerCase();
    const target = config.target.toLowerCase();
    if (root.length !== target.length) throw new Error('Root and target must be the same length');
    this.cfg = config;
    this.len = root.length;
    this.dict = getDict(this.len);
    this.root = root;
    this.target = target;
    this.mode = config.mode || 'coop';
    this.difficulty = config.difficulty || 'easy';
    this.rules = DIFFICULTY[this.difficulty];
    this.now = config.now || (() => Date.now());
    this.rng = config.rng || Math.random;
    this.timeLimitMs = config.timeLimitMs ?? 180000;
    this.remote = !!config.remote;

    this.players = config.players.map(p => ({
      placed: 0, bestWarmth: 0, score: 0, combo: 0, bestCombo: 0, lastPlaceAt: -1e9, bridges: 0, steals: 0, fruits: 0, ...p,
      powers: { hint: 0, leap: 0, seed: 0, prune: 0, freeze: 0, ...(p.powers || {}) },
      leapArmed: false,
    }));
    this.nextId = 1;
    this.nodes = new Map();
    this.words = new Map(); // word -> nodeId
    this.seeds = []; // {word, by}
    this.status = 'ready';
    this.winner = null;
    this.winPath = null;

    // Par: shortest path with every valid word. Also a "smart" example route for the results screen.
    // Word level ('simple' | 'everyday' | 'advanced'): which words bots, hints, seeds and the shown
    // solution use. Players may always type any valid word.
    this.vocabLevel = config.vocab || 'everyday';
    this.vocab = this.dict.vocab(this.vocabLevel);
    // On Simple, bots / seeds / the shown solution prefer the most basic words when one fits.
    this.preferred = this.vocabLevel === 'simple' ? this.dict.basic : null;

    // Par: shortest path with every valid word. Shown solution prefers the word level's own words.
    const fullPath = this.dict.shortestPath(root, target) || null;
    this.par = fullPath ? fullPath.length - 1 : Infinity;
    const basicPath = this.preferred && this.dict.shortestPath(root, target, { within: this.preferred });
    let levelPath = this.dict.shortestPath(root, target, { within: this.vocab });
    if (basicPath && levelPath && basicPath.length === levelPath.length) levelPath = basicPath;
    this.parPath = levelPath && levelPath.length === fullPath?.length ? levelPath : fullPath;
    this.levelPath = levelPath; // may be longer than par when rare words give a shortcut
    this.targetDist = this.dict.distancesFrom(target); // true distances, used to judge closeness
    this.levelDist = this.dict.distancesFrom(target, { within: this.vocab }); // distances using word-level words only

    // Weekly twists: 'blitz' (short & double points), 'fog' (UI hides old words), 'lock' (one letter can't change).
    this.twist = config.twist || null;
    this.lockPos = this.twist === 'lock' ? (config.lockPos ?? null) : null;
    this.fruitOn = config.fruit !== false;
    this.fruits = new Map(); // nodeId -> {type, until}

    const rootNode = this._makeNode(root, null, null);
    rootNode.isRoot = true;
    this.bestDist = this.targetDist.get(root) ?? 99; // the tree's closest approach to the Crown
  }

  // ---------- lifecycle ----------
  start() {
    this.status = 'playing';
    this.startedAt = this.now();
    this.lastGrowthAt = this.startedAt;
    this.stallGranted = false;
    this.nextFruitAt = this.startedAt + 6000 + this.rng() * 6000;
    this.emit('start', {});
  }
  get elapsed() {
    if (this.startedAt == null) return 0;
    return (this.endedAt ?? this.now()) - this.startedAt;
  }
  get remaining() { return Math.max(0, this.timeLimitMs - this.elapsed); }
  isOver() { return this.status === 'won' || this.status === 'timeout'; }
  /** false = relaxed round with no clock (timeLimitMs 0): it only ends when someone reaches the Crown. */
  get timed() { return this.timeLimitMs > 0; }

  /** Advance timers. Call regularly (e.g. each animation frame). */
  tick() {
    // A multiplayer mirror (config.remote) never decides anything: the host's snapshots drive it.
    if (this.status !== 'playing' || this.remote) return;
    const t = this.now();
    for (const n of this.nodes.values()) {
      if (n.lockedUntil && n.lockedUntil <= t) {
        n.lockedUntil = 0; n.lockedBy = null;
        this.emit('unlock', { node: n });
      }
    }
    // Easy: a free 2-Letter Leap for every human after 15s with no growth on the tree.
    if (this.rules.leapMode === 'stall' && !this.stallGranted && t - this.lastGrowthAt >= this.rules.stallMs) {
      this.stallGranted = true;
      for (const p of this.players) if (!p.isBot) p.powers.leap += 1;
      this.emit('power', { type: 'leap-unlocked', text: 'The tree is stalling — a free 2-Letter Leap has sprouted!' });
    }
    this._tickFruit(t);
    if (this.timeLimitMs && this.elapsed >= this.timeLimitMs) this._timeout();
  }

  _tickFruit(t) {
    if (!this.fruitOn) return;
    for (const [id, f] of this.fruits) {
      if (f.until <= t || !this.nodes.has(id)) { this.fruits.delete(id); this.emit('fruit-gone', { nodeId: id }); }
    }
    if (t < this.nextFruitAt) return;
    this.nextFruitAt = t + 9000 + this.rng() * 8000;
    if (this.fruits.size >= 2) return;
    const spots = [...this.nodes.values()].filter(n => !n.isTarget && !this.fruits.has(n.id) && this.openMoves(n.word).length >= 2);
    if (!spots.length) return;
    const node = spots[Math.floor(this.rng() * spots.length)];
    const types = this.mode === 'race' || !this.timed ? ['points', 'points', 'hint'] : ['points', 'hint', 'time', 'time'];
    const type = types[Math.floor(this.rng() * types.length)];
    const fruit = { type, until: t + FRUIT_LIFE_MS };
    this.fruits.set(node.id, fruit);
    this.emit('fruit', { node, fruit });
  }

  /** The tree's closest branch, in steps to the Crown (0 once won). */
  get frontier() { return this.status === 'won' ? 0 : this.bestDist; }

  /**
   * Near-miss report for the results screen: the open word that was one letter from the
   * Crown for the longest time (or the closest branch if none got that far).
   */
  nearMiss() {
    const end = this.endedAt ?? this.now();
    let best = null;
    for (const n of this.nodes.values()) {
      if (n.isTarget) continue;
      const d = this.targetDist.get(n.word) ?? 99;
      const openFor = end - n.createdAt;
      if (!best || d < best.d || (d === best.d && openFor > best.openFor)) best = { node: n, d, openFor };
    }
    if (!best) return null;
    const path = this.dict.shortestPath(best.node.word, this.target, { within: this.vocab })
      || this.dict.shortestPath(best.node.word, this.target);
    return { ...best, path };
  }

  _timeout() {
    this.status = 'timeout';
    this.endedAt = this.startedAt + this.timeLimitMs;
    let winner = null;
    if (this.mode === 'race') {
      // Closest branch wins: lowest true distance to target, then most placed words.
      let best = null;
      for (const n of this.nodes.values()) {
        if (!n.owner) continue;
        const d = this.targetDist.get(n.word) ?? 99;
        if (!best || d < best.d || (d === best.d && n.createdAt < best.n.createdAt)) best = { n, d };
      }
      if (best) {
        winner = this.player(best.n.owner);
        this.winPath = this.pathTo(best.n.id);
        this.closestNode = best.n;
      }
    }
    this.winner = winner;
    this.emit('timeout', { winner });
  }

  // ---------- queries ----------
  player(id) { return this.players.find(p => p.id === id); }
  node(id) { return this.nodes.get(id); }
  nodeByWord(w) { const id = this.words.get(w); return id ? this.nodes.get(id) : null; }
  warmth(word) { return matches(word, this.target); }
  showWarmth() { return this.rules.warmth; }

  pathTo(id) {
    const path = [];
    let n = this.nodes.get(id);
    while (n) { path.push(n); n = n.parentId ? this.nodes.get(n.parentId) : null; }
    return path.reverse();
  }

  /** Open single-letter moves from a node (unused valid words). */
  openMoves(word) {
    return this.dict.neighbors(word).filter(w => !this.words.has(w));
  }
  isDeadEnd(node) {
    if (node.isTarget) return false;
    return this.openMoves(node.word).length === 0;
  }
  canBuildOn(playerId, node) {
    if (!node || node.isTarget) return false;
    if (node.lockedUntil && node.lockedUntil > this.now() && node.lockedBy !== playerId) return false;
    return true;
  }

  /** Nodes that `word` could legally attach to for this player. */
  candidateParents(playerId, word, { leap = false } = {}) {
    const out = [];
    for (const n of this.nodes.values()) {
      if (!this.canBuildOn(playerId, n)) continue;
      const d = hamming(n.word, word);
      if (d === 1 || (leap && d === 2)) out.push(n);
    }
    return out;
  }

  /** Validate a move without applying it. Returns {ok, reason, parent}. */
  check(playerId, parentId, raw, { leap = false } = {}) {
    const word = String(raw || '').trim().toLowerCase();
    if (this.status !== 'playing') return { ok: false, reason: 'The round is not running.' };
    if (word.length !== this.len) return { ok: false, reason: `Words must be ${this.len} letters.` };
    if (!/^[a-z]+$/.test(word)) return { ok: false, reason: 'Letters only, please.' };
    if (this.words.has(word)) return { ok: false, reason: `${word.toUpperCase()} is already on the tree.` };
    if (this.lockPos != null && word[this.lockPos] !== this.root[this.lockPos]) {
      return { ok: false, reason: `The ${this.root[this.lockPos].toUpperCase()} in position ${this.lockPos + 1} is locked this round.` };
    }
    if (!this.dict.isWord(word)) return { ok: false, reason: `${word.toUpperCase()} isn't in our dictionary.` };
    let parent = parentId ? this.nodes.get(parentId) : null;
    if (parent) {
      if (!this.canBuildOn(playerId, parent)) return { ok: false, reason: `${parent.word.toUpperCase()} is frozen by a rival.` };
      const d = hamming(parent.word, word);
      if (d === 2 && !leap) return { ok: false, reason: `That changes 2 letters — arm a 2-Letter Leap to do that.`, parent };
      if (d !== 1 && !(leap && d === 2)) {
        // Fall back to any other legal parent so typing stays fluid.
        const alt = this._bestParent(playerId, word, leap);
        if (!alt) return { ok: false, reason: `${word.toUpperCase()} must change exactly ${leap ? 'one or two letters' : 'one letter'} of a word on the tree.` };
        parent = alt;
      }
    } else {
      parent = this._bestParent(playerId, word, leap);
      if (!parent) {
        const two = this._bestParent(playerId, word, true);
        if (two && !leap) return { ok: false, reason: `That's a 2-letter jump from ${two.word.toUpperCase()} — needs a 2-Letter Leap.` };
        return { ok: false, reason: `${word.toUpperCase()} isn't one letter away from any open word.` };
      }
    }
    return { ok: true, word, parent, leapUsed: hamming(parent.word, word) === 2 };
  }

  _bestParent(playerId, word, leap) {
    const c = this.candidateParents(playerId, word, { leap });
    if (!c.length) return null;
    // Prefer single-letter parents, then the player's own, then the newest.
    c.sort((a, b) =>
      (hamming(a.word, word) - hamming(b.word, word)) ||
      ((b.owner === playerId) - (a.owner === playerId)) ||
      (b.createdAt - a.createdAt));
    return c[0];
  }

  // ---------- actions ----------
  /** Attach a word. parentId may be null (auto-pick). */
  addWord(playerId, parentId, raw) {
    const p = this.player(playerId);
    const leap = !!(p && p.leapArmed && p.powers.leap > 0);
    const res = this.check(playerId, parentId, raw, { leap });
    if (!res.ok) {
      this.emit('reject', { playerId, word: String(raw).toLowerCase(), reason: res.reason });
      return res;
    }
    if (res.leapUsed) { p.powers.leap -= 1; p.leapArmed = false; this.emit('power', { type: 'leap', playerId }); }
    const node = this._makeNode(res.word, res.parent.id, playerId);
    node.leap = res.leapUsed;
    const scored = this._score(p, node, res.parent);
    p.placed++;
    p.bestWarmth = Math.max(p.bestWarmth, this.warmth(node.word));
    this.lastGrowthAt = this.now();
    this.stallGranted = false;
    const seedIdx = this.seeds.findIndex(s => s.word === node.word);
    if (seedIdx >= 0) { this.seeds.splice(seedIdx, 1); node.wasSeed = true; }
    this.emit('add', { node, player: p });
    this.emit('score', scored);
    if (scored.bridge) this.emit('tension', { dist: this.bestDist });
    if (node.word === this.target) {
      node.isTarget = true;
      this.status = 'won';
      this.endedAt = this.now();
      this.winner = p;
      this.winPath = this.pathTo(node.id);
      this.emit('win', { player: p, path: this.winPath });
    }
    return { ok: true, node };
  }

  _score(p, node, parent) {
    const t = this.now();
    const parts = [];
    let pts = SCORE.word;
    parts.push(['word', SCORE.word]);
    const gain = this.warmth(node.word) - this.warmth(parent.word);
    if (gain > 0) { pts += gain * SCORE.warm; parts.push(['warmer', gain * SCORE.warm]); }
    const d = this.targetDist.get(node.word) ?? 99;
    let bridge = false;
    if (d < this.bestDist && node.word !== this.target) {
      bridge = true; this.bestDist = d; p.bridges++;
      pts += SCORE.bridge; parts.push(['bridge', SCORE.bridge]);
    }
    if (node.word === this.target) { this.bestDist = 0; pts += SCORE.crown; parts.push(['crown', SCORE.crown]); }
    if (this.mode === 'race' && parent.owner && parent.owner !== p.id) { p.steals++; pts += SCORE.steal; parts.push(['steal', SCORE.steal]); }
    // Fruit on the parent word goes to whoever builds from it first.
    let fruit = null;
    const f = this.fruits.get(parent.id);
    if (f) {
      fruit = f.type;
      this.fruits.delete(parent.id);
      p.fruits++;
      if (f.type === 'points') { pts += 50; parts.push(['fruit', 50]); }
      if (f.type === 'hint') p.powers.hint += 1;
      if (f.type === 'time' && this.timeLimitMs) this.timeLimitMs += 10000;
    }
    p.combo = t - p.lastPlaceAt <= COMBO_MS ? Math.min(SCORE.maxCombo, p.combo + 1) : 1;
    p.bestCombo = Math.max(p.bestCombo, p.combo);
    p.lastPlaceAt = t;
    let mult = p.combo;
    if (this.twist === 'blitz') mult *= 2;
    const points = pts * mult;
    p.score += points;
    return { player: p, node, points, base: pts, combo: p.combo, mult, parts, bridge, fruit };
  }

  armLeap(playerId, on = true) {
    const p = this.player(playerId);
    if (!p || p.powers.leap <= 0) return false;
    p.leapArmed = on;
    this.emit('power', { type: on ? 'leap-armed' : 'leap-disarmed', playerId });
    return true;
  }

  /** Best open node by true remaining distance (blocked by words already on the tree). */
  bestOpenNode(playerId = null) {
    let best = null;
    const dist = this.levelDist;
    const full = this.targetDist;
    for (const n of this.nodes.values()) {
      if (playerId && !this.canBuildOn(playerId, n)) continue;
      if (this.isDeadEnd(n)) continue;
      // Remaining distance: one step to an unused neighbour, then static distance from there.
      let d = Infinity;
      // Prefer routes through word-level words; fall back to any valid word (counted as a little longer).
      for (const w of this.openMoves(n.word)) d = Math.min(d, 1 + (dist.get(w) ?? ((full.get(w) ?? Infinity) + 2)));
      if (d === Infinity) continue;
      if (!best || d < best.d || (d === best.d && this.warmth(n.word) > this.warmth(best.n.word))) best = { n, d };
    }
    return best;
  }

  /**
   * Hint for any moment: the most promising word to build from and the best one-letter move from it.
   * Returns { node, word, pos, steps } (pos = the letter to change) or null.
   */
  suggestMove(playerId = null) {
    const best = this.bestOpenNode(playerId);
    if (!best) return null;
    const n = best.n;
    let word = null, wd = Infinity;
    for (const w of this.openMoves(n.word)) {
      let d = this.levelDist.get(w) ?? ((this.targetDist.get(w) ?? Infinity) + 2);
      if (this.preferred && !this.preferred.has(w)) d += 0.5; // Simple words first on the Simple level
      if (d < wd) { wd = d; word = w; }
    }
    if (!word) return null;
    const pos = [...n.word].findIndex((c, i) => c !== word[i]);
    return { node: n, word, pos, steps: best.d };
  }

  useHint(playerId) {
    const p = this.player(playerId);
    if (this.status !== 'playing' || !p || p.powers.hint <= 0) return null;
    const best = this.bestOpenNode(playerId);
    if (!best) return null;
    p.powers.hint -= 1;
    this.emit('hint', { playerId, node: best.n, steps: best.d });
    return best.n;
  }

  useSeed(playerId) {
    const p = this.player(playerId);
    if (this.status !== 'playing' || !p || p.powers.seed <= 0) return null;
    const best = this.bestOpenNode(playerId);
    if (!best) return null;
    // A stepping stone roughly halfway between the most promising node and the crown.
    const blockedNow = new Set(this.words.keys());
    const path = (this.preferred && this.dict.shortestPath(best.n.word, this.target, { within: this.preferred, blocked: blockedNow }))
      || this.dict.shortestPath(best.n.word, this.target, { within: this.vocab, blocked: blockedNow })
      || this.dict.shortestPath(best.n.word, this.target, { blocked: new Set(this.words.keys()) });
    if (!path || path.length < 3) return null;
    const mid = path[Math.max(1, Math.floor((path.length - 1) / 2))];
    if (this.words.has(mid) || this.seeds.some(s => s.word === mid)) return null;
    p.powers.seed -= 1;
    const seed = { word: mid, by: playerId, depth: best.n.depth + path.indexOf(mid), stepsToCrown: path.length - 1 - path.indexOf(mid) };
    this.seeds.push(seed);
    this.emit('seed', { playerId, seed });
    return seed;
  }

  usePrune(playerId, nodeId) {
    const p = this.player(playerId);
    const n = this.nodes.get(nodeId);
    if (this.status !== 'playing' || !p || p.powers.prune <= 0) return { ok: false, reason: 'No Prune left.' };
    if (this.mode !== 'race') return { ok: false, reason: 'Prune is a Branch Race power.' };
    if (!n || n.isRoot) return { ok: false, reason: 'Pick a rival word to prune.' };
    if (n.owner === playerId) return { ok: false, reason: "You can't prune your own word." };
    if (n.children.length) return { ok: false, reason: 'Only unbranched tip words can be pruned.' };
    if (n.lockedUntil && n.lockedUntil > this.now()) return { ok: false, reason: 'That word is frozen.' };
    p.powers.prune -= 1;
    const parent = this.nodes.get(n.parentId);
    parent.children = parent.children.filter(c => c !== n.id);
    this.nodes.delete(n.id);
    this.words.delete(n.word);
    const victim = this.player(n.owner);
    if (victim) victim.placed = Math.max(0, victim.placed - 1);
    this.emit('remove', { node: n, by: p, victim });
    return { ok: true };
  }

  useFreeze(playerId, nodeId) {
    const p = this.player(playerId);
    const n = this.nodes.get(nodeId);
    if (this.status !== 'playing' || !p || p.powers.freeze <= 0) return { ok: false, reason: 'No Freeze left.' };
    if (this.mode !== 'race') return { ok: false, reason: 'Freeze is a Branch Race power.' };
    if (!n || n.owner !== playerId) return { ok: false, reason: 'Freeze one of your own words.' };
    if (n.lockedUntil > this.now()) return { ok: false, reason: 'Already frozen.' };
    p.powers.freeze -= 1;
    n.lockedUntil = this.now() + FREEZE_MS;
    n.lockedBy = playerId;
    this.emit('lock', { node: n, by: p });
    return { ok: true };
  }

  // ---------- internals ----------
  _makeNode(word, parentId, owner) {
    const parent = parentId ? this.nodes.get(parentId) : null;
    const node = {
      id: this.nextId++, word, parentId, owner,
      depth: parent ? parent.depth + 1 : 0,
      children: [], createdAt: this.now(), lockedUntil: 0, lockedBy: null,
    };
    this.nodes.set(node.id, node);
    this.words.set(word, node.id);
    if (parent) parent.children.push(node.id);
    return node;
  }
}
