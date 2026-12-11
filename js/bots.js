// Bot players: simulated teammates (Co-op Swarm) and rivals (Branch Race).
// Bots only "know" common words, see a limited slice of options each turn, and take
// human-like thinking time, so they feel like players rather than solvers.

export const BOT_SKILL = {
  sprout:  { label: 'Sprout',  think: [6500, 10000], greed: 0.30, vision: 0.35 },
  rookie:  { label: 'Rookie',  think: [4500, 7500],  greed: 0.45, vision: 0.45 },
  skilled: { label: 'Skilled', think: [3200, 5500],  greed: 0.62, vision: 0.6 },
  expert:  { label: 'Expert',  think: [2200, 4000],  greed: 0.78, vision: 0.75 },
};

export const BOT_NAMES = ['Mira', 'Juno', 'Ravi', 'Kai', 'Odile', 'Bram', 'Suki', 'Tomas', 'Lena', 'Pip', 'Ines', 'Arlo'];
/** Every bot keeps one identity everywhere: its name tells you its skill (Pip is always a Sprout, Odile always an Expert). */
export const NAMES_BY_SKILL = {
  sprout: ['Pip', 'Lena', 'Arlo'],
  rookie: ['Juno', 'Mira', 'Suki'],
  skilled: ['Ravi', 'Kai', 'Bram'],
  expert: ['Odile', 'Ines', 'Tomas'],
};
/** Names for a list of bots ({skill, name?}), unique within the game, picked by skill. */
export function botNames(bots) {
  const used = new Set(bots.map(b => b.name).filter(Boolean));
  return bots.map((b) => {
    if (b.name) return b.name;
    const pool = NAMES_BY_SKILL[b.skill] || BOT_NAMES;
    const n = pool.find(x => !used.has(x)) || BOT_NAMES.find(x => !used.has(x)) || 'Bot';
    used.add(n);
    return n;
  });
}

/**
 * Personalities: a small play-style quirk + a few lines they say in the ticker (races & duels).
 * Characters are remembered far more than difficulty numbers.
 */
export const PERSONAS = {
  Mira:  { trait: 'friendly', tag: 'the Gardener', lines: { steal: ['Sharing is caring 🌱', 'Hope you don\'t mind!'], bridge: ['Ooh, getting warm!'], win: ['Good game! 🌸'], hit: ['Oops — my poor word!'] } },
  Juno:  { trait: 'explorer', tag: 'the Wanderer', lines: { steal: ['Ooh, a branch — mind if I…?'], bridge: ['Huh, that worked!'], win: ['I wandered right into it! 🧭'], hit: ['I was exploring that!'] } },
  Ravi:  { trait: 'thief', tag: 'the Branch Thief', lines: { steal: ['Thanks for the branch! 😏', 'Mine now.', 'You grew it, I\'ll finish it.'], bridge: ['Too easy.'], win: ['Stolen fair and square 🦊'], hit: ['Hey! I stole that first!'] } },
  Kai:   { trait: 'fast', tag: 'the Speedster', lines: { steal: ['Faster than you! ⚡'], bridge: ['Zoom zoom.'], win: ['Too quick for you ⚡'], hit: ['Rude!'] } },
  Odile: { trait: 'pruner', tag: 'the Sharp', lines: { steal: ['Mine now.'], bridge: ['Closing in.'], win: ['Sharp as ever ✨'], hit: ['How dare you.'] } },
  Pip:   { trait: 'sleepy', tag: 'the Sleepy One', lines: { steal: ['Oh, was that yours? 😴'], bridge: ['Huh, that worked?'], win: ['Wait… I won? 😴'], hit: ['zzz… hey!'] } },
};

const TRAIT = {
  fast:     { think: 0.8 },
  sleepy:   { think: 1.35, greed: 0.8 },
  explorer: { greed: 0.6 },
  thief:    { steal: true },
  pruner:   { prune: 0.9 },
};

export class Bot {
  constructor(game, playerId, skill = 'rookie', { onFocus, trait } = {}) {
    this.game = game;
    this.id = playerId;
    const base = BOT_SKILL[skill] || BOT_SKILL.rookie;
    this.trait = TRAIT[trait] || {};
    const k = this.trait.think || 1;
    this.skill = { ...base, think: [base.think[0] * k, base.think[1] * k], greed: base.greed * (this.trait.greed || 1) };
    this.onFocus = onFocus || (() => {});
    this.plan = null;
    this.nextAt = 0;
  }

  get me() { return this.game.player(this.id); }
  rand(a, b) { return a + this.game.rng() * (b - a); }

