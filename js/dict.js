// Dictionary + word graph utilities. Pure module: works in the browser and in Node.
import { WORDS } from '../data/words.js';

const cache = new Map();

/** Number of positions where a and b differ (same length assumed). */
export function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/** Index of letters in `w` that sit in the right place compared to `target`. */
export function matches(w, target) {
  let m = 0;
  for (let i = 0; i < w.length; i++) if (w[i] === target[i]) m++;
  return m;
}

/** Positions where child differs from parent. */
export function changedPositions(parent, child) {
  const out = [];
  for (let i = 0; i < child.length; i++) if (parent[i] !== child[i]) out.push(i);
  return out;
}

export function getDict(len) {
  if (cache.has(len)) return cache.get(len);
  const src = WORDS[len];
  if (!src) throw new Error(`No ${len}-letter dictionary`);
  const split = s => (s ? s.split(' ') : []);
  const core = new Set(split(src.core));
  const smart = new Set([...core, ...split(src.common)]); // words bots / hints know
  const valid = new Set([...smart, ...split(src.extra)]); // words players may play

  // Wildcard buckets: "h_rm" -> [harm, hare? no: harm, farm...]
  const buckets = new Map();
  for (const w of valid) {
    for (let i = 0; i < len; i++) {
      const k = w.slice(0, i) + '_' + w.slice(i + 1);
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = []));
      b.push(w);
    }
  }

  function neighbors(w, { smartOnly = false } = {}) {
    const out = [];
    for (let i = 0; i < len; i++) {
      const b = buckets.get(w.slice(0, i) + '_' + w.slice(i + 1));
      if (!b) continue;
      for (const n of b) if (n !== w && (!smartOnly || smart.has(n))) out.push(n);
    }
    return out;
  }

  /** Words exactly two letters away (used by the 2-Letter Leap). */
  function leapNeighbors(w, { smartOnly = true } = {}) {
    const out = [];
    for (const n of smartOnly ? smart : valid) if (hamming(w, n) === 2) out.push(n);
    return out;
  }

  /** BFS distances from `from` to every reachable word. `blocked` words are impassable. */
  function distancesFrom(from, { smartOnly = false, blocked = null } = {}) {
    const dist = new Map([[from, 0]]);
    const q = [from];
    for (let h = 0; h < q.length; h++) {
      const w = q[h];
      const d = dist.get(w);
      for (const n of neighbors(w, { smartOnly })) {
        if (dist.has(n) || (blocked && blocked.has(n))) continue;
        dist.set(n, d + 1);
        q.push(n);
      }
    }
    return dist;
  }

  /** One shortest path a -> b (inclusive) or null. */
  function shortestPath(a, b, { smartOnly = false, blocked = null } = {}) {
    if (a === b) return [a];
    const prev = new Map([[a, null]]);
    const q = [a];
    for (let h = 0; h < q.length; h++) {
      const w = q[h];
      for (const n of neighbors(w, { smartOnly })) {
        if (prev.has(n) || (blocked && blocked.has(n) && n !== b)) continue;
        prev.set(n, w);
        if (n === b) {
          const path = [b];
          let c = w;
          while (c !== null) { path.push(c); c = prev.get(c); }
          return path.reverse();
        }
        q.push(n);
      }
    }
    return null;
  }

  /** Count of distinct shortest paths a -> b (capped) – a measure of how "wide" a puzzle is. */
  function countShortestPaths(a, b, { smartOnly = true, cap = 1e6 } = {}) {
    const dist = new Map([[a, 0]]);
    const ways = new Map([[a, 1]]);
    const q = [a];
    for (let h = 0; h < q.length; h++) {
      const w = q[h];
      const d = dist.get(w);
      if (w === b) break;
      for (const n of neighbors(w, { smartOnly })) {
        if (!dist.has(n)) { dist.set(n, d + 1); ways.set(n, 0); q.push(n); }
        if (dist.get(n) === d + 1) ways.set(n, Math.min(cap, ways.get(n) + ways.get(w)));
      }
    }
    return { steps: dist.get(b) ?? Infinity, ways: ways.get(b) ?? 0 };
  }

  const d = {
    len, core, smart, valid, neighbors, leapNeighbors, distancesFrom, shortestPath, countShortestPaths,
    isWord: w => valid.has(w),
    isSmart: w => smart.has(w),
  };
  cache.set(len, d);
  return d;
}
