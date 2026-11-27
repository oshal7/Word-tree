// On-demand dictionary. data/defs.json (~350 KB gzipped) is fetched only the first time a player
// asks for a meaning, then cached. Definitions come from WordNet (Princeton) — see data/WORDNET-LICENSE.txt.
let cache = null;
let loading = null;

const POS_LABEL = { n: 'noun', v: 'verb', a: 'adjective', s: 'adjective', adv: 'adverb', prep: 'preposition', conj: 'conjunction', det: 'determiner', pron: 'pronoun', interj: 'exclamation' };

function load() {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = fetch(new URL('../data/defs.json', import.meta.url))
      .then(r => { if (!r.ok) throw new Error('defs ' + r.status); return r.json(); })
      .then(d => { cache = d; return d; })
      .catch(e => { loading = null; throw e; });
  }
  return loading;
}

/** Start downloading in the background (e.g. once a round has started), without blocking anything. */
export function prefetchDefs() { load().catch(() => {}); }

/**
 * Look a word up. Resolves to { word, base, senses: [{pos, def, ex}] } —
 * `base` is set when the word is a form of another word ("fees" → "fee"). senses may be empty.
 */
export async function lookup(word) {
  const d = await load();
  const w = word.toLowerCase();
  let entry = d[w], base = null;
  if (typeof entry === 'string') { base = entry; entry = d[base]; }
  const senses = (Array.isArray(entry) ? entry : []).map(([pos, def, ex]) => ({ pos: POS_LABEL[pos] || pos, def, ex }));
  return { word: w, base, senses };
}

/** Speak a word aloud where the platform supports it (most browsers; not all Android WebViews). */
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
export function speak(word) {
  if (!canSpeak()) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word.toLowerCase());
    u.lang = 'en-US'; u.rate = 0.9;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
