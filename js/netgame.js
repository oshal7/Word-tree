// Multiplayer state sync. The host runs the real Game; every other player runs a "mirror" Game
// (config.remote = true) that never decides anything on its own. The host sends compact snapshots;
// applySnapshot() diffs them into the mirror and emits the same events the engine would
// ('add', 'remove', 'lock', 'score', 'win', …) so the board, sounds and HUD behave exactly as in solo play.
//
// Player ids: on the wire every player has a global id (gid): 'h' = host, 'p1'…'p4' = guests.
// Locally each device calls itself 'you', so ids are translated with gidOf()/localOf().

/** Host side: collects the transient effects (score pops, prunes…) that happened since the last snapshot. */
export function trackEffects(game, gidOf) {
  const fx = [];
  game.on('score', (e) => fx.push({ k: 'score', g: gidOf(e.player.id), id: e.node.id, points: e.points, combo: e.combo, bridge: e.bridge, fruit: e.fruit, base: e.base, mult: e.mult }));
  game.on('remove', (e) => fx.push({ k: 'prune', id: e.node.id, by: gidOf(e.by.id) }));
  game.on('tension', (e) => fx.push({ k: 'tension', dist: e.dist }));
  game.on('power', (e) => {
    if (e.type === 'leap-unlocked') fx.push({ k: 'leap-unlocked', text: e.text });
    if (e.type === 'leap') fx.push({ k: 'leap', g: gidOf(e.playerId) });
  });
  return { take: () => fx.splice(0, fx.length) };
}

export function snapshot(game, gidOf, fx = [], extra = {}) {
  const now = game.now();
  const gid = (id) => (id == null ? null : gidOf(id));
  return {
    st: game.status, el: game.elapsed, tl: game.timeLimitMs, bd: game.bestDist,
    w: game.winner ? gid(game.winner.id) : null,
    wp: game.winPath ? game.winPath.map(n => n.id) : null,
    cn: game.closestNode ? game.closestNode.id : null,
    n: [...game.nodes.values()].map(n => [n.id, n.word, n.parentId, gid(n.owner),
      (n.leap ? 1 : 0) | (n.isTarget ? 2 : 0) | (n.wasSeed ? 4 : 0),
      n.lockedUntil > now ? Math.round(n.lockedUntil - now) : 0, gid(n.lockedBy)]),
    p: game.players.map(p => ({
      g: gidOf(p.id), placed: p.placed, score: p.score, combo: p.combo, bestCombo: p.bestCombo, bridges: p.bridges,
      steals: p.steals, fruits: p.fruits, bestWarmth: p.bestWarmth, powers: { ...p.powers }, leapArmed: p.leapArmed,
      lpa: Math.round(Math.min(1e9, now - p.lastPlaceAt)),
    })),
    f: [...game.fruits].map(([id, f]) => [id, f.type, Math.max(0, Math.round(f.until - now))]),
    s: game.seeds.map(s => ({ ...s, by: gid(s.by) })),
    fx,
    ...extra,
  };
}

