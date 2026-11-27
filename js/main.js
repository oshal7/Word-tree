import { Game, POWER_INFO, DIFFICULTY } from './engine.js';
import { Bot, BOT_NAMES, BOT_SKILL } from './bots.js';
import { Board } from './board.js';
import { CHAPTERS, ALL_LEVELS, levelById, nextLevel, generatePuzzle, dailyPuzzle, todayKey, QUICK_PRESETS, WORD_LEVELS } from './levels.js';
import { getDict, hamming, matches } from './dict.js';
import { store } from './storage.js';
import { sfx } from './audio.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const up = (w) => w.toUpperCase();
const fmt = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const COLORS = ['#5ee6a8', '#ff8fab', '#7cc8ff', '#ffb84d', '#c39bff', '#ff6b6b', '#9be15d', '#4dd6d6'];
const MODE_LABEL = { solo: 'Solo', coop: 'Co-op Swarm', race: 'Branch Race' };
const POWER_ORDER = ['hint', 'leap', 'seed', 'prune', 'freeze'];
const POWER_ICON = { hint: '💡', leap: '⤴', seed: '🌱', prune: '✂', freeze: '❄' };

// ======================================================================
// Screens
// ======================================================================
function show(id) {
  for (const s of $$('.screen')) s.hidden = s.id !== `screen-${id}`;
  document.body.dataset.screen = id;
  if (id === 'home') renderHome();
  if (id === 'campaign') renderCampaign();
  if (id === 'quick') renderQuick();
  if (id === 'howto') renderHowTo();
  if (id === 'duel') renderDuel();
  if (id === 'daily') { show('home'); startDaily(); }
}

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { sfx.unlock(); if (round) endRoundCleanup(); closeModal(); show(go.dataset.go); }
});

// ---------- word level (vocabulary) ----------
const vocab = () => (WORD_LEVELS[store.get().vocab] ? store.get().vocab : 'everyday');
const dailyKey = (d) => d.key + (d.vocab === 'everyday' ? '' : ':' + d.vocab);
/** Segmented Simple / Everyday / Advanced control, shared by home, Quick Play and Bot Duel. */
function vocabPicker(el, onChange) {
  const cur = vocab();
  el.innerHTML = `<label>Word level</label><div class="seg vocab-seg">${Object.entries(WORD_LEVELS).map(([k, v]) =>
    `<button class="${k === cur ? 'on' : ''}" data-vocab="${k}"><b>${v.icon} ${v.label}</b><small>${v.desc}</small></button>`).join('')}</div>`;
  for (const b of $$('[data-vocab]', el)) b.addEventListener('click', () => { store.set({ vocab: b.dataset.vocab }); onChange(); });
}

function renderHome() {
  vocabPicker($('#vocab-home'), renderHome);
  const s = store.get();
  $('#player-name').value = s.name;
  const stars = Object.values(s.progress).reduce((a, p) => a + p.stars, 0);
  $('#home-campaign-sub').textContent = stars ? `★ ${stars} / ${ALL_LEVELS.length * 3} stars earned` : `${ALL_LEVELS.length} handcrafted levels`;
  const d = dailyPuzzle(undefined, vocab());
  const done = s.daily[dailyKey(d)];
  $('#home-daily-sub').textContent = done ? `#${d.number} solved in ${done.steps} steps ✓` : `Puzzle #${d.number} · ${DIFFICULTY[d.difficulty].label}`;
  const dr = Object.values(s.duel || {}).reduce((a, d) => ({ w: a.w + d.w, l: a.l + d.l }), { w: 0, l: 0 });
  $('#home-duel-sub').textContent = dr.w + dr.l ? `Duel record ${dr.w}W – ${dr.l}L` : '1-on-1 vs a bot · timed rounds';
  $('#toggle-sound').setAttribute('aria-pressed', s.sound);
  $('#toggle-sound').textContent = s.sound ? '🔊 Sound' : '🔇 Muted';
  $('#toggle-motion').setAttribute('aria-pressed', s.reducedMotion);
}
$('#player-name').addEventListener('input', (e) => store.set({ name: e.target.value.trim().slice(0, 12) || 'You' }));
$('#toggle-sound').addEventListener('click', () => { store.set({ sound: !store.get().sound }); renderHome(); });
$('#toggle-motion').addEventListener('click', () => { store.set({ reducedMotion: !store.get().reducedMotion }); applyMotion(); renderHome(); });
function applyMotion() { document.body.classList.toggle('reduced-motion', !!store.get().reducedMotion); }

function levelUnlocked(idx) {
  if (idx === 0) return true;
  const prev = ALL_LEVELS[idx - 1];
  return (store.get().progress[prev.id]?.stars || 0) > 0;
}

function renderCampaign() {
  const prog = store.get().progress;
  const total = Object.values(prog).reduce((a, p) => a + p.stars, 0);
  $('#star-total').textContent = `★ ${total} / ${ALL_LEVELS.length * 3}`;
  let idx = 0;
  $('#campaign-list').innerHTML = CHAPTERS.map((c, ci) => {
    const levels = c.levels.map((l) => {
      const i = idx++;
      const p = prog[l.id];
      const open = levelUnlocked(i);
      const stars = p?.stars || 0;
      const current = open && !stars;
      return `<button class="lvl ${open ? '' : 'locked'} ${current ? 'current' : ''} mode-${l.mode}" ${open ? `data-level="${l.id}"` : 'disabled'} aria-label="Level ${i + 1}: ${esc(l.name)}">
        <span class="lvl-num">${open ? i + 1 : '🔒'}</span>
        <span class="lvl-name">${esc(l.name)}</span>
        <span class="lvl-words">${up(l.root)} → ${up(l.target)}</span>
        <span class="lvl-mode">${MODE_LABEL[l.mode]}${l.bots.length ? ` · ${l.bots.length + 1}P` : ''}</span>
        <span class="lvl-stars">${[0, 1, 2].map(k => `<i class="${k < stars ? 'on' : ''}">★</i>`).join('')}</span>
      </button>`;
    }).join('');
    const earned = c.levels.reduce((a, l) => a + (prog[l.id]?.stars || 0), 0);
    return `<section class="chapter ch-${c.id}">
      <div class="chapter-head"><div><span class="ch-num">Chapter ${ci + 1}</span><h3>${esc(c.name)}</h3><p>${esc(c.subtitle)}</p></div><div class="ch-stars">★ ${earned}/${c.levels.length * 3}</div></div>
      <div class="lvl-grid">${levels}</div>
    </section>`;
  }).join('');
  for (const b of $$('[data-level]')) b.addEventListener('click', () => openLevelIntro(levelById(b.dataset.level)));
  const cur = $('.lvl.current');
  if (cur) cur.scrollIntoView({ block: 'center', behavior: 'instant' });
}

