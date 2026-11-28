import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDict } from '../js/dict.js';
import { Game } from '../js/engine.js';
import { Bot } from '../js/bots.js';
import { ALL_LEVELS, generatePuzzle, dailyPuzzle, mulberry32 } from '../js/levels.js';

function makeGame(extra = {}) {
  let t = 0;
  const clock = { now: () => t, advance: ms => { t += ms; } };
  const g = new Game({
    root: 'harm', target: 'free', mode: 'race', difficulty: 'medium', timeLimitMs: 60000, now: clock.now,
    players: [
      { id: 'a', name: 'A', powers: { hint: 1, leap: 1, prune: 1, freeze: 1, seed: 1 } },
      { id: 'b', name: 'B', powers: { prune: 1, freeze: 1 } },
    ],
    ...extra,
  });
  g.start();
  return { g, clock };
}

test('dictionary basics', () => {
  const d = getDict(4);
  assert.ok(d.isWord('harm') && d.isWord('free'));
  assert.ok(d.neighbors('harm').includes('farm'));
  assert.equal(d.shortestPath('cold', 'warm').length - 1, 4);
});

test('rules: one letter, same position, no repeats, real words', () => {
  const { g } = makeGame();
  const root = g.nodeByWord('harm');
  assert.equal(g.addWord('a', root.id, 'farm').ok, true);
  assert.match(g.addWord('a', root.id, 'farm').reason, /already/);
  assert.match(g.addWord('a', root.id, 'zzzz').reason, /dictionary/);
  assert.equal(g.addWord('a', root.id, 'mrah').ok, false); // anagram
  assert.equal(g.addWord('a', root.id, 'free').ok, false); // too far
  assert.match(g.addWord('a', null, 'hard').reason ?? 'ok', /ok/);
});

test('auto-parent picks a legal word anywhere on the tree', () => {
  const { g } = makeGame();
  g.addWord('a', null, 'hard');
  const r = g.addWord('b', null, 'herd');
  assert.ok(r.ok);
  assert.equal(g.node(r.node.parentId).word, 'hard');
});

test('2-letter leap needs arming and is consumed', () => {
  const { g } = makeGame();
  assert.equal(g.addWord('a', null, 'hare').ok, true);
  assert.equal(g.addWord('a', null, 'fire').ok, false);
  g.armLeap('a');
  const r = g.addWord('a', null, 'fire');
  assert.ok(r.ok && r.node.leap);
  assert.equal(g.player('a').powers.leap, 0);
});

test('win lights the path root → target', () => {
  const { g } = makeGame();
  for (const w of ['hard', 'herd', 'heed', 'feed', 'fled', 'flee', 'free']) assert.ok(g.addWord('a', null, w).ok, w);
  assert.equal(g.status, 'won');
  assert.deepEqual(g.winPath.map(n => n.word), ['harm', 'hard', 'herd', 'heed', 'feed', 'fled', 'flee', 'free']);
  assert.equal(g.par, 7);
});

test('prune removes only rival unbranched tips; freeze blocks building', () => {
  const { g, clock } = makeGame();
  const farm = g.addWord('b', null, 'farm').node;
  assert.equal(g.usePrune('a', farm.id).ok, true);
  assert.equal(g.words.has('farm'), false);
  const hard = g.addWord('b', null, 'hard').node;
  assert.equal(g.useFreeze('b', hard.id).ok, true);
  assert.equal(g.addWord('a', hard.id, 'herd').ok, false);
  clock.advance(10001); g.tick();
  assert.equal(g.addWord('a', hard.id, 'herd').ok, true);
});

test('timeout in race awards the closest branch', () => {
  const { g, clock } = makeGame();
  g.addWord('a', null, 'hard');
  g.addWord('b', null, 'hare');
  clock.advance(61000); g.tick();
  assert.equal(g.status, 'timeout');
  assert.ok(g.winner);
});

test('hint & seed point toward the crown', () => {
  const { g } = makeGame({ mode: 'coop' });
  const n = g.useHint('a');
  assert.equal(n.word, 'harm');
  const s = g.useSeed('a');
  assert.ok(s && g.dict.isWord(s.word));
});

test('every campaign level is solvable with common words', () => {
  for (const l of ALL_LEVELS) {
    const d = getDict(l.root.length);
    assert.equal(l.root.length, l.target.length, l.id);
    assert.ok(d.isSmart(l.root) && d.isSmart(l.target), `${l.id} endpoints`);
    assert.ok(d.shortestPath(l.root, l.target, { smartOnly: true }), `${l.id} solvable`);
  }
});

test('generator + daily are deterministic and valid', () => {
  for (const diff of ['easy', 'medium', 'hard']) {
    const p = generatePuzzle(diff, mulberry32(42));
    assert.ok(getDict(p.root.length).shortestPath(p.root, p.target));
  }
  assert.deepEqual(dailyPuzzle('2026-11-27'), dailyPuzzle('2026-11-27'));
});

test('bots can finish a co-op round on their own', () => {
  let t = 0;
  const g = new Game({
    root: 'cold', target: 'warm', mode: 'coop', difficulty: 'easy', timeLimitMs: 600000, now: () => t, rng: mulberry32(7),
    players: [{ id: 'x', name: 'X', isBot: true }, { id: 'y', name: 'Y', isBot: true }],
  });
  g.start();
  const bots = [new Bot(g, 'x', 'expert'), new Bot(g, 'y', 'skilled')];
  while (g.status === 'playing' && t < 600000) { t += 100; g.tick(); bots.forEach(b => b.update(t)); }
  assert.equal(g.status, 'won');
});