/** Client side: bring the mirror game up to date with a host snapshot, emitting engine events. */
export function applySnapshot(g, s, localOf) {
  const now = g.now();
  const P = (gid) => (gid == null ? null : g.player(localOf(gid)));
  if (g.status === 'playing' || g.status === 'ready') {
    g.startedAt = now - s.el;
    if (g.status === 'ready') g.status = 'playing';
  }
  g.timeLimitMs = s.tl;
  g.bestDist = s.bd;

  for (const sp of s.p) {
    const p = P(sp.g);
    if (!p) continue;
    Object.assign(p, {
      placed: sp.placed, score: sp.score, combo: sp.combo, bestCombo: sp.bestCombo, bridges: sp.bridges, steals: sp.steals,
      fruits: sp.fruits, bestWarmth: sp.bestWarmth, powers: { ...sp.powers }, leapArmed: sp.leapArmed, lastPlaceAt: now - sp.lpa,
    });
  }

  // Removed words (pruned by someone).
  const ids = new Set(s.n.map(r => r[0]));
  for (const n of [...g.nodes.values()]) {
    if (ids.has(n.id) || n.isRoot) continue;
    const parent = g.nodes.get(n.parentId);
    if (parent) parent.children = parent.children.filter(c => c !== n.id);
    g.nodes.delete(n.id);
    g.words.delete(n.word);
    const pr = s.fx.find(f => f.k === 'prune' && f.id === n.id);
    const victim = n.owner ? g.player(n.owner) : null;
    g.emit('remove', { node: n, by: P(pr?.by) || victim || g.players[0], victim });
  }

  // New words, oldest first (parents always come before children).
  const rows = s.n.filter(r => !g.nodes.has(r[0])).sort((a, b) => a[0] - b[0]);
  for (const [id, word, parentId, owner, flags] of rows) {
    const parent = g.nodes.get(parentId);
    if (!parent) continue;
    const node = {
      id, word, parentId, owner: owner == null ? null : localOf(owner), depth: parent.depth + 1, children: [],
      createdAt: now, lockedUntil: 0, lockedBy: null, leap: !!(flags & 1), isTarget: !!(flags & 2), wasSeed: !!(flags & 4),
    };
    g.nodes.set(id, node);
    g.words.set(word, id);
    parent.children.push(id);
    g.nextId = Math.max(g.nextId, id + 1);
    if (node.wasSeed) g.seeds = g.seeds.filter(x => x.word !== word);
    g.lastGrowthAt = now;
    g.emit('add', { node, player: P(owner) });
  }

  // Frozen words.
  for (const [id, , , , , lockLeft, lockedBy] of s.n) {
    const n = g.nodes.get(id);
    if (!n) continue;
    const locked = n.lockedUntil > now;
    if (lockLeft > 0) {
      n.lockedUntil = now + lockLeft; n.lockedBy = lockedBy == null ? null : localOf(lockedBy);
      if (!locked) g.emit('lock', { node: n, by: g.player(n.lockedBy) || g.players[0] });
    } else if (n.lockedUntil) {
      n.lockedUntil = 0; n.lockedBy = null;
      g.emit('unlock', { node: n });
    }
  }

  // Effects (score pops, combos, bridges, tension…).
  for (const f of s.fx) {
    if (f.k === 'score' && g.node(f.id)) {
      g.emit('score', { player: P(f.g), node: g.node(f.id), points: f.points, combo: f.combo, bridge: f.bridge, fruit: f.fruit, base: f.base, mult: f.mult, parts: [] });
    } else if (f.k === 'tension') g.emit('tension', { dist: f.dist });
    else if (f.k === 'leap-unlocked') g.emit('power', { type: 'leap-unlocked', text: f.text });
    else if (f.k === 'leap') g.emit('power', { type: 'leap', playerId: localOf(f.g) });
  }

  // Fruit.
  const fr = new Map(s.f.map(([id, type, left]) => [id, { type, until: now + left }]));
  for (const id of [...g.fruits.keys()]) if (!fr.has(id)) { g.fruits.delete(id); g.emit('fruit-gone', { nodeId: id }); }
  for (const [id, f] of fr) {
    if (!g.fruits.has(id) && g.node(id)) { g.fruits.set(id, f); g.emit('fruit', { node: g.node(id), fruit: f }); }
    else if (g.fruits.has(id)) g.fruits.get(id).until = f.until;
  }

  // Seed stepping stones.
  for (const seed of s.s) {
    if (g.seeds.some(x => x.word === seed.word)) continue;
    const local = { ...seed, by: seed.by == null ? null : localOf(seed.by) };
    g.seeds.push(local);
    g.emit('seed', { playerId: local.by, seed: local });
  }

  // End of round.
  if (s.st === 'won' && g.status !== 'won') {
    g.status = 'won';
    g.endedAt = g.startedAt + s.el;
    g.winner = P(s.w);
    g.winPath = (s.wp || []).map(id => g.node(id)).filter(Boolean);
    const t = g.winPath.at(-1);
    if (t) t.isTarget = true;
    g.emit('win', { player: g.winner, path: g.winPath });
  } else if (s.st === 'timeout' && g.status !== 'timeout') {
    g.status = 'timeout';
    g.endedAt = g.startedAt + s.el;
    g.winner = P(s.w);
    g.winPath = s.wp ? s.wp.map(id => g.node(id)).filter(Boolean) : null;
    g.closestNode = s.cn ? g.node(s.cn) : null;
    g.emit('timeout', { winner: g.winner });
  }
}