// ---------- quick play ----------
const quick = { mode: 'coop', difficulty: 'easy', players: 4, skill: 'rookie', minutes: 0, root: '', target: '' };
function renderQuick() {
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  const preset = QUICK_PRESETS[quick.difficulty];
  if (quick.mode === 'solo') quick.players = 1; else if (quick.players < 2) quick.players = 2;
  $('#quick-setup').innerHTML = `
    <div class="field"><label>Mode</label>${seg('mode', [
      ['coop', '🤝 Co-op Swarm', 'Everyone grows one tree vs the clock'],
      ['race', '🏁 Branch Race', 'First to the Crown wins'],
      ['solo', '🧘 Solo', 'Just you and the tree']], quick.mode)}</div>
    <div class="field" id="q-vocab"></div>
    <div class="field"><label>Difficulty</label>${seg('difficulty', [
      ['easy', 'Easy', '4 letters · wide open'],
      ['medium', 'Medium', '4 letters · bottlenecks'],
      ['hard', 'Hard', '5 letters · no warmth']], quick.difficulty)}</div>
    <div class="field ${quick.mode === 'solo' ? 'disabled' : ''}"><label>Players <span class="hint-txt">you + ${Math.max(0, quick.players - 1)} bot${quick.players === 2 ? '' : 's'}</span></label>
      <div class="stepper"><button data-step="-1" aria-label="Fewer players">−</button><output>${quick.players}</output><button data-step="1" aria-label="More players">+</button>
      <div class="avatars">${Array.from({ length: quick.players }, (_, i) => `<i style="background:${COLORS[i]}">${i === 0 ? '★' : BOT_NAMES[i - 1][0]}</i>`).join('')}</div></div></div>
    <div class="field ${quick.mode === 'solo' ? 'disabled' : ''}"><label>Bot skill</label>${seg('skill', Object.entries(BOT_SKILL).map(([k, v]) => [k, v.label]), quick.skill)}</div>
    <div class="field"><label>Time limit</label>${seg('minutes', [[0, `Auto (${fmt(preset.time * 1000)})`], [2, '2 min'], [3, '3 min'], [4, '4 min'], [5, '5 min']], quick.minutes)}</div>
    <details class="field custom"><summary>Custom words (optional)</summary>
      <div class="custom-row"><input id="q-root" placeholder="Root" maxlength="5" value="${esc(quick.root)}"><span>→</span><input id="q-target" placeholder="Crown" maxlength="5" value="${esc(quick.target)}"></div>
      <p class="hint-txt" id="q-custom-msg">Leave blank for a random puzzle matched to the difficulty.</p>
    </details>
    <button class="btn big primary start-btn" id="q-start">Plant the Root ▶</button>`;
  for (const s of $$('.seg[data-name]', $('#quick-setup'))) {
    s.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const v = b.dataset.v;
      quick[s.dataset.name] = s.dataset.name === 'minutes' ? Number(v) : v;
      renderQuick();
    });
  }
  vocabPicker($('#q-vocab'), renderQuick);
  for (const b of $$('[data-step]')) b.addEventListener('click', () => { quick.players = Math.max(2, Math.min(8, quick.players + Number(b.dataset.step))); renderQuick(); });
  $('#q-root').addEventListener('input', e => { quick.root = e.target.value; });
  $('#q-target').addEventListener('input', e => { quick.target = e.target.value; });
  $('#q-start').addEventListener('click', startQuick);
}

function startQuick() {
  let root = quick.root.trim().toLowerCase(), target = quick.target.trim().toLowerCase();
  let difficulty = quick.difficulty;
  if (root || target) {
    const msg = $('#q-custom-msg');
    if (root.length !== target.length || ![4, 5].includes(root.length)) { msg.textContent = 'Both words must be 4 or 5 letters and the same length.'; msg.classList.add('err'); return; }
    const d = getDict(root.length);
    if (!d.isWord(root) || !d.isWord(target)) { msg.textContent = `We don't know ${!d.isWord(root) ? up(root) : up(target)}.`; msg.classList.add('err'); return; }
    if (root === target || !d.shortestPath(root, target)) { msg.textContent = 'Those words cannot be connected — try another pair.'; msg.classList.add('err'); return; }
    if (root.length === 5 && difficulty !== 'hard') difficulty = 'hard';
    if (root.length === 4 && difficulty === 'hard') difficulty = 'medium';
  } else {
    ({ root, target } = generatePuzzle(difficulty, Math.random, vocab()));
  }
  const preset = QUICK_PRESETS[difficulty];
  const bots = quick.mode === 'solo' ? [] : Array.from({ length: quick.players - 1 }, () => ({ skill: quick.mode === 'coop' && quick.skill === 'expert' ? 'skilled' : quick.skill }));
  const leap = difficulty === 'easy' ? 0 : 1;
  const powers = quick.mode === 'race'
    ? { hint: 1, leap, prune: 2, freeze: 2 }
    : { hint: 3, leap, seed: 1 };
  openIntro({
    kind: 'quick', name: 'Quick Play', root, target, mode: quick.mode, difficulty, bots, powers,
    time: quick.minutes ? quick.minutes * 60 : preset.time,
    intro: quick.mode === 'race' ? 'First to connect the Crown wins. Build anywhere — even on rivals\' branches.' : quick.mode === 'coop' ? 'Work with your swarm to reach the Crown before time runs out.' : 'Find the Crown at your own pace — try to match par.',
  });
}

function startDaily() {
  const d = dailyPuzzle(undefined, vocab());
  openIntro({
    kind: 'daily', name: `Daily Tree #${d.number}`, root: d.root, target: d.target, mode: 'solo', difficulty: d.difficulty,
    bots: [], powers: { hint: 2, leap: d.difficulty === 'easy' ? 0 : 1, seed: 1 }, time: 300, daily: d,
    intro: 'Everyone gets the same Root and Crown today. Fewer steps and less time = a better score to share.',
  });
}

// ---------- bot duel ----------
const DUEL_OPPONENTS = [
  { skill: 'sprout', name: 'Pip', color: '#9be15d', blurb: 'Still learning to spell. Slow and curious.' },
  { skill: 'rookie', name: 'Juno', color: '#7cc8ff', blurb: 'Knows the basics, sometimes wanders off.' },
  { skill: 'skilled', name: 'Ravi', color: '#ffb84d', blurb: 'Quick, sharp, and loves stealing branches.' },
  { skill: 'expert', name: 'Odile', color: '#ff6b6b', blurb: 'Lightning fast. Prunes without mercy.' },
];
const duelCfg = { skill: 'rookie', difficulty: 'easy', seconds: 120, best: 3, ...(store.get().duelCfg || {}) };

function renderDuel() {
  const rec = store.get().duel || {};
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  $('#duel-setup').innerHTML = `
    <p class="intro-text">Just you and one bot on a single tree. Each round is a fresh puzzle against the clock —
      first to the Crown takes the round; if time runs out, the closest branch wins it.</p>
    <div class="field"><label>Opponent</label><div class="opp-grid">${DUEL_OPPONENTS.map(o => {
      const r = rec[o.skill];
      return `<button class="opp ${duelCfg.skill === o.skill ? 'on' : ''}" data-skill="${o.skill}" style="--c:${o.color}">
        <i class="av">${o.name[0]}</i><b>${o.name}</b><small class="opp-skill">${BOT_SKILL[o.skill].label}</small>
        <span class="opp-blurb">${o.blurb}</span><span class="opp-rec">${r ? `${r.w}W – ${r.l}L` : 'Not yet played'}</span></button>`;
    }).join('')}</div></div>
    <div class="field" id="d-vocab"></div>
    <div class="field"><label>Puzzle</label>${seg('difficulty', [['easy', 'Easy', '4 letters'], ['medium', 'Medium', '4 · bottlenecks'], ['hard', 'Hard', '5 letters']], duelCfg.difficulty)}</div>
    <div class="field"><label>Round timer</label>${seg('seconds', [[60, '1 min'], [90, '1:30'], [120, '2 min'], [180, '3 min']], duelCfg.seconds)}</div>
    <div class="field"><label>Series</label>${seg('best', [[1, 'Single round'], [3, 'Best of 3'], [5, 'Best of 5']], duelCfg.best)}</div>
    <button class="btn big primary start-btn" id="duel-start">⚔️ Start the Duel</button>`;
  for (const b of $$('.opp')) b.addEventListener('click', () => { duelCfg.skill = b.dataset.skill; saveDuelCfg(); renderDuel(); });
  for (const sg of $$('.seg[data-name]', $('#duel-setup'))) {
    sg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      duelCfg[sg.dataset.name] = sg.dataset.name === 'difficulty' ? b.dataset.v : Number(b.dataset.v);
      saveDuelCfg(); renderDuel();
    });
  }
  vocabPicker($('#d-vocab'), renderDuel);
  $('#duel-start').addEventListener('click', () => startDuel());
}
function saveDuelCfg() { store.set({ duelCfg: { ...duelCfg } }); }

