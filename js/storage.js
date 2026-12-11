// Tiny persistent store (localStorage, guarded so the game still works in private mode).
const KEY = 'wordtree.v1';
const defaults = () => ({ name: 'You', vocab: 'everyday', timer: false, sound: true, music: true, reducedMotion: false, progress: {}, daily: {}, stats: { played: 0, won: 0, words: 0 } });

let state = defaults();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) state = { ...defaults(), ...JSON.parse(raw) };
} catch { /* storage unavailable */ }

export const store = {
  get: () => state,
  save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } },
  set(patch) { Object.assign(state, patch); this.save(); },
  levelResult(id, stars, timeMs) {
    const prev = state.progress[id] || { stars: 0, best: null };
    state.progress[id] = { stars: Math.max(prev.stars, stars), best: prev.best == null ? timeMs : Math.min(prev.best, timeMs) };
    this.save();
  },
};
