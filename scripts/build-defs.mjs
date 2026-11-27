// Builds data/defs.json — short English definitions for every word the game accepts.
// Source: WordNet 3.x (Princeton University; see data/WORDNET-LICENSE.txt) via the `wordnet-db` package.
// Output (loaded lazily by the game only when a player asks for a meaning):
//   { "harm": [["n", "damage or injury", "example"], ["v", "cause or do harm to", ""]],
//     "fees": "fee" }            ← inflected form → base word
// Run: npm run build:defs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { WORDS } from '../data/words.js';

const require = createRequire(import.meta.url);
const DICT = require('wordnet-db').path;
const POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' };
const MAX_SENSES = 3, MAX_PER_POS = 2, MAX_DEF = 140;

// ---- read WordNet ----
const data = {};   // pos -> Map(offset -> {def, ex})
const index = {};  // pos -> Map(lemma -> {offsets, tagged})
for (const [file, pos] of Object.entries(POS)) {
  const d = new Map();
  for (const line of readFileSync(`${DICT}/data.${file}`, 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const bar = line.indexOf(' | ');
    if (bar < 0) continue;
    const offset = line.slice(0, 8);
    const gloss = line.slice(bar + 3).trim();
    // "definition; "example one"; "example two""
    const parts = gloss.split(/;\s*(?=")/);
    const def = parts[0].replace(/\s+/g, ' ').trim();
    const ex = (parts[1] || '').replace(/^"|"$/g, '').trim();
    d.set(offset, { def, ex });
  }
  data[pos] = d;
  const idx = new Map();
  for (const line of readFileSync(`${DICT}/index.${file}`, 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const f = line.trim().split(/\s+/);
    const lemma = f[0];
    if (!/^[a-z]+$/.test(lemma)) continue;
    const pCnt = Number(f[3]);
    const senseCnt = Number(f[2]);
    const tagged = Number(f[5 + pCnt]);
    const offsets = f.slice(6 + pCnt, 6 + pCnt + senseCnt);
    idx.set(lemma, { offsets, tagged });
  }
  index[pos] = idx;
}

function sensesFor(word) {
  const entries = Object.entries(index)
    .map(([pos, idx]) => ({ pos, e: idx.get(word) }))
    .filter(x => x.e)
    .sort((a, b) => b.e.tagged - a.e.tagged || a.e.offsets.length - b.e.offsets.length);
  const out = [];
  for (const { pos, e } of entries) {
    for (const off of e.offsets.slice(0, MAX_PER_POS)) {
      const s = data[pos].get(off);
      if (!s) continue;
      let def = s.def.length > MAX_DEF ? s.def.slice(0, MAX_DEF).replace(/\s+\S*$/, '') + '…' : s.def;
      let ex = s.ex.length > 110 ? '' : s.ex;
      out.push([pos === 'r' ? 'adv' : pos, def, ex]);
      if (out.length >= MAX_SENSES) return out;
    }
  }
  return out;
}

// Irregular forms common in 4–5 letter play (WordNet's .exc lists aren't shipped in wordnet-db).
const IRREGULAR = {
  fled: 'flee', went: 'go', came: 'come', held: 'hold', sold: 'sell', told: 'tell', felt: 'feel', kept: 'keep',
  left: 'leave', lost: 'lose', made: 'make', paid: 'pay', said: 'say', sent: 'send', slid: 'slide', took: 'take',
  wore: 'wear', woke: 'wake', rode: 'ride', drew: 'draw', drove: 'drive', grew: 'grow', knew: 'know', threw: 'throw',
  flew: 'fly', blew: 'blow', gave: 'give', bore: 'bear', tore: 'tear', swore: 'swear', shook: 'shake', stood: 'stand',
  spoke: 'speak', broke: 'break', chose: 'choose', froze: 'freeze', stole: 'steal', wrote: 'write', bled: 'bleed',
  bred: 'breed', sped: 'speed', spun: 'spin', swam: 'swim', sang: 'sing', rang: 'ring', sank: 'sink', stank: 'stink',
  drank: 'drink', began: 'begin', mice: 'mouse', feet: 'foot', teeth: 'tooth', geese: 'goose', lice: 'louse',
  oxen: 'ox', women: 'woman', dealt: 'deal', meant: 'mean', slept: 'sleep', swept: 'sweep', wept: 'weep', crept: 'creep',
  built: 'build', bent: 'bend', lent: 'lend', spent: 'spend', fought: 'fight', bought: 'buy', brought: 'bring',
  caught: 'catch', taught: 'teach', thought: 'think', sought: 'seek', found: 'find', bound: 'bind', wound: 'wind',
  ground: 'grind', hung: 'hang', clung: 'cling', flung: 'fling', stung: 'sting', swung: 'swing', wrung: 'wring',
  sung: 'sing', rung: 'ring', sunk: 'sink', shot: 'shoot', shone: 'shine', rose: 'rise', dove: 'dive', hid: 'hide',
  bit: 'bite', lit: 'light', fed: 'feed', led: 'lead', met: 'meet', won: 'win', dug: 'dig', ran: 'run', sat: 'sit',
  got: 'get', ate: 'eat', lain: 'lie', laid: 'lay', fell: 'fall', slew: 'slay', seen: 'see', done: 'do', gone: 'go',
  worn: 'wear', torn: 'tear', sworn: 'swear', borne: 'bear', drawn: 'draw', grown: 'grow', known: 'know', blown: 'blow',
  flown: 'fly', shown: 'show', sewn: 'sew', sown: 'sow', hewn: 'hew', given: 'give', taken: 'take', woken: 'wake',
  ridden: 'ride', risen: 'rise', driven: 'drive', eaten: 'eat', fallen: 'fall', stuck: 'stick', struck: 'strike',
  wives: 'wife', knives: 'knife', lives: 'life', leaves: 'leaf', loaves: 'loaf', halves: 'half', wolves: 'wolf',
  elves: 'elf', selves: 'self', calves: 'calf',
};

function baseOf(word) {
  if (IRREGULAR[word]) return IRREGULAR[word];
  const has = (w) => Object.values(index).some(idx => idx.has(w));
  const rules = [['ies', 'y'], ['ses', 's'], ['xes', 'x'], ['zes', 'z'], ['ches', 'ch'], ['shes', 'sh'], ['ves', 'f'],
    ['es', 'e'], ['es', ''], ['s', ''], ['ied', 'y'], ['ed', 'e'], ['ed', ''], ['ing', 'e'], ['ing', ''],
    ['ier', 'y'], ['iest', 'y'], ['er', 'e'], ['er', ''], ['est', 'e'], ['est', ''], ['men', 'man']];
  for (const [suf, rep] of rules) {
    if (word.endsWith(suf) && word.length > suf.length + 1) {
      const b = word.slice(0, -suf.length) + rep;
      if (has(b)) return b;
      // doubled consonant: "hopped" -> "hop"
      if ((suf === 'ed' || suf === 'ing' || suf === 'er' || suf === 'est') && b.length > 2 && b.at(-1) === b.at(-2)) {
        const b2 = b.slice(0, -1);
        if (has(b2)) return b2;
      }
    }
  }
  return null;
}

// Everyday "small words" WordNet leaves out (it only covers nouns, verbs, adjectives, adverbs).
const SMALL = {
  been: [['v', 'past participle of "be": existed or happened', 'I have been here before']],
  were: [['v', 'past tense of "be" (used with you, we, they)', 'They were happy']],
  from: [['prep', 'showing where something starts or comes from', 'a letter from my friend']],
  into: [['prep', 'to the inside of something', 'She walked into the room']],
  onto: [['prep', 'to a position on top of something', 'The cat jumped onto the table']],
  upon: [['prep', 'on; on top of (a little formal)', 'once upon a time']],
  unto: [['prep', 'to (old-fashioned)', '']],
  with: [['prep', 'together with; using', 'tea with milk']],
  than: [['conj', 'used to compare two things', 'She is taller than me']],
  that: [['det', 'the person or thing over there, or already mentioned', 'Look at that bird']],
  this: [['det', 'the person or thing here, or about to be mentioned', 'This book is mine']],
  them: [['pron', 'those people or things (as an object)', 'I saw them yesterday']],
  they: [['pron', 'those people or things (as a subject)', 'They are coming']],
  your: [['det', 'belonging to you', 'Is this your bag?']],
  ours: [['pron', 'the one that belongs to us', 'That house is ours']],
  hers: [['pron', 'the one that belongs to her', 'The red coat is hers']],
  what: [['pron', 'used to ask about a thing', 'What is your name?']],
  when: [['adv', 'at what time', 'When does the train leave?']],
  whom: [['pron', 'which person (as an object; formal)', 'To whom did you write?']],
  else: [['adv', 'other; different', 'Ask someone else']],
  amid: [['prep', 'in the middle of', 'amid the noise']],
  lest: [['conj', 'so that something will not happen (formal)', '']],
  thee: [['pron', 'you (old-fashioned)', '']],
  ouch: [['interj', 'something you say when you feel sudden pain', 'Ouch! That hurt!']],
  whew: [['interj', 'a sound showing relief or surprise', 'Whew, that was close!']],
  whoa: [['interj', 'used to say stop, or to show surprise', 'Whoa, slow down!']],
  gosh: [['interj', 'a mild word showing surprise', 'Gosh, it is cold!']],
  ahoy: [['interj', 'a call used by sailors to greet a ship', 'Ship ahoy!']],
  swum: [['v', 'past participle of "swim"', 'I have swum here before']],
  trod: [['v', 'past tense of "tread": stepped or walked on', 'He trod on my foot']],
};

const out = {};
let direct = 0, viaBase = 0, missing = [];
const taggedOf = (w) => Math.max(0, ...Object.values(index).map(idx => idx.get(w)?.tagged ?? -1));
for (const [w, s] of Object.entries(SMALL)) out[w] = s;
for (const len of Object.keys(WORDS)) {
  const all = Object.values(WORDS[len]).join(' ').split(' ').filter(Boolean);
  for (const w of all) {
    if (out[w]) { direct++; continue; }
    const b = baseOf(w);
    // Prefer the base word when this form's own entry is obscure (e.g. "legs" = "staying power").
    const own = sensesFor(w);
    if (own.length && !(b && taggedOf(w) === 0 && taggedOf(b) > 0)) { out[w] = own; direct++; continue; }
    if (b) {
      if (!out[b]) { const bs = sensesFor(b); if (bs.length) out[b] = bs; }
      if (out[b]) { out[w] = b; viaBase++; continue; }
    }
    missing.push(w);
  }
}
writeFileSync(new URL('../data/defs.json', import.meta.url), JSON.stringify(out));
copyFileSync(`${DICT}/../LICENSE`, new URL('../data/WORDNET-LICENSE.txt', import.meta.url));
const total = direct + viaBase + missing.length;
console.log(`definitions: ${direct} direct, ${viaBase} via base form, ${missing.length} missing of ${total} (${(100 * (direct + viaBase) / total).toFixed(1)}% covered)`);
console.log('sample missing:', missing.slice(0, 40).join(' '));