function startDuel(series) {
  const opp = DUEL_OPPONENTS.find(o => o.skill === duelCfg.skill) || DUEL_OPPONENTS[1];
  if (!series) series = { best: duelCfg.best, need: Math.ceil(duelCfg.best / 2), you: 0, bot: 0, round: 0, history: [], opp: opp.skill };
  series.round++;
  const { root, target } = generatePuzzle(duelCfg.difficulty, Math.random, vocab());
  const leap = duelCfg.difficulty === 'easy' ? 0 : 1;
  openIntro({
    kind: 'duel', name: 'Bot Duel', root, target, mode: 'race', difficulty: duelCfg.difficulty,
    bots: [{ skill: opp.skill, name: opp.name, color: opp.color }],
    powers: { hint: 1, leap, prune: 1, freeze: 1 }, time: duelCfg.seconds, series,
    intro: series.best === 1 ? `One round, winner takes all. Beat ${opp.name} to the Crown!` : `First to ${series.need} round wins takes the duel.`,
  });
}

function duelScoreboard(spec, lastWinner) {
  const ser = spec.series, opp = spec.bots[0];
  const dots = (who) => Array.from({ length: ser.need }, (_, i) => `<i class="${i < ser[who] ? 'on' : ''}"></i>`).join('');
  return `<div class="duel-board">
    <div class="db-side ${lastWinner === 'you' ? 'just' : ''}" style="--c:${COLORS[0]}"><span class="av">★</span><b>${esc(store.get().name || 'You')}</b><span class="db-dots">${dots('you')}</span></div>
    <div class="db-score">${ser.you}<small>–</small>${ser.bot}</div>
    <div class="db-side ${lastWinner === 'bot' ? 'just' : ''}" style="--c:${opp.color}"><span class="av">${esc(opp.name[0])}</span><b>${esc(opp.name)}</b><span class="db-dots">${dots('bot')}</span></div>
  </div>${lastWinner === null ? '<p class="muted">Round drawn — nobody grew a branch.</p>' : ''}`;
}

// ---------- how to ----------
function tiles(w, cls = '', hi = []) { return `<span class="mini-word ${cls}">${[...w].map((c, i) => `<i class="${hi.includes(i) ? 'chg' : ''}">${up(c)}</i>`).join('')}</span>`; }
function renderHowTo() {
  $('#howto').innerHTML = `
  <article class="card-sec">
    <h3>🌳 The goal</h3>
    <p>Every round starts with a <b>Root</b> word at the bottom and a <b>Crown</b> word at the top. Grow branches until one reaches the Crown.</p>
    <div class="demo">${tiles('harm', 'root')}<span class="arrow">⋯</span>${tiles('free', 'crown')}</div>
  </article>
  <article class="card-sec">
    <h3>✏️ Growing the tree</h3>
    <p>Type a word that changes <b>exactly one letter, in the same position</b>, of <b>any</b> word on the tree. It sprouts as a new branch.</p>
    <div class="demo">${tiles('harm')}<span class="arrow">→</span>${tiles('hard', '', [3])}<span class="arrow">→</span>${tiles('herd', '', [1])}</div>
    <ul class="rules"><li>✓ Real English words of the same length</li><li>✗ No anagrams (HARM → MARH)</li><li>✗ No word may appear twice on the tree</li><li>✓ Any word can have many branches — no turns, everyone plays at once</li></ul>
  </article>
  <article class="card-sec">
    <h3>🔥 Reading the tree</h3>
    <ul class="rules">
      <li><b>Warmth dots</b> above a word show how many letters already sit in the right spot vs the Crown. Warmer words glow orange.</li>
      <li><b>Dimmed words</b> are dead ends — every one-letter neighbour is already used or doesn't exist.</li>
      <li><b>Coloured borders</b> show who placed each word. The changed letter is tinted in that player's colour.</li>
      <li>Moving <b>cursors</b> show which word each player is working on right now.</li>
      <li>The board <b>auto-zooms</b> as the tree grows. Drag to pan, scroll / pinch to zoom, double-click or ⤢ to re-fit.</li>
    </ul>
  </article>
  <article class="card-sec">
    <h3>🎮 Modes</h3>
    <div class="two">
      <div><h4>🤝 Co-op Swarm</h4><p>All players share one tree and race the countdown together. Divide and conquer: one person tries vowels, another consonants.</p></div>
      <div><h4>⚔️ Bot Duel</h4><p>A timed 1-on-1 series against a bot of your choice (Pip, Juno, Ravi or Odile). Every round is a fresh tree; first to the Crown — or closest at the buzzer — takes the round.</p></div>
      <div><h4>🏁 Branch Race</h4><p>Everyone builds on the same canvas. First to connect the Crown wins. Build your own chain — or hijack a rival's warm branch! If time runs out, the closest branch wins.</p></div>
    </div>
  </article>
  <article class="card-sec">
    <h3>✨ Powers</h3>
    <div class="power-list">${POWER_ORDER.map((k, i) => `<div><span class="p-ico">${POWER_ICON[k]}</span><b>${POWER_INFO[k].name}</b> <kbd>${i + 1}</kbd><p>${POWER_INFO[k].desc}</p></div>`).join('')}</div>
  </article>
  <article class="card-sec">
    <h3>🔤 Word level</h3>
    <p>Not a native English speaker? Pick how big the vocabulary should be — on the home screen, in Quick Play or in Bot Duel. It's separate from puzzle difficulty, so you can play a Hard puzzle with Simple words.</p>
    <ul class="rules">${Object.values(WORD_LEVELS).map(v => `<li><b>${v.icon} ${v.label}</b> — ${v.desc}.</li>`).join('')}</ul>
    <p>The word level decides the Root and Crown words, the words bots play, what hints and Seed Drops suggest, and the solution you're shown. You may always type any real word you know.</p>
  </article>
  <article class="card-sec">
    <h3>📶 Difficulty</h3>
    <ul class="rules">
      <li><b>Easy</b> — 4-letter words, many routes. Warmth on. A free 2-Letter Leap sprouts after 15s with no growth.</li>
      <li><b>Medium</b> — 4-letter bridge puzzles with narrow bottlenecks. One Leap per round.</li>
      <li><b>Hard</b> — 5-letter words and hidden warmth. Pure pattern spotting.</li>
    </ul>
  </article>
  <article class="card-sec">
    <h3>⌨️ Controls</h3>
    <ul class="rules">
      <li>Just start typing — the word is attached to the selected word, or automatically to the best matching word on the tree.</li>
      <li><kbd>Enter</kbd> grow · <kbd>Tab</kbd> cycle which word you build from · <kbd>Esc</kbd> clear</li>
      <li><kbd>1</kbd>–<kbd>5</kbd> powers · <kbd>0</kbd> fit the whole tree · <kbd>+</kbd>/<kbd>−</kbd> zoom</li>
      <li>Click / tap any word to build from it.</li>
    </ul>
  </article>
  <button class="btn big primary" data-go="campaign">Start the Campaign ▶</button>`;
}

// ======================================================================
// Modal
// ======================================================================
function openModal(html, { onClose, dismissable = true } = {}) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  $('#modal').onclick = (e) => { if (dismissable && e.target.id === 'modal') { closeModal(); onClose && onClose(); } };
}
function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }

function openLevelIntro(level) {
  openIntro({ ...level, kind: 'campaign', levelIndex: ALL_LEVELS.findIndex(l => l.id === level.id) });
}

function goalsFor(spec, par) {
  if (spec.kind !== 'campaign') return '';
  const win = spec.mode === 'race' ? 'Win the race' : 'Reach the Crown';
  return `<ul class="goals">
    <li><i>★</i>${win}</li>
    <li><i>★</i>Winning path of ${par + spec.slack} steps or fewer <small>(par ${par})</small></li>
    <li><i>★</i>Finish within ${fmt(spec.starTime * 1000)}</li></ul>`;
}