  /** Call every frame with the current time. */
  update(t) {
    const g = this.game;
    if (g.status !== 'playing') { if (this.plan) { this.plan = null; this.onFocus(this.id, null); } return; }
    if (!this.nextAt) { this.nextAt = t + this.rand(1200, 3000); return; }
    if (!this.plan) {
      if (t < this.nextAt) return;
      this.plan = this.decide();
      if (!this.plan) { this.nextAt = t + 1500; return; }
      // Telegraph intent: the bot's cursor sits on the word it is working from.
      this.plan.at = t + this.rand(...this.skill.think) * (this.plan.kind === 'word' ? 1 : 0.4);
      this.onFocus(this.id, this.plan.nodeId, this.plan.kind);
      return;
    }
    if (t < this.plan.at) {
      // Abort if the plan was invalidated (node pruned, word taken, node frozen).
      const n = g.node(this.plan.nodeId);
      if (!n || !g.canBuildOn(this.id, n) || (this.plan.word && g.words.has(this.plan.word))) {
        this.plan = null; this.onFocus(this.id, null); this.nextAt = t + 600;
      }
      return;
    }
    const plan = this.plan;
    this.plan = null;
    this.onFocus(this.id, null);
    if (plan.kind === 'word') {
      const res = g.addWord(this.id, plan.nodeId, plan.word);
      if (!res.ok) { this.nextAt = t + 500; return; }
    } else if (plan.kind === 'prune') {
      g.usePrune(this.id, plan.nodeId);
    } else if (plan.kind === 'freeze') {
      g.useFreeze(this.id, plan.nodeId);
    }
    this.nextAt = t + this.rand(300, 900);
  }

  // Bots steer by distances through the round's word level, falling back to true distance.
  dist(word) { const g = this.game; return g.levelDist.get(word) ?? ((g.targetDist.get(word) ?? 96) + 3); }

  decide() {
    const g = this.game;
    const me = this.me;
    const nodes = [...g.nodes.values()].filter(n => g.canBuildOn(this.id, n));
    if (!nodes.length) return null;

    if (g.mode === 'race') {
      // Defensive / aggressive powers.
      if (me.powers.prune > 0 && g.rng() < (this.trait.prune || 0.5)) {
        const threat = [...g.nodes.values()].find(n => n.owner && n.owner !== this.id && !n.children.length &&
          !n.lockedUntil && this.dist(n.word) <= 2);
        if (threat) return { kind: 'prune', nodeId: threat.id };
      }
      if (me.powers.freeze > 0 && g.rng() < 0.6) {
        const mine = [...g.nodes.values()].find(n => n.owner === this.id && !n.lockedUntil && this.dist(n.word) <= 2);
        if (mine) return { kind: 'freeze', nodeId: mine.id };
      }
    }

    // Choose a parent: greedy bots go for the closest node, others wander by warmth.
    // Bots only play words from the round's word level (Simple / Everyday / Advanced), preferring
    // the most basic words on Simple. Only if no word on the tree has such a move do they reach
    // for everyday words, so they never get stuck.
    // Respect the "locked letter" twist: never change the locked position.
    const lockOk = (w) => g.lockPos == null || w[g.lockPos] === g.root[g.lockPos];
    const open = (n, within) => g.dict.neighbors(n.word, { within }).filter(w => !g.words.has(w) && lockOk(w));
    const score = (fallback) => nodes.map(n => {
      let moves = fallback ? open(n, g.dict.smart) : g.preferred ? open(n, g.preferred) : [];
      if (!moves.length && !fallback) moves = open(n, g.vocab);
      return { n, moves, d: this.dist(n.word) };
    }).filter(s => s.moves.length);
    let scored = score(false);
    if (!scored.length) scored = score(true);
    if (!scored.length) return null;

    const greedy = g.rng() < this.skill.greed;
    let pick;
    if (greedy) {
      scored.sort((a, b) => a.d - b.d || this.ownBias(b.n) - this.ownBias(a.n));
      // Not perfect: choose among the top few.
      pick = scored[Math.floor(g.rng() * Math.min(3, scored.length))];
    } else {
      const weights = scored.map(s => 1 + g.warmth(s.n.word) * 1.5 + this.ownBias(s.n) * 2 + (s.n.depth === 0 ? 0.5 : 0));
      let r = g.rng() * weights.reduce((a, b) => a + b, 0);
      pick = scored[scored.length - 1];
      for (let i = 0; i < scored.length; i++) { r -= weights[i]; if (r <= 0) { pick = scored[i]; break; } }
    }

    // Limited vision: the bot only "thinks of" some of the possible words.
    let seen = pick.moves.filter(() => g.rng() < this.skill.vision);
    if (!seen.length) seen = [pick.moves[Math.floor(g.rng() * pick.moves.length)]];
    if (pick.moves.includes(g.target) && g.rng() < 0.5 + this.skill.vision / 2) seen.push(g.target);

    let word;
    if (seen.includes(g.target)) word = g.target;
    else if (greedy) {
      seen.sort((a, b) => this.dist(a) - this.dist(b));
      word = seen[0];
    } else word = seen[Math.floor(g.rng() * seen.length)];
    return { kind: 'word', nodeId: pick.n.id, word };
  }

  ownBias(n) {
    if (this.game.mode !== 'race') return 0;
    // Thieves prefer building on other players' words.
    if (this.trait.steal) return n.owner && n.owner !== this.id ? 1.5 : 0;
    return n.owner === this.id ? 1 : 0;
  }
}