test('word levels: simple puzzles use basic words and are solvable with simple words', () => {
  for (const diff of ['easy', 'medium', 'hard']) {
    for (let i = 0; i < 4; i++) {
      const p = generatePuzzle(diff, mulberry32(i + 11), 'simple');
      const d = getDict(p.root.length);
      assert.ok(d.basic.has(p.root) && d.basic.has(p.target), `${p.root}>${p.target} endpoints basic`);
      assert.ok(d.shortestPath(p.root, p.target, { within: d.vocab('simple') }), `${p.root}>${p.target} simple route`);
    }
  }
  assert.notDeepEqual(dailyPuzzle('2026-11-27', 'simple'), dailyPuzzle('2026-11-27', 'everyday'));
});

test('word levels: bots in a Simple game play simple words', () => {
  let t = 0;
  const g = new Game({
    root: 'cold', target: 'warm', mode: 'coop', difficulty: 'easy', timeLimitMs: 600000, now: () => t, rng: mulberry32(3), vocab: 'simple',
    players: [{ id: 'x', name: 'X', isBot: true }, { id: 'y', name: 'Y', isBot: true }],
  });
  g.start();
  const bots = [new Bot(g, 'x', 'expert'), new Bot(g, 'y', 'skilled')];
  while (g.status === 'playing' && t < 600000) { t += 100; g.tick(); bots.forEach(b => b.update(t)); }
  assert.equal(g.status, 'won');
  const d = getDict(4);
  const words = [...g.nodes.values()].filter(n => n.owner).map(n => n.word);
  assert.ok(words.every(w => d.vocab('simple').has(w) || w === 'warm'), `non-simple words: ${words.filter(w => !d.core.has(w))}`);
});

test('scoring: words score, combos multiply, bridges and crown pay out', () => {
  const { g, clock } = makeGame({ mode: 'coop' });
  const scores = [];
  g.on('score', e => scores.push(e));
  g.addWord('a', null, 'hard');            // closer to FREE? hard is on the par path -> bridge
  clock.advance(1000); g.addWord('a', null, 'herd');
  clock.advance(9000); g.addWord('a', null, 'heed'); // combo broken
  assert.equal(scores[0].combo, 1);
  assert.equal(scores[1].combo, 2);
  assert.equal(scores[2].combo, 1);
  assert.ok(scores[0].bridge && scores[1].bridge, 'par-path words are bridges');
  assert.equal(scores[1].points, scores[1].base * 2);
  for (const w of ['feed', 'fled', 'flee', 'free']) { clock.advance(500); g.addWord('a', null, w); }
  assert.ok(scores.at(-1).parts.some(([k]) => k === 'crown'));
  assert.equal(g.player('a').score, scores.reduce((s, e) => s + e.points, 0));
});

test('fruit ripens on the tree and goes to whoever builds from it first', () => {
  const { g, clock } = makeGame({ mode: 'coop' });
  let ripe = null;
  g.on('fruit', e => { ripe = e; });
  clock.advance(13000); g.tick();
  assert.ok(ripe, 'fruit spawned');
  const before = g.player('b').score;
  const word = g.openMoves(ripe.node.word)[0];
  const res = g.addWord('b', ripe.node.id, word);
  assert.ok(res.ok);
  assert.equal(g.fruits.has(ripe.node.id), false);
  assert.ok(g.player('b').fruits === 1 && g.player('b').score > before);
});

test('locked-letter twist rejects changing the locked position', () => {
  const { g } = makeGame({ twist: 'lock', lockPos: 0 });
  assert.equal(g.addWord('a', null, 'farm').ok, false);
  assert.equal(g.addWord('a', null, 'hard').ok, true);
});

test('weekly twist + lock puzzles are solvable without touching the lock', async () => {
  const { weeklyTwist, generateLockPuzzle } = await import('../js/levels.js');
  for (let i = 0; i < 5; i++) {
    const p = generateLockPuzzle(mulberry32(i + 1));
    const d = getDict(4);
    const within = new Set([...d.vocab('everyday')].filter(w => w[p.lockPos] === p.root[p.lockPos]));
    assert.ok(d.shortestPath(p.root, p.target, { within }), `${p.root}>${p.target}`);
  }
  assert.deepEqual(weeklyTwist(new Date('2026-11-24')), weeklyTwist(new Date('2026-11-26')));
});

test('timer off: a round with no time limit never times out and grows no time-fruit', () => {
  const { g, clock } = makeGame({ mode: 'coop', timeLimitMs: 0 });
  assert.equal(g.timed, false);
  const kinds = new Set();
  g.on('fruit', (e) => kinds.add(e.fruit.type));
  for (let i = 0; i < 200; i++) { clock.advance(5000); g.tick(); for (const id of [...g.fruits.keys()]) g.fruits.delete(id); }
  assert.equal(g.status, 'playing');
  assert.ok(!kinds.has('time'));
  for (const w of ['hard', 'herd', 'heed', 'feed', 'fled', 'flee', 'free']) g.addWord('a', null, w);
  assert.equal(g.status, 'won');
});