function openIntro(spec) {
  const d = getDict(spec.root.length);
  const par = d.shortestPath(spec.root, spec.target).length - 1;
  const name = store.get().name;
  const players = [{ name, color: COLORS[0], you: true }, ...spec.bots.map((b, i) => ({ name: b.name || BOT_NAMES[i], color: b.color || COLORS[i + 1], skill: b.skill }))];
  const powers = Object.entries(spec.powers).filter(([, v]) => v > 0);
  const stallLeap = DIFFICULTY[spec.difficulty].leapMode === 'stall';
  openModal(`
    <div class="intro">
      <div class="intro-kicker">${spec.kind === 'campaign' ? `Level ${spec.levelIndex + 1}` : esc(spec.name)} · ${spec.kind === 'duel' ? `Best of ${spec.series.best}` : MODE_LABEL[spec.mode]} · ${DIFFICULTY[spec.difficulty].label}</div>
      <h2>${spec.kind === 'campaign' ? esc(spec.name) : spec.kind === 'duel' ? `Round ${spec.series.round}` : 'Ready?'}</h2>
      <div class="intro-words">${tiles(spec.root, 'root')}<span class="arrow">→</span>${tiles(spec.target, 'crown')}</div>
      <p class="intro-text">${esc(spec.intro || '')}</p>
      ${goalsFor(spec, par)}
      ${spec.kind === 'duel' ? duelScoreboard(spec) : ''}
      <div class="intro-grid">
        <div><h4>${spec.kind === 'duel' ? 'Duelists' : spec.mode === 'race' ? 'Racers' : 'Gardeners'}</h4><div class="intro-players">${players.map(p => `<span class="pl" style="--c:${p.color}"><i>${p.you ? '★' : esc(p.name[0])}</i>${esc(p.name)}${p.skill ? `<small>${BOT_SKILL[p.skill].label}</small>` : ''}</span>`).join('')}</div></div>
        <div><h4>Powers</h4><div class="intro-powers">${powers.map(([k, v]) => `<span title="${esc(POWER_INFO[k].desc)}">${POWER_ICON[k]} ${POWER_INFO[k].name} ×${v}</span>`).join('') || '<span>None</span>'}${stallLeap ? '<span title="Unlocks after 15s with no new words">⤴ Leap on stall</span>' : ''}</div></div>
      </div>
      <div class="intro-meta"><span title="${esc(WORD_LEVELS[spec.vocab || vocab()].desc)}">${WORD_LEVELS[spec.vocab || vocab()].icon} ${WORD_LEVELS[spec.vocab || vocab()].label} words</span><span>⏱ ${fmt(spec.time * 1000)}</span><span>🎯 Par ${par} steps</span><span>${spec.root.length} letters</span><span>${DIFFICULTY[spec.difficulty].warmth ? '🔥 Warmth on' : '🌫 Warmth hidden'}</span></div>
      <div class="modal-actions">
        <button class="btn ghost" id="intro-back">Back</button>
        <button class="btn primary big" id="intro-go">Play ▶</button>
      </div>
    </div>`);
  $('#intro-back').onclick = () => {
    closeModal();
    // Leaving from a finished round (e.g. "Next level" / "Round 2" then Back): return to that mode's menu.
    if (round?.ended) { endRoundCleanup(); show({ campaign: 'campaign', duel: 'duel', quick: 'quick' }[spec.kind] || 'home'); }
  };
  $('#intro-go').onclick = () => { sfx.unlock(); closeModal(); startRound(spec); };
  setTimeout(() => $('#intro-go')?.focus(), 30);
}

// ======================================================================
// Round
// ======================================================================
let round = null;

function makeClock() {
  let paused = 0, pausedAt = null;
  return {
    now: () => (pausedAt ?? performance.now()) - paused,
    pause() { if (pausedAt == null) pausedAt = performance.now(); },
    resume() { if (pausedAt != null) { paused += performance.now() - pausedAt; pausedAt = null; } },
    get paused() { return pausedAt != null; },
  };
}

function startRound(spec) {
  if (round) endRoundCleanup();
  show('game');
  const clock = makeClock();
  const you = { id: 'you', name: store.get().name || 'You', color: COLORS[0], isBot: false, powers: { ...spec.powers } };
  const botPlayers = spec.bots.map((b, i) => ({
    id: `bot${i}`, name: b.name || BOT_NAMES[i], color: b.color || COLORS[i + 1], isBot: true, skill: b.skill,
    powers: spec.mode === 'race' ? { prune: 1, freeze: 1 } : {},
  }));
  const game = new Game({
    root: spec.root, target: spec.target, mode: spec.mode === 'solo' ? 'coop' : spec.mode, difficulty: spec.difficulty,
    timeLimitMs: spec.time * 1000, players: [you, ...botPlayers], now: clock.now, vocab: spec.vocab || vocab(),
  });
  game.displayMode = spec.mode;
  const r = round = {
    spec, game, clock, selected: null, cycleIdx: 0, targeting: null, raf: 0, last: performance.now(),
    focus: new Map(), feedCount: 0, lastSec: null, ended: false,
  };

  $('#hud-root').textContent = up(spec.root);
  $('#hud-target').textContent = up(spec.target);
  $('#hud-meta').textContent = spec.kind === 'duel'
    ? `Duel · Round ${spec.series.round} · You ${spec.series.you}–${spec.series.bot} ${spec.bots[0].name} · Par ${game.par}`
    : `${MODE_LABEL[spec.mode]} · ${DIFFICULTY[spec.difficulty].label} · ${WORD_LEVELS[game.vocabLevel].icon} ${WORD_LEVELS[game.vocabLevel].label} · Par ${game.par}`;
  $('#feed').innerHTML = '';
  $('#screen-game').dataset.mode = spec.mode;
  $('#screen-game').classList.toggle('no-warmth', !game.showWarmth());
  $('#side').classList.toggle('collapsed', window.innerWidth < 760);

  r.board = new Board($('#board'), game, {
    localId: 'you',
    colorOf: id => game.player(id)?.color || '#ccc',
    nameOf: id => game.player(id)?.name || '?',
    onNodeClick: onNodeClick,
    onBackgroundClick: () => { if (r.targeting) setTargeting(null); else select(null); },
    getInsets: boardInsets,
    reducedMotion: store.get().reducedMotion,
  });
  r.board.onAutoFitChange = (on) => $('#zoom-fit').classList.toggle('on', on);
  r.bots = botPlayers.map(p => new Bot(game, p.id, p.skill, {
    onFocus: (pid, nodeId, kind) => { r.board.setCursor(pid, nodeId, kind); r.focus.set(pid, nodeId); },
  }));

  bindGameEvents(r);
  buildTiles();
  renderPowers();
  renderPlayers();
  updateInput();
  feed(`<b>${up(spec.root)}</b> planted. Reach <b class="gold">${up(spec.target)}</b>!`, '#c9a27e', '🌱');

  // Countdown, then go.
  const cd = $('#countdown');
  cd.hidden = false;
  let n = 3;
  const step = () => {
    if (round !== r) return;
    if (n > 0) { cd.innerHTML = `<span>${n}</span>`; sfx.count(); n--; r.cdT = setTimeout(step, 650); }
    else {
      cd.innerHTML = '<span class="go">Grow!</span>'; sfx.go();
      game.start();
      r.cdT = setTimeout(() => { cd.hidden = true; }, 500);
      $('#word-input').focus();
      showCoach(spec.tutorial);
    }
  };
  step();
  r.raf = requestAnimationFrame(loop);
}

function boardInsets() {
  const game = $('#screen-game');
  const top = $('.hud-top', game).getBoundingClientRect().height + 8;
  const bottom = $('#dock').getBoundingClientRect().height + 8;
  const side = $('#side');
  const right = side.classList.contains('collapsed') || window.innerWidth < 760 ? 8 : side.getBoundingClientRect().width + 16;
  return { top, bottom, left: 8, right };
}

function loop(t) {
  const r = round;
  if (!r) return;
  const dt = Math.min(64, t - r.last);
  r.last = t;
  const g = r.game;
  if (!r.clock.paused) {
    g.tick();
    const now = r.clock.now();
    for (const b of r.bots) b.update(now);
  }
  r.board.frame(dt);
  // Timer
  const rem = g.status === 'ready' ? g.timeLimitMs : g.remaining;
  const sec = Math.ceil(rem / 1000);
  if (sec !== r.lastSec) {
    r.lastSec = sec;
    $('#timer-text').textContent = fmt(rem);
    const ring = $('#timer-ring');
    const C = 2 * Math.PI * 15.5;
    ring.style.strokeDasharray = C;
    ring.style.strokeDashoffset = C * (1 - rem / g.timeLimitMs);
    $('#hud-timer').classList.toggle('low', sec <= 20 && g.status === 'playing');
    if (sec <= 10 && sec > 0 && g.status === 'playing') sfx.tick();
    // Periodic state refresh (locks expiring etc.)
    r.board.refreshStates();
    renderPowers();
  }
  r.raf = requestAnimationFrame(loop);
}

function endRoundCleanup() {
  const r = round;
  if (!r) return;
  cancelAnimationFrame(r.raf);
  clearTimeout(r.cdT);
  r.board.destroy();
  $('#countdown').hidden = true;
  $('#coach').hidden = true;
  round = null;
}

// ---------- events from the engine ----------
function bindGameEvents(r) {
  const g = r.game;
  g.on('add', ({ node, player }) => {
    r.board.nodeAdded(node);
    if (node.wasSeed) r.board.seedConsumed(node.word);
    const parent = g.node(node.parentId);
    const isYou = player.id === 'you';
    if (isYou) sfx.place(g.warmth(node.word) / g.len); else sfx.other();
    const warm = g.showWarmth() ? ` <span class="pips-txt">${'●'.repeat(g.warmth(node.word))}${'○'.repeat(g.len - g.warmth(node.word))}</span>` : '';
    const steal = g.mode === 'race' && parent.owner && parent.owner !== player.id ? ` <em>built on ${esc(g.player(parent.owner).name)}'s branch!</em>` : '';
    feed(`<b style="color:${player.color}">${esc(player.name)}</b> ${up(parent.word)} → <b class="w" data-node="${node.id}">${up(node.word)}</b>${node.leap ? ' <em>⤴ leap</em>' : ''}${warm}${steal}`, player.color, null, node.id);
    if (isYou && r.selected === parent.id) {
      // Keep momentum: continue building from the word you just placed.
      select(node.id, { quiet: true });
    }
    renderPlayers(); renderPowers(); updateInput();
  });
  g.on('reject', ({ playerId, reason }) => {
    if (playerId !== 'you') return;
    sfx.reject();
    void reason; // shown live in the dock status line
    $('#word-input').select();
    $('#word-entry').classList.remove('shake'); void $('#word-entry').offsetWidth; $('#word-entry').classList.add('shake');
  });
  g.on('remove', ({ node, by, victim }) => {
    r.board.nodeRemoved(node);
    sfx.prune();
    if (r.selected === node.id) select(null);
    feed(`<b style="color:${by.color}">${esc(by.name)}</b> ✂ pruned ${victim ? `${esc(victim.name)}'s ` : ''}<s>${up(node.word)}</s>`, by.color, '✂');
    if (victim?.id === 'you') toast(`${by.name} pruned your ${up(node.word)}!`, 'warn');
    renderPlayers(); updateInput();
  });
  g.on('lock', ({ node, by }) => {
    r.board.lockFx(node); r.board.refreshStates();
    feed(`<b style="color:${by.color}">${esc(by.name)}</b> ❄ froze <b class="w" data-node="${node.id}">${up(node.word)}</b> for 10s`, by.color, '❄', node.id);
    updateInput();
  });
  g.on('unlock', () => { r.board.refreshStates(); updateInput(); });
  g.on('hint', ({ node, steps }) => {
    sfx.hint();
    r.board.hint(node.id);
    select(node.id, { quiet: true });
    toast(`💡 ${up(node.word)} looks most promising — about ${steps} step${steps === 1 ? '' : 's'} from the Crown.`, 'info');
    feed(`Hint pulse on <b class="w" data-node="${node.id}">${up(node.word)}</b>`, '#ffd76a', '💡', node.id);
  });
  g.on('seed', ({ seed }) => {
    sfx.power();
    r.board.seedAdded(seed);
    toast(`🌱 Stepping stone revealed: ${up(seed.word)}. Build toward it!`, 'info');
    feed(`Seed dropped: <b>${up(seed.word)}</b> (${seed.stepsToCrown} from the Crown)`, '#9be15d', '🌱');
  });
  g.on('power', (p) => {
    if (p.type === 'leap-unlocked') { sfx.power(); toast('⤴ ' + p.text, 'info'); feed('Free 2-Letter Leap unlocked', '#ffd76a', '⤴'); }
    if (p.type === 'leap' && p.playerId !== 'you') feed(`<b style="color:${g.player(p.playerId).color}">${esc(g.player(p.playerId).name)}</b> used a 2-Letter Leap`, g.player(p.playerId).color, '⤴');
    renderPowers(); updateInput();
  });
  g.on('win', ({ player, path }) => {
    r.board.showWin(path);
    feed(`<b style="color:${player.color}">${esc(player.name)}</b> reached the Crown in ${path.length - 1} steps!`, '#ffd76a', '♛');
    finishRound();
  });
  g.on('timeout', ({ winner }) => {
    if (g.winPath) r.board.showWin(g.winPath, { timeout: true });
    else r.board.showWin([], { timeout: true });
    feed(winner ? `Time! ${esc(winner.name)}'s branch got closest.` : 'Time is up.', '#ff6b6b', '⏱');
    finishRound();
  });
}

function feed(html, color, icon, nodeId) {
  const li = document.createElement('li');
  li.style.setProperty('--c', color);
  const t = round ? fmt(round.game.elapsed).replace(/^0:/, ':') : '';
  li.innerHTML = `<span class="f-ico">${icon || '●'}</span><span class="f-txt">${html}</span><time>${round?.game.status === 'playing' ? t : ''}</time>`;
  if (nodeId) { li.classList.add('clickable'); li.addEventListener('click', () => { round?.board.focusNode(nodeId); select(nodeId, { quiet: true }); }); }
  const f = $('#feed');
  f.prepend(li);
  while (f.children.length > 60) f.lastChild.remove();
}

function toast(msg, kind = 'info') {
  const wrap = $('#toasts');
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  wrap.appendChild(t);
  while (wrap.children.length > 3) wrap.firstChild.remove();
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3100);
}

// ---------- side panel ----------
function renderPlayers() {
  const r = round; if (!r) return;
  const g = r.game;
  const ranked = [...g.players];
  if (g.mode === 'race') ranked.sort((a, b) => b.bestWarmth - a.bestWarmth || b.placed - a.placed);
  $('#players').innerHTML = ranked.map(p => `
    <li style="--c:${p.color}" class="${p.id === 'you' ? 'you' : ''}">
      <i class="av">${p.id === 'you' ? '★' : esc(p.name[0])}</i>
      <span class="pn">${esc(p.name)}${p.isBot ? `<small>${BOT_SKILL[p.skill]?.label || 'bot'}</small>` : '<small>you</small>'}</span>
      <span class="ps"><b>${p.placed}</b> words${g.showWarmth() ? `<span class="pips-txt" title="Best warmth">${'●'.repeat(p.bestWarmth)}${'○'.repeat(g.len - p.bestWarmth)}</span>` : ''}</span>
    </li>`).join('');
}
$('#side-toggle').addEventListener('click', () => { $('#side').classList.toggle('collapsed'); if (round?.board.autoFit) setTimeout(() => round?.board.fit(), 260); });

// ---------- selection & input ----------
function onNodeClick(node) {
  const r = round; if (!r) return;
  if (r.targeting) { applyTargetPower(node); return; }
  if (node.isTarget) return;
  select(r.selected === node.id ? null : node.id);
  $('#word-input').focus({ preventScroll: true });
}

function select(id, { quiet = false } = {}) {
  const r = round; if (!r) return;
  r.selected = id;
  r.board.setSelected(id);
  if (!quiet && id) {
    const n = r.game.node(id);
    const open = r.game.openMoves(n.word).length;
    if (!open) toast(`${up(n.word)} is a dead end — every neighbour is used.`, 'warn');
  }
  updateInput();
}

function buildTiles() {
  const len = round.game.len;
  const input = $('#word-input');
  input.maxLength = len;
  input.value = '';
  $('#tiles').innerHTML = Array.from({ length: len }, () => '<i></i>').join('');
}

function currentParentPreview() {
  const r = round; const g = r.game;
  const word = $('#word-input').value.toLowerCase();
  const me = g.player('you');
  const leap = me.leapArmed && me.powers.leap > 0;
  const sel = r.selected ? g.node(r.selected) : null;
  let cands = word.length === g.len ? g.candidateParents('you', word, { leap }).filter(n => !g.words.has(word)) : [];
  // Partial input: highlight words that still could be parents.
  if (word.length && word.length < g.len) {
    cands = [...g.nodes.values()].filter(n => g.canBuildOn('you', n) && !n.isTarget && hamming(n.word.slice(0, word.length), word) <= (leap ? 2 : 1));
  }
  let parent = null;
  if (word.length === g.len && cands.length) {
    if (sel && cands.includes(sel)) parent = sel;
    else {
      cands.sort((a, b) => hamming(a.word, word) - hamming(b.word, word) || b.createdAt - a.createdAt);
      parent = cands[r.cycleIdx % cands.length];
    }
  }
  return { word, cands, parent, sel, leap };
}

function updateInput() {
  const r = round; if (!r) return;
  const g = r.game;
  const { word, cands, parent, sel, leap } = currentParentPreview();
  const base = parent || sel;
  const tileEls = $$('#tiles i');
  tileEls.forEach((t, i) => {
    const c = word[i] || '';
    t.textContent = c.toUpperCase();
    t.className = '';
    if (c) t.classList.add('filled');
    if (base && c && base.word[i] !== c) t.classList.add('chg');
    if (!c && base) { t.textContent = base.word[i].toUpperCase(); t.classList.add('ghost'); }
    if (i === word.length) t.classList.add('caret');
  });
  r.board.setCandidates(word.length ? cands.map(n => n.id) : []);
  $('#from-word').textContent = sel ? up(sel.word) : parent ? up(parent.word) : 'auto';
  $('#from-chip').classList.toggle('auto', !sel);
  $('#word-entry').classList.toggle('leap', leap);

  const st = $('#dock-status');
  st.className = 'dock-status';
  if (g.status !== 'playing') { st.textContent = g.status === 'ready' ? 'Get ready…' : 'Round over.'; return; }
  if (r.targeting) { st.textContent = r.targeting === 'prune' ? '✂ Tap a rival\'s unbranched tip word to prune it. (Esc to cancel)' : '❄ Tap one of your words to freeze it for 10s. (Esc to cancel)'; st.classList.add('info'); return; }
  if (!word) {
    if (sel) {
      const open = g.openMoves(sel.word).length;
      st.innerHTML = `Building from <b>${up(sel.word)}</b> · ${open ? `${open} open move${open === 1 ? '' : 's'}` : 'dead end'}${leap ? ' · <b class="gold">Leap armed: change up to 2 letters</b>' : ''}`;
    } else st.innerHTML = leap ? '<b class="gold">⤴ Leap armed</b> — your next word may change two letters.' : 'Type a word that changes one letter of any word on the tree — or tap a word first.';
    return;
  }
  if (word.length < g.len) { st.textContent = `${g.len - word.length} more letter${g.len - word.length === 1 ? '' : 's'}…`; return; }
  const res = g.check('you', parent?.id || sel?.id || null, word, { leap });
  if (res.ok) {
    st.innerHTML = `✓ <b>${up(word)}</b> grows from <b>${up(res.parent.word)}</b>${res.leapUsed ? ' <b class="gold">(uses Leap)</b>' : ''}${word === g.target ? ' — <b class="gold">that\'s the Crown!</b>' : ''}${cands.length > 1 && !sel ? ` <span class="muted">· Tab to switch (${cands.length})</span>` : ''}`;
    st.classList.add('ok');
  } else { st.textContent = '✗ ' + res.reason; st.classList.add('bad'); }
}

function submit() {
  const r = round; if (!r) return;
  const g = r.game;
  const { word, parent, sel } = currentParentPreview();
  if (g.status !== 'playing') return;
  if (word.length !== g.len) { toast(`Words need ${g.len} letters.`, 'err'); sfx.reject(); return; }
  const res = g.addWord('you', parent?.id || sel?.id || null, word);
  if (res.ok) { $('#word-input').value = ''; r.cycleIdx = 0; }
  else r.board.reject(parent?.id || sel?.id);
  updateInput();
}

$('#word-input').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/[^a-z]/gi, '').toLowerCase();
  if (round) { round.cycleIdx = 0; updateInput(); }
});
$('#word-input').addEventListener('keydown', (e) => {
  if (!round) return;
  if (e.key === 'Enter') { e.preventDefault(); submit(); }
  else if (e.key === 'Tab') { e.preventDefault(); cycleParent(); }
  else if (e.key === 'Escape') { e.preventDefault(); escape(); }
  else if (/^[0-5]$/.test(e.key)) { e.preventDefault(); hotkey(e.key); }
  else if (e.key === '+' || e.key === '=') { e.preventDefault(); round.board.zoomBy(1.2); }
  else if (e.key === '-') { e.preventDefault(); round.board.zoomBy(1 / 1.2); }
});
$('#btn-grow').addEventListener('click', () => { submit(); $('#word-input').focus(); });
$('#word-entry').addEventListener('click', () => $('#word-input').focus());
$('#from-chip').addEventListener('click', () => { if (round?.selected) select(null); else cycleParent(); $('#word-input').focus(); });

function cycleParent() {
  const r = round;
  const { word, cands } = currentParentPreview();
  if (word.length === r.game.len && cands.length > 1) {
    if (r.selected) { r.selected = null; r.board.setSelected(null); }
    r.cycleIdx++;
    updateInput();
    const { parent } = currentParentPreview();
    if (parent) r.board.focusNode(parent.id, { keepAuto: true });
    return;
  }
  // No word typed: cycle selection through open nodes, warmest first.
  const g = r.game;
  const open = [...g.nodes.values()].filter(n => !n.isTarget && g.canBuildOn('you', n) && !g.isDeadEnd(n))
    .sort((a, b) => g.warmth(b.word) - g.warmth(a.word) || b.createdAt - a.createdAt);
  if (!open.length) return;
  const i = open.findIndex(n => n.id === r.selected);
  const next = open[(i + 1) % open.length];
  select(next.id, { quiet: true });
  r.board.focusNode(next.id, { keepAuto: true });
}

function escape() {
  const r = round;
  if (r.targeting) setTargeting(null);
  else if ($('#word-input').value) { $('#word-input').value = ''; updateInput(); }
  else select(null);
}

document.addEventListener('keydown', (e) => {
  if (!round || document.body.dataset.screen !== 'game') return;
  if (!$('#modal').hidden) return;
  if (e.target === $('#word-input')) return;
  if (e.key === 'Escape') { escape(); return; }
  if (/^[0-5]$/.test(e.key)) { hotkey(e.key); return; }
  if (/^[a-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) $('#word-input').focus(); // type-anywhere
  if (e.key === 'Enter') submit();
});

function hotkey(k) {
  const r = round;
  if (k === '0') { r.board.setAutoFit(true); return; }
  const type = POWER_ORDER[Number(k) - 1];
  if (type) usePower(type);
}

// ---------- powers ----------
function renderPowers() {
  const r = round; if (!r) return;
  const g = r.game;
  const me = g.player('you');
  const keys = POWER_ORDER.filter(k => {
    if ((k === 'prune' || k === 'freeze') && g.mode !== 'race') return false;
    if (k === 'leap') return me.powers.leap > 0 || g.rules.leapMode === 'stall' || r.spec.powers.leap;
    return (r.spec.powers[k] || 0) > 0;
  });
  const html = keys.map(k => {
    const n = me.powers[k];
    const active = (k === 'leap' && me.leapArmed) || r.targeting === k;
    const disabled = n <= 0 || g.status !== 'playing';
    const sub = k === 'leap' && n <= 0 && g.rules.leapMode === 'stall' ? 'on stall' : `×${n}`;
    return `<button class="power ${active ? 'active' : ''}" data-power="${k}" ${disabled ? 'disabled' : ''} title="${esc(POWER_INFO[k].desc)}">
      <span class="p-ico">${POWER_ICON[k]}</span><span class="p-name">${POWER_INFO[k].name}</span><span class="p-n">${sub}</span><kbd>${POWER_ORDER.indexOf(k) + 1}</kbd></button>`;
  }).join('');
  const el = $('#powers');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
$('#powers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-power]');
  if (b && !b.disabled) usePower(b.dataset.power);
  $('#word-input').focus({ preventScroll: true });
});

function usePower(type) {
  const r = round; const g = r.game;
  if (g.status !== 'playing') return;
  const me = g.player('you');
  if (me.powers[type] <= 0) { toast(`No ${POWER_INFO[type].name} left.`, 'err'); return; }
  if (type === 'hint') { if (!g.useHint('you')) toast('No promising open words to hint at.', 'warn'); }
  else if (type === 'seed') { if (!g.useSeed('you')) toast('Couldn\'t find a stepping stone right now.', 'warn'); }
  else if (type === 'leap') { g.armLeap('you', !me.leapArmed); if (me.leapArmed) { sfx.power(); toast('⤴ Leap armed — your next word may change two letters.', 'info'); } }
  else if (type === 'prune' || type === 'freeze') setTargeting(r.targeting === type ? null : type);
  renderPowers(); updateInput();
}
function setTargeting(type) {
  round.targeting = type;
  $('#screen-game').classList.toggle('targeting', !!type);
  $('#screen-game').dataset.targeting = type || '';
  renderPowers(); updateInput();
}
function applyTargetPower(node) {
  const r = round; const g = r.game;
  const type = r.targeting;
  const res = type === 'prune' ? g.usePrune('you', node.id) : g.useFreeze('you', node.id);
  if (!res.ok) { toast(res.reason, 'err'); sfx.reject(); return; }
  if (type === 'freeze') sfx.power();
  setTargeting(null);
}

// ---------- coach (tutorial tips) ----------
const COACH = {
  basics: (g) => `<b>How to grow:</b> type a word that changes one letter of <b>${up(g.root)}</b> — e.g. <b>${up(g.parPath[1])}</b> — and press <kbd>Enter</kbd>.`,
  warmth: () => '<b>Warmth:</b> the dots above each word count letters already in the Crown\'s spot. Build from the warmest word!',
  hint: () => 'Stuck? Press <b>💡 Hint</b> (or <kbd>1</kbd>) to pulse the most promising word.',
  leap: () => 'Arm <b>⤴ 2-Letter Leap</b> (<kbd>2</kbd>) to change two letters in one step. Only one per round!',
  seed: () => '<b>🌱 Seed Drop</b> (<kbd>3</kbd>) reveals a stepping-stone word. Build toward it — it snaps into the tree.',
  prune: () => '<b>✂ Prune</b> (<kbd>4</kbd>) snips a rival\'s tip word. <b>❄ Freeze</b> (<kbd>5</kbd>) protects your own word for 10s.',
};
function showCoach(kind) {
  const c = $('#coach');
  if (!kind || !COACH[kind]) { c.hidden = true; return; }
  c.innerHTML = `<div>${COACH[kind](round.game)}</div><button class="icon-btn sm" aria-label="Dismiss tip">✕</button>`;
  c.hidden = false;
  const refit = () => { if (round?.board.autoFit) round.board.fit(); };
  refit();
  c.querySelector('button').onclick = () => { c.hidden = true; refit(); };
  const g = round.game;
  const off = g.on('add', ({ player }) => { if (player.id === 'you' && kind === 'basics') { setTimeout(() => { c.hidden = true; refit(); }, 2500); off(); } });
  if (kind !== 'basics') setTimeout(() => { c.hidden = true; refit(); }, 14000);
}

// ---------- pause ----------
$('#btn-pause').addEventListener('click', pause);
function pause() {
  const r = round; if (!r || r.game.isOver()) return;
  r.clock.pause();
  openModal(`<div class="pause"><h2>Paused</h2><p class="muted">${up(r.spec.root)} → ${up(r.spec.target)} · ${fmt(r.game.remaining)} left</p>
    <div class="modal-actions col"><button class="btn primary big" id="p-resume">Resume</button><button class="btn" id="p-restart">Restart</button><button class="btn ghost" id="p-quit">Quit to menu</button></div></div>`,
  { onClose: () => r.clock.resume() });
  $('#p-resume').onclick = () => { closeModal(); r.clock.resume(); $('#word-input').focus(); };
  $('#p-restart').onclick = () => { closeModal(); startRound(r.spec); };
  if (r.spec.kind === 'duel') $('#p-restart').remove(); // no take-backs in a duel
  $('#p-quit').onclick = () => { closeModal(); endRoundCleanup(); show(r.spec.kind === 'campaign' ? 'campaign' : 'home'); };
}
document.addEventListener('visibilitychange', () => { if (document.hidden && round && round.game.status === 'playing' && $('#modal').hidden) pause(); });

$('#zoom-in').addEventListener('click', () => round?.board.zoomBy(1.25));
$('#zoom-out').addEventListener('click', () => round?.board.zoomBy(1 / 1.25));
$('#zoom-fit').addEventListener('click', () => round?.board.setAutoFit(true));

// ======================================================================
// Results
// ======================================================================
function finishRound() {
  const r = round;
  if (r.ended) return;
  r.ended = true;
  setTargeting(null);
  select(null);
  $('#word-input').blur();
  updateInput();
  const g = r.game;
  const spec = r.spec;
  const won = g.status === 'won';
  const youWon = won && (g.mode !== 'race' || g.winner?.id === 'you');
  const steps = won ? g.winPath.length - 1 : null;
  const timeMs = g.elapsed;
  const s = store.get();
  s.stats.played++; if (youWon) s.stats.won++; s.stats.words += g.player('you').placed;
  store.save();
  (youWon ? sfx.win : sfx.lose)();

  let stars = 0, starList = '';
  if (spec.kind === 'campaign') {
    const goals = [youWon, youWon && steps <= g.par + spec.slack, youWon && timeMs <= spec.starTime * 1000];
    stars = goals.filter(Boolean).length;
    if (stars) store.levelResult(spec.id, stars, timeMs);
    starList = `<div class="stars-big">${goals.map((ok, i) => `<i class="${ok ? 'on' : ''}" style="animation-delay:${0.25 + i * 0.25}s">★</i>`).join('')}</div>`;
  }
  let duelHtml = '', duelOver = false, duelTitle = '';
  if (spec.kind === 'duel') {
    const ser = spec.series;
    const opp = spec.bots[0];
    const rw = g.winner ? (g.winner.id === 'you' ? 'you' : 'bot') : null;
    ser.history.push(rw);
    if (rw) ser[rw]++;
    duelOver = ser.you >= ser.need || ser.bot >= ser.need;
    if (duelOver) {
      const rec = (s.duel ||= {})[opp.skill] ||= { w: 0, l: 0 };
      if (ser.you > ser.bot) rec.w++; else rec.l++;
      store.save();
      duelTitle = ser.you > ser.bot ? `You beat ${esc(opp.name)} ${ser.you}–${ser.bot}!` : `${esc(opp.name)} wins the duel ${ser.bot}–${ser.you}`;
    }
    duelHtml = duelScoreboard(spec, rw);
  }
  let shareText = '';
  if (spec.kind === 'daily' && won) {
    const dk = dailyKey(spec.daily);
    const prev = s.daily[dk];
    if (!prev || steps < prev.steps || (steps === prev.steps && timeMs < prev.time)) { s.daily[dk] = { steps, time: timeMs, par: g.par }; store.save(); }
    const heat = g.winPath.slice(1).map(n => ['⬜', '🟫', '🟧', '🟨', '🟩', '🟩'][Math.round(matches(n.word, g.target) / g.len * 4)]).join('');
    shareText = `Word Tree #${spec.daily.number}${spec.daily.vocab === 'everyday' ? '' : ` (${WORD_LEVELS[spec.daily.vocab].label})`} 🌳\n${up(g.root)} → ${up(g.target)}\n${heat}\n${steps} steps (par ${g.par}) · ⏱ ${fmt(timeMs)}`;
  }

  const title = youWon ? (g.mode === 'race' ? 'You won the race!' : 'Crown reached!')
    : won ? `${esc(g.winner.name)} won the race`
    : g.mode === 'race' && g.winner ? (g.winner.id === 'you' ? 'Time! Your branch was closest' : `Time! ${esc(g.winner.name)} got closest`)
    : 'Time\'s up!';
  const emoji = youWon ? '🏆' : won ? '🥈' : g.winner?.id === 'you' ? '🥇' : '🍂';
  const chain = (nodes) => nodes.map(n => `<span class="chain-w" style="--c:${n.owner ? g.player(n.owner).color : n.isRoot ? '#c9a27e' : '#ffd76a'}">${up(n.word)}</span>`).join('<i>›</i>');
  const parChain = g.parPath.map((w, i) => `<span class="chain-w par ${i === 0 ? 'r' : i === g.parPath.length - 1 ? 'c' : ''}">${up(w)}</span>`).join('<i>›</i>');
  const contrib = g.players.filter(p => p.placed || !p.isBot).sort((a, b) => b.placed - a.placed)
    .map(p => `<span class="pl" style="--c:${p.color}"><i>${p.id === 'you' ? '★' : esc(p.name[0])}</i>${esc(p.name)} <b>${p.placed}</b></span>`).join('');
  const onPath = won ? g.winPath.filter(n => n.owner === 'you').length : 0;
  const next = spec.kind === 'campaign' ? nextLevel(spec.id) : null;

  r.showResults = () => {
    if (round !== r) return;
    openModal(`
    <div class="results ${youWon ? 'win' : 'lose'}">
      <div class="res-emoji">${duelOver ? (spec.series.you > spec.series.bot ? '👑' : '🤖') : emoji}</div>
      <h2>${duelOver ? duelTitle : title}</h2>
      ${duelOver ? `<p class="muted">${title}</p>` : ''}
      ${starList}${duelHtml}
      <div class="res-stats">
        <div><b>${won ? steps : '—'}</b><small>path steps${won && g.winPath.some(n => n.leap) ? ' (with Leap)' : ''}</small></div>
        <div><b>${g.par}</b><small>par</small></div>
        <div><b>${fmt(timeMs)}</b><small>time</small></div>
        <div><b>${g.nodes.size}</b><small>words on tree</small></div>
      </div>
      ${g.winPath?.length ? `<h4>${won ? 'Winning path' : 'Closest branch'}</h4><div class="chain">${chain(g.winPath)}</div>` : ''}
      <h4>Shortest possible path</h4><div class="chain">${parChain}</div>
      ${g.vocabLevel !== 'advanced' && g.levelPath && g.levelPath.length > g.parPath.length ? `<h4>Using only ${WORD_LEVELS[g.vocabLevel].label.toLowerCase()} words · ${g.levelPath.length - 1} steps</h4><div class="chain">${g.levelPath.map((w, i) => `<span class="chain-w par ${i === 0 ? 'r' : i === g.levelPath.length - 1 ? 'c' : ''}">${up(w)}</span>`).join('<i>›</i>')}</div>` : ''}
      ${won && g.mode !== 'race' && g.players.length > 1 ? `<p class="muted">You placed ${onPath} of the ${steps} words on the winning path.</p>` : ''}
      <h4>Words placed</h4><div class="intro-players">${contrib}</div>
      ${spec.kind === 'campaign' && youWon && !next ? '<p class="gold big-msg">🌳 You conquered the Ancient Grove! Try Hard Quick Play or the Daily Tree next.</p>' : ''}
      <div class="modal-actions">
        <button class="btn ghost" id="r-menu">${spec.kind === 'campaign' ? 'Levels' : 'Menu'}</button>
        <button class="btn ghost" id="r-view">View tree</button>
        ${shareText ? '<button class="btn" id="r-share">Share 📋</button>' : ''}
        ${spec.kind === 'duel' ? '' : `<button class="btn" id="r-retry">${spec.kind === 'quick' ? 'Same puzzle' : 'Retry'}</button>`}
        ${next && stars ? '<button class="btn primary" id="r-next">Next level ▶</button>' : spec.kind === 'quick' ? '<button class="btn primary" id="r-new">New puzzle ▶</button>' : ''}
        ${spec.kind === 'duel' ? `<button class="btn primary" id="r-duel">${duelOver ? 'Rematch ▶' : `Round ${spec.series.round + 1} ▶`}</button>` : ''}
      </div>
    </div>`, { dismissable: false });
    $('#r-menu').onclick = () => { closeModal(); endRoundCleanup(); show(spec.kind === 'campaign' ? 'campaign' : 'home'); };
    if ($('#r-retry')) $('#r-retry').onclick = () => { closeModal(); startRound(spec); };
    if ($('#r-duel')) $('#r-duel').onclick = () => { closeModal(); duelOver ? startDuel() : startDuel(spec.series); };
    $('#r-view').onclick = () => { closeModal(); showReviewBar(); };
    if ($('#r-next')) $('#r-next').onclick = () => { closeModal(); openLevelIntro(next); };
    if ($('#r-new')) $('#r-new').onclick = () => { closeModal(); startQuick(); };
    if ($('#r-share')) $('#r-share').onclick = async () => {
      try { await navigator.clipboard.writeText(shareText); toast('Copied result to clipboard!', 'info'); }
      catch { toast(shareText, 'info'); }
    };
  };
  setTimeout(r.showResults, won ? 1400 : 900);
}

function showReviewBar() {
  const st = $('#dock-status');
  st.innerHTML = '<button class="btn primary" id="back-results">Show results</button> <span class="muted">Pan & zoom around the finished tree.</span>';
  $('#back-results').onclick = () => round?.showResults();
}

// ======================================================================
// Android app (Capacitor) integration — hardware back button
// ======================================================================
const CapApp = window.Capacitor?.Plugins?.App;
if (window.Capacitor?.isNativePlatform?.()) document.body.classList.add('native');
if (CapApp) {
  CapApp.addListener('backButton', () => {
    const screen = document.body.dataset.screen;
    if (!$('#modal').hidden) {
      if ($('#p-resume')) $('#p-resume').click();
      else if ($('#r-menu')) $('#r-menu').click();
      else if ($('#intro-back')) $('#intro-back').click();
      else closeModal();
    } else if (screen === 'game') {
      if (round && !round.game.isOver()) pause();
      else { endRoundCleanup(); show('home'); }
    } else if (screen !== 'home') show('home');
    else CapApp.exitApp();
  });
  // Pause automatically when the app goes to the background.
  CapApp.addListener('pause', () => { if (round && round.game.status === 'playing' && $('#modal').hidden) pause(); });
}

// ======================================================================
// Boot
// ======================================================================
applyMotion();
show('home');
// Deep links: #daily, #quick, #campaign, #howto
const hash = location.hash.replace('#', '');
if (['daily', 'quick', 'campaign', 'howto', 'duel'].includes(hash)) show(hash);
