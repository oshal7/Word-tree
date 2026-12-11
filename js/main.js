import { Game, DIFFICULTY, COMBO_MS } from './engine.js';
import { Bot, BOT_NAMES, BOT_SKILL, PERSONAS, botNames } from './bots.js';
import { Board } from './board.js';
import { CHAPTERS, ALL_LEVELS, levelById, nextLevel, generatePuzzle, dailyPuzzle, todayKey, QUICK_PRESETS, WORD_LEVELS, weeklyTwist, RUN, runDifficulty } from './levels.js';
import { getDict, hamming, matches } from './dict.js';
import { store } from './storage.js';
import { lookup, prefetchDefs, canSpeak, speak } from './defs.js';
import { HostRoom, GuestRoom, cleanCode } from './net.js';
import { snapshot, applySnapshot, trackEffects } from './netgame.js';
import { sfx, haptic } from './audio.js';
import { mountDemo } from './demo.js';
import { music } from './music.js';
import { initRemote, focusEl } from './remote.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const up = (w) => w.toUpperCase();
const fmt = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------- TV (Android TV, Google TV, Fire TV, smart-TV browsers) ----------
// TVs have no touchscreen and no mouse: everything is driven by the remote's arrows + OK.
// Detected automatically; Settings → "TV & remote layout" (or ?tv=1 / ?tv=0) overrides it.
function detectTV() {
  const q = new URLSearchParams(location.search).get('tv');
  if (q != null) return q !== '0';
  const saved = store.get().tv;
  if (typeof saved === 'boolean') return saved;
  return /Android TV|GoogleTV|Google TV|\bAFT[A-Z]|BRAVIA|SHIELD|Chromecast|SMART-?TV|SmartTV|HbbTV|Tizen|Web0S|webOS|NetCast|\bTV\b/i.test(navigator.userAgent)
    || !!(window.matchMedia?.('(any-pointer: none)').matches && window.matchMedia?.('(any-hover: none)').matches);
}
let TV = detectTV();
document.body.classList.toggle('tv', TV);

const COLORS = ['#5ee6a8', '#ff8fab', '#7cc8ff', '#ffb84d', '#c39bff', '#ff6b6b', '#9be15d', '#4dd6d6'];
const MODE_LABEL = { solo: 'Solo', coop: 'Team up', race: 'Race' };
const POWER_ORDER = ['hint']; // the only power left: unlimited hints

// ======================================================================
// Screens
// ======================================================================
let homeDemo = null;
function show(id) {
  for (const s of $$('.screen')) s.hidden = s.id !== `screen-${id}`;
  document.body.dataset.screen = id;
  // The example tree only animates while it's on screen.
  homeDemo?.stop(); howtoDemo?.stop();
  music.scene(id === 'game' ? 'game' : 'menu');
  if (id === 'home') { renderHome(); (homeDemo ||= mountDemo($('#home-demo'), { reducedMotion: () => !!store.get().reducedMotion })).play(); }
  if (id === 'play') playStep();
  if (id === 'modes') renderModes();
  if (id === 'settings') renderSettings();
  if (id === 'campaign') renderCampaign();
  if (id === 'quick') renderQuick();
  if (id === 'howto') renderHowTo();
  if (id === 'duel') { duelStep = 1; renderDuel(); }
  if (id === 'online') renderOnline();
  if (id === 'party') renderParty();
  if (id === 'daily') { show('home'); startDaily(); }
  if (id === 'run') { show('home'); startRun(); }
  if (id === 'twist') { show('home'); startTwist(); }
  if (TV && id !== 'game') setTimeout(() => { if ($('#modal').hidden && document.body.dataset.screen === id) focusHome(); }, 0);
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
    `<button class="${k === cur ? 'on' : ''}" data-vocab="${k}"><span class="v-ico">${v.icon}</span><b>${v.label}</b><small>${v.desc}</small></button>`).join('')}</div>`;
  for (const b of $$('[data-vocab]', el)) b.addEventListener('click', () => { store.set({ vocab: b.dataset.vocab }); onChange(); });
}

// ---------- Play screen: two words, shuffle, start ----------
const startState = { difficulty: store.get().startDiff || 'easy', pair: null, key: '' };
function renderStart(reshuffle = false) {
  const v = vocab();
  const key = startState.difficulty + ':' + v;
  if (reshuffle || !startState.pair || startState.key !== key) {
    startState.pair = generatePuzzle(startState.difficulty, Math.random, v);
    startState.key = key;
  }
  const { root, target } = startState.pair;
  $('#start-root').innerHTML = tiles(root, 'root');
  $('#start-crown').innerHTML = tiles(target, 'crown');
  if (reshuffle) {
    const w = $('.play-words');
    w.classList.remove('flip'); void w.offsetWidth; w.classList.add('flip');
  }
  for (const b of $$('#start-diff button')) { const on = b.dataset.v === startState.difficulty; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  const timed = store.get().timer !== false;
  $('#start-timer').setAttribute('aria-checked', timed);
  $('#play-meta').textContent = timed ? `⏱ ${fmt(QUICK_PRESETS[startState.difficulty].time * 1000)} to reach the Crown` : 'Take your time — no clock';
}
/** Play is one screen: your level (remembered), the two words, Start. Two taps from Home to playing. */
function playStep() {
  $('#screen-play').dataset.step = 'words';
  renderStart();
  const focus = $('#start-play');
  if (focus && !matchMedia('(pointer: coarse)').matches) focus.focus({ preventScroll: true });
}
$('#play-back').addEventListener('click', () => show('home'));
$('#start-shuffle').addEventListener('click', () => { sfx.unlock(); sfx.other(); haptic('light'); renderStart(true); });
$('#start-diff').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  sfx.unlock(); haptic('light');
  startState.difficulty = b.dataset.v; store.set({ startDiff: b.dataset.v });
  renderStart(true);
});
$('#start-timer').addEventListener('click', () => { store.set({ timer: store.get().timer === false }); renderStart(); });
$('#start-play').addEventListener('click', () => { sfx.unlock(); playNow(); });
function playNow(pair = startState.pair) {
  const d = startState.difficulty;
  startRound({
    kind: 'start', name: 'Play', root: pair.root, target: pair.target, mode: 'solo', difficulty: d, bots: [],
    powers: { hint: 3, leap: d === 'easy' ? 0 : 1, seed: 1 }, time: QUICK_PRESETS[d].time, untimed: store.get().timer === false,
  });
}

// ---------- Home (main menu), More modes, Settings ----------
const isNative = !!window.Capacitor?.isNativePlatform?.();
function renderHome() {
  const s = store.get();
  const d = dailyPuzzle(undefined, vocab());
  $('#daily-dot').hidden = !!s.daily[dailyKey(d)]; // a small dot until today's puzzle is solved
  const st = dailyStreak();
  $('#daily-streak').hidden = st < 2;
  $('#daily-streak').textContent = `🔥${st}`;
}
/** Days in a row with a solved Daily Tree (any word level), counting today or — if today isn't done yet — yesterday. */
function dailyStreak() {
  const days = new Set(Object.keys(store.get().daily || {}).map(k => k.slice(0, 10)));
  const day = new Date();
  if (!days.has(todayKey(day))) day.setDate(day.getDate() - 1);
  let n = 0;
  while (days.has(todayKey(day))) { n++; day.setDate(day.getDate() - 1); }
  return n;
}
function renderModes() {
  const s = store.get();
  const bestRun = s.best?.runTrees || 0;
  $('#home-run-sub').textContent = bestRun ? `Best ${bestRun} trees` : 'Endless';
  const tw = weeklyTwist(new Date(), vocab());
  $('#home-twist-ico').textContent = tw.icon;
  $('#home-twist-name').textContent = tw.name;
  const dr = Object.values(s.duel || {}).reduce((a, d) => ({ w: a.w + d.w, l: a.l + d.l }), { w: 0, l: 0 });
  $('#home-duel-sub').textContent = dr.w + dr.l ? `${dr.w}W – ${dr.l}L` : '1 vs 1';
}
function renderSettings() {
  const s = store.get();
  vocabPicker($('#vocab-home'), renderSettings);
  $('#player-name').value = s.name === 'You' ? '' : s.name;
  $('#player-name').placeholder = 'Your name';
  $('#toggle-music').setAttribute('aria-checked', s.music !== false);
  $('#toggle-sound').setAttribute('aria-checked', !!s.sound);
  $('#toggle-haptics').setAttribute('aria-checked', s.haptics !== false);
  $('#toggle-motion').setAttribute('aria-checked', !!s.reducedMotion);
  $('#toggle-tv').setAttribute('aria-checked', TV);
  $('#get-app').hidden = isNative;
}
$('#player-name').addEventListener('input', (e) => store.set({ name: e.target.value.trim().slice(0, 12) || 'You' }));
$('#toggle-sound').addEventListener('click', () => { store.set({ sound: !store.get().sound }); renderSettings(); });
$('#toggle-music').addEventListener('click', () => { music.setEnabled(store.get().music === false); renderSettings(); });
// Browsers only allow sound after a tap or key press: the first one starts the music.
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { sfx.unlock(); music.unlock(); }, { capture: true, passive: true });
$('#toggle-haptics').addEventListener('click', () => { store.set({ haptics: store.get().haptics === false }); haptic('medium'); renderSettings(); });
$('#toggle-motion').addEventListener('click', () => { store.set({ reducedMotion: !store.get().reducedMotion }); applyMotion(); renderSettings(); });
$('#toggle-tv').addEventListener('click', () => {
  TV = !TV; store.set({ tv: TV });
  document.body.classList.toggle('tv', TV);
  renderSettings();
});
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
  const qn = botNames(Array.from({ length: Math.max(0, quick.players - 1) }, () => ({ skill: quick.mode === 'coop' && quick.skill === 'expert' ? 'skilled' : quick.skill })));
  $('#quick-setup').innerHTML = `
    <div class="field"><label>Mode</label>${seg('mode', [
      ['coop', '🤝 Team up'],
      ['race', '🏁 Race'],
      ['solo', '🧘 Solo']], quick.mode)}</div>
    <div class="field" id="q-vocab"></div>
    <div class="field"><label>Difficulty</label>${seg('difficulty', [
      ['easy', 'Easy'],
      ['medium', 'Medium'],
      ['hard', 'Hard']], quick.difficulty)}</div>
    <div class="field ${quick.mode === 'solo' ? 'disabled' : ''}"><label>Players <span class="hint-txt">you + ${Math.max(0, quick.players - 1)} bot${quick.players === 2 ? '' : 's'}</span></label>
      <div class="stepper"><button data-step="-1" aria-label="Fewer players">−</button><output>${quick.players}</output><button data-step="1" aria-label="More players">+</button>
      <div class="avatars">${Array.from({ length: quick.players }, (_, i) => `<i style="background:${COLORS[i]}">${i === 0 ? '★' : qn[i - 1][0]}</i>`).join('')}</div></div></div>
    <div class="field ${quick.mode === 'solo' ? 'disabled' : ''}"><label>Bot skill</label>${seg('skill', Object.entries(BOT_SKILL).map(([k, v]) => [k, v.label]), quick.skill)}</div>
    <div class="field"><label>Time limit</label>${seg('minutes', [[0, `Auto (${fmt(preset.time * 1000)})`], [2, '2 min'], [3, '3 min'], [4, '4 min'], [5, '5 min']], quick.minutes)}</div>
    <details class="field custom"><summary>Custom words (optional)</summary>
      <div class="custom-row"><input id="q-root" placeholder="Root" maxlength="5" value="${esc(quick.root)}"><span>→</span><input id="q-target" placeholder="Crown" maxlength="5" value="${esc(quick.target)}"></div>
      <p class="hint-txt" id="q-custom-msg">Leave blank for a random puzzle matched to the difficulty.</p>
    </details>
    <button class="btn big primary start-btn" id="q-start">Start ▶</button>`;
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
    kind: 'quick', name: 'Custom game', root, target, mode: quick.mode, difficulty, bots, powers,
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

// ---------- weekly twist ----------
function startTwist() {
  const w = weeklyTwist(new Date(), vocab());
  openIntro({
    kind: 'twist', name: `Weekly Twist · ${w.name}`, root: w.root, target: w.target, mode: 'race', difficulty: w.difficulty,
    bots: [{ skill: 'rookie' }, { skill: 'skilled' }, { skill: 'rookie' }],
    powers: { hint: 1, prune: 1, freeze: 1, leap: w.twist === 'lock' ? 0 : 1 }, time: w.time,
    twist: w.twist, lockPos: w.lockPos,
    intro: `${w.icon} ${w.desc} Same puzzle for everyone this week — race 3 rivals to the Crown.`,
  });
}

// ---------- forest run (endless) ----------
function startRun() {
  const run = { index: -1, bankMs: RUN.startMs, score: 0, solved: 0, words: 0, bestCombo: 0, bridges: 0 };
  const spec = runSpec(run);
  openIntro({ ...spec, intro: `Solve tree after tree before your time runs out. Every Crown adds ${RUN.crownBonusMs / 1000}s (more on the shortest path). Stuck? Skip for −${RUN.skipCostMs / 1000}s. Trees get harder as you go.` });
}
function runSpec(run) {
  run.index++;
  const difficulty = runDifficulty(run.index);
  const { root, target } = generatePuzzle(difficulty, Math.random, vocab());
  return {
    kind: 'run', name: 'Forest Run', root, target, mode: 'solo', difficulty, bots: [],
    powers: { hint: 1, leap: difficulty === 'easy' ? 0 : 1 }, time: run.bankMs / 1000, run,
  };
}
/** Fold a finished/skipped puzzle into the run totals. */
function bankRun(r) {
  const run = r.spec.run, me = r.game.player('you');
  run.score += me.score; run.words += me.placed; run.bridges += me.bridges;
  run.bestCombo = Math.max(run.bestCombo, me.bestCombo);
}
function runBanner(html) {
  const b = $('#run-banner');
  b.innerHTML = html; b.hidden = false;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  setTimeout(() => { b.hidden = true; }, 1500);
}
function runRoundEnd(r) {
  const g = r.game, run = r.spec.run;
  bankRun(r);
  if (g.status !== 'won') { finishRun(r); return; }
  run.solved++;
  const steps = g.winPath.length - 1;
  const bonus = RUN.crownBonusMs + Math.max(0, g.par + 2 - steps) * RUN.underParBonusMs;
  run.bankMs = Math.min(RUN.maxMs, g.remaining + bonus);
  sfx.win();
  runBanner(`<b>♛ ${up(g.target)}</b><small>+${Math.round(bonus / 1000)}s · tree ${run.solved} solved</small>`);
  setTimeout(() => { if (round === r) startRound(runSpec(run)); }, 1500);
}
function skipRunPuzzle() {
  const r = round, g = r.game, run = r.spec.run;
  if (g.status !== 'playing') return;
  const left = g.remaining - RUN.skipCostMs;
  if (left <= 1000) { g.timeLimitMs = g.elapsed; return; } // not enough time: the run ends
  r.ended = true;
  bankRun(r);
  run.bankMs = left;
  sfx.reject();
  runBanner(`<b>⏭ Skipped</b><small>−${RUN.skipCostMs / 1000}s</small>`);
  startRound(runSpec(run));
}
function finishRun(r) {
  const run = r.spec.run, g = r.game;
  const s = store.get();
  s.best ||= {};
  const prev = s.best.runTrees || 0;
  const best = run.solved > prev;
  if (best) s.best.runTrees = run.solved;
  s.stats.played++; s.stats.words += run.words;
  store.save();
  sfx.lose(); haptic('warn');
  setTimeout(() => {
    if (round !== r) return;
    openModal(`<div class="results">
      <div class="res-emoji">🌲</div>
      <h2>Forest Run over</h2>
      <div class="res-stats3">
        <div><small>Trees</small><b>${run.solved}</b></div>
        <div><small>Words</small><b>${run.words}</b></div>
        <div><small>Best</small><b>${Math.max(prev, run.solved)}</b></div>
      </div>
      ${best && run.solved ? '<p class="gold">New best run!</p>' : ''}
      <section class="res-words"><h4>Last tree · shortest path</h4><div class="chain">${g.parPath.map(w => `<span class="chain-w par">${up(w)}</span>`).join('<i>›</i>')}</div></section>
      <div class="modal-actions"><button class="btn ghost" id="r-menu" data-cancel>Menu <kbd class="k">Esc</kbd></button><button class="btn ghost" id="r-view">View tree</button><button class="btn primary" id="r-run" data-primary>Run again ▶ <kbd class="k">↵</kbd></button></div>
    </div>`, { dismissable: false });
    $('#r-menu').onclick = () => { closeModal(); endRoundCleanup(); show('home'); };
    $('#r-view').onclick = () => { closeModal(); showReviewBar(); };
    $('#r-run').onclick = () => { closeModal(); const fresh = { index: -1, bankMs: RUN.startMs, score: 0, solved: 0, words: 0, bestCombo: 0, bridges: 0 }; startRound(runSpec(fresh)); };
    r.showResults = () => finishRun(r);
    autoAdvance($('#r-run'));
  }, 900);
}

// ---------- bot taunts (races & duels) ----------
const tauntAt = new Map();
function taunt(player, kind, chance = 1) {
  const r = round;
  if (!r || !player?.isBot || r.game.mode !== 'race') return;
  const lines = PERSONAS[player.name]?.lines?.[kind];
  if (!lines || Math.random() > chance) return;
  const t = performance.now();
  if (t - (tauntAt.get(player.id) || 0) < 9000 && kind !== 'win') return;
  tauntAt.set(player.id, t);
  ticker(`<b style="color:${player.color}">${esc(player.name)}:</b> “${esc(lines[Math.floor(Math.random() * lines.length)])}”`, player.color);
}

// ---------- online multiplayer (rooms) ----------
// Host-authoritative: the host's device runs the real Game; guests mirror it (js/netgame.js) and send
// their moves as intents. Transport: peer-to-peer WebRTC rooms (js/net.js).
const ONLINE_DIFF = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const PUBLIC_URL = 'https://oshal7.github.io/Word-tree/';
let room = null; // { role: 'host'|'guest', net, lobby, me: gid, error, busy }
const onlineCfg = { mode: 'race', difficulty: 'easy', timer: true, minutes: 3, max: 4, ...(store.get().onlineCfg || {}) };
const isGuest = () => room?.role === 'guest' && round?.spec.kind === 'online';
const inOnlineRound = () => !!room && round?.spec.kind === 'online';

function inviteLink(code) {
  const http = /^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname);
  return `${http ? location.origin + location.pathname : PUBLIC_URL}?room=${code}`;
}

function renderOnline() {
  const el = $('#online-body');
  if (!room?.lobby) { renderOnlineSetup(el); return; }
  const l = room.lobby, host = room.role === 'host';
  const me = room.me, players = l.players;
  const slots = Array.from({ length: l.settings.max }, (_, i) => players[i]);
  const st = l.settings;
  const enough = players.filter(p => !p.waiting || !l.inGame).length >= 2;
  const keep = el.contains(document.activeElement) ? document.activeElement.id : ''; // remote focus survives updates
  el.innerHTML = `
    <div class="room-code">
      <small>Room code</small>
      <b>${l.code.split('').map(c => `<i>${c}</i>`).join('')}</b>
      <div class="room-share"><button class="btn" id="room-copy">Copy code</button><button class="btn" id="room-invite">Share invite 🔗</button></div>
      <div class="room-qr-wrap"><div class="room-qr" id="room-qr"></div><small>Scan with a phone to join</small></div>
    </div>
    <div class="room-chips"><span>${st.mode === 'race' ? '🏁 Race' : '🤝 Team up'}</span><span>📶 ${ONLINE_DIFF[st.difficulty]}</span>
      <span>${WORD_LEVELS[st.vocab].icon} ${WORD_LEVELS[st.vocab].label} words</span><span>⏱ ${st.timer ? `${st.minutes} min` : 'No timer'}</span></div>
    <h4 class="room-h">Players <span>${players.length}/${st.max}</span></h4>
    <ul class="room-players">${slots.map((p, i) => p ? `<li style="--c:${COLORS[i]}"><i class="av">${p.gid === 'h' ? '👑' : esc(p.name[0])}</i>
        <b>${esc(p.name)}${p.gid === me ? ' <small>(you)</small>' : ''}</b>${p.gid === 'h' ? '<small>host</small>' : p.waiting ? '<small>joins next round</small>' : ''}
        <span class="wins">${l.wins[p.gid] ? `🏆 ${l.wins[p.gid]}` : ''}</span></li>`
      : `<li class="empty"><i class="av">·</i><span>Waiting for a friend…</span></li>`).join('')}</ul>
    <p class="room-status" id="room-status">${l.inGame ? 'A round is in progress…' : host ? (enough ? 'Everyone in? Start when ready.' : 'Share the code — you need at least 2 players.') : 'Waiting for the host to start…'}</p>
    <div class="room-actions">
      <button class="btn ghost" id="room-leave">Leave room <kbd class="k">Esc</kbd></button>
      ${host ? `<button class="btn primary big" id="room-start" ${enough && !l.inGame ? '' : 'disabled'}>Start game ▶ <kbd class="k">↵</kbd></button>` : ''}
    </div>`;
  $('#room-copy').onclick = async () => { try { await navigator.clipboard.writeText(l.code); $('#room-copy').textContent = 'Copied ✓'; } catch { $('#room-copy').textContent = l.code; } };
  $('#room-invite').onclick = async () => {
    const url = inviteLink(l.code), text = `Join my Word Tree room: ${l.code}`;
    try { if (navigator.share) await navigator.share({ title: 'Word Tree', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); $('#room-invite').textContent = 'Link copied ✓'; } } catch { /* cancelled */ }
  };
  $('#room-leave').onclick = () => leaveRoom();
  if ($('#room-start')) $('#room-start').onclick = () => hostStartRound();
  renderQr($('#room-qr'), inviteLink(l.code));
  if (keep && $('#' + keep) && !$('#' + keep).disabled) focusEl($('#' + keep));
  else if (TV) focusEl($('#room-start:not([disabled])') || $('#room-leave'));
}
/** QR code of the invite link: on a TV, everyone joins by pointing their phone camera at the screen. */
async function renderQr(box, text) {
  if (!box || box.dataset.text === text) return;
  box.dataset.text = text;
  const { default: qrcode } = await import('./vendor/qrcode.js');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  box.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="QR code to join"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" rx="2" fill="#fff"/><path d="${d}" fill="#0d1f1b"/></svg>`;
}

function renderOnlineSetup(el) {
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  const code = new URLSearchParams(location.search).get('room') || '';
  el.innerHTML = `
    <p class="intro-text">Play live with 2–5 friends.</p>
    ${room?.error ? `<p class="hint-txt err online-err">${esc(room.error)}</p>` : ''}
    <div class="field"><label>Your name</label><input class="name-input" id="on-name" maxlength="12" autocomplete="off" spellcheck="false" value="${esc(/^you$/i.test(store.get().name || '') ? '' : store.get().name || '')}" placeholder="Your name"></div>
    <section class="online-card">
      <h3>Join a room</h3>
      <div class="join-row"><input id="on-code" class="code-input" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" value="${esc(cleanCode(code))}">
        <button class="btn primary" id="on-join">Join ▶</button></div>
    </section>
    <section class="online-card">
      <h3>Create a room</h3>
      <div class="field"><label>Mode</label>${seg('mode', [['race', '🏁 Race'], ['coop', '🤝 Co-op']], onlineCfg.mode)}</div>
      <div class="field"><label>Difficulty</label>${seg('difficulty', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], onlineCfg.difficulty)}</div>
      <div class="field" id="on-vocab"></div>
      <div class="field"><label>Timer</label>${seg('minutes', [[0, 'No timer'], [2, '2 min'], [3, '3 min'], [5, '5 min']], onlineCfg.timer ? onlineCfg.minutes : 0)}</div>
      <div class="field"><label>Players</label>${seg('max', [[2, '2'], [3, '3'], [4, '4'], [5, '5']], onlineCfg.max)}</div>
      <button class="btn big primary start-btn" id="on-create">Create room</button>
    </section>
    <p class="hint-txt">Needs internet.</p>`;
  for (const sg of $$('.seg[data-name]', el)) {
    sg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const k = sg.dataset.name, v = b.dataset.v;
      if (k === 'minutes') { onlineCfg.timer = v !== '0'; if (v !== '0') onlineCfg.minutes = Number(v); }
      else onlineCfg[k] = k === 'max' ? Number(v) : v;
      store.set({ onlineCfg: { ...onlineCfg } });
      renderOnline();
    });
  }
  vocabPicker($('#on-vocab'), renderOnline);
  $('#on-name').addEventListener('input', (e) => { const n = e.target.value.trim().slice(0, 12); if (n) store.set({ name: n }); });
  const nameOk = () => { const n = $('#on-name').value.trim().slice(0, 12) || (TV ? 'TV' : ''); if (!n || /^you$/i.test(n)) { $('#on-name').focus(); $('#on-name').classList.add('err'); return null; } store.set({ name: n }); return n; };
  $('#on-code').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
  $('#on-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#on-join').click(); } });
  $('#on-join').onclick = () => { const n = nameOk(); const c = cleanCode($('#on-code').value); if (!n) return; if (c.length !== 5) { $('#on-code').focus(); $('#on-code').classList.add('err'); return; } joinRoom(c, n); };
  $('#on-create').onclick = () => { const n = nameOk(); if (n) createRoom(n); };
}

function onlineBusy(msg) { $('#online-body').innerHTML = `<div class="online-busy"><div class="spinner"></div><p>${esc(msg)}</p><button class="btn ghost" id="on-cancel">Cancel</button></div>`; $('#on-cancel').onclick = () => leaveRoom(); }

async function createRoom(name) {
  const settings = { mode: onlineCfg.mode, difficulty: onlineCfg.difficulty, vocab: vocab(), timer: onlineCfg.timer, minutes: onlineCfg.minutes, max: onlineCfg.max };
  const net = new HostRoom(settings, name);
  room = { role: 'host', net, me: 'h', lobby: null };
  onlineBusy('Creating your room…');
  try { await net.open(); } catch (e) { room = { error: e.message }; renderOnline(); return; }
  if (room?.net !== net) { net.close(); return; }
  net.on('lobby', (l) => { if (room?.net === net) { room.lobby = l; if (document.body.dataset.screen === 'online') renderOnline(); } });
  net.on('join', (p) => { sfx.other(); if (inOnlineRound()) ticker(`👋 <b>${esc(p.name)}</b> joined — they'll play next round`, '#7cc8ff'); });
  net.on('leave', (p) => { if (inOnlineRound()) { ticker(`🚪 <b>${esc(p.name)}</b> left the room`, '#ff8fab'); round.board.setCursor(p.gid, null); } });
  net.on('message', (e) => room?.onMessage?.(e));
  room.lobby = net.lobby();
  renderOnline();
}

async function joinRoom(code, name) {
  const net = new GuestRoom(code, name);
  room = { role: 'guest', net, lobby: null };
  onlineBusy(`Joining room ${code}…`);
  net.on('message', (m) => onGuestMessage(net, m));
  net.on('closed', () => onHostGone(net));
  try { const w = await net.join(); if (room?.net !== net) { net.leave(); return; } room.me = w.gid; }
  catch (e) { if (room?.net === net) { room = { error: e.message }; renderOnline(); } return; }
  if (!room.lobby) onlineBusy('Connected — loading the room…');
}

function onGuestMessage(net, m) {
  if (room?.net !== net) return;
  if (m.t === 'lobby') { room.lobby = m; if (document.body.dataset.screen === 'online') renderOnline(); return; }
  if (m.t === 'start') { closeModal(); startRound(m.spec); return; }
  if (m.t === 'closed') { onHostGone(net); return; }
  room.onMessage?.(m);
}

function onHostGone(net) {
  if (room?.net !== net) return;
  const wasPlaying = inOnlineRound();
  room = null;
  if (wasPlaying) endRoundCleanup();
  openModal(`<div class="pause"><h2>Room closed</h2><p class="muted">The host left, or the connection was lost.</p>
    <div class="modal-actions"><button class="btn primary" id="gone-ok" data-primary data-cancel>OK <kbd class="k">↵</kbd></button></div></div>`, { dismissable: false });
  $('#gone-ok').onclick = () => { closeModal(); show('online'); };
}

function leaveRoom() {
  const r = room;
  room = null;
  if (r?.net) { if (r.role === 'host') r.net.close(); else r.net.leave(); }
  if (round?.spec.kind === 'online') endRoundCleanup();
  closeModal();
  show('online');
}

function hostStartRound() {
  if (room?.role !== 'host') return;
  const net = room.net, st = net.settings;
  const players = net.players.filter(p => p.online).map(p => { p.waiting = false; return { gid: p.gid, name: p.name }; });
  if (players.length < 2) return;
  const { root, target } = generatePuzzle(st.difficulty, Math.random, st.vocab);
  const leap = st.difficulty === 'easy' ? 0 : 1;
  room.roundNo = (room.roundNo || 0) + 1;
  const spec = {
    kind: 'online', name: 'Online room', root, target, mode: st.mode, difficulty: st.difficulty, vocab: st.vocab, bots: [],
    powers: st.mode === 'race' ? { hint: 1, leap, prune: 2, freeze: 2 } : { hint: 3, leap, seed: 1 },
    time: st.minutes * 60, untimed: !st.timer, online: { players, code: net.code, round: room.roundNo },
  };
  net.inGame = true;
  net.send({ t: 'start', spec });
  net.broadcastLobby();
  closeModal();
  startRound(spec);
}

/** Wire a just-started online round to the room (host broadcasts, guest mirrors). */
function attachOnline(r) {
  const g = r.game;
  if (room.role === 'host') {
    const gidOf = (id) => (id === 'you' ? 'h' : id);
    const fx = trackEffects(g, gidOf);
    const focus = {};
    let queued = false;
    const flush = () => {
      queued = false;
      if (round !== r || room?.role !== 'host') return;
      room.net.send({ t: 'snap', s: snapshot(g, gidOf, fx.take(), { focus: { ...focus, h: r.selected } }) });
    };
    r.netSync = () => { if (!queued) { queued = true; setTimeout(flush, 30); } };
    g.on('*', r.netSync);
    r.netTimer = setInterval(flush, 1000);
    g.on('hint', (e) => { if (e.playerId !== 'you') room?.net.send({ t: 'hint', id: e.node.id, steps: e.steps }, e.playerId); });
    g.on('reject', (e) => { if (e.playerId !== 'you') room?.net.send({ t: 'reject', reason: e.reason }, e.playerId); });
    g.on('win', ({ player }) => { const w = room.net.wins; const id = gidOf(player.id); w[id] = (w[id] || 0) + 1; });
    g.on('timeout', ({ winner }) => { if (winner && g.mode === 'race') { const w = room.net.wins; const id = gidOf(winner.id); w[id] = (w[id] || 0) + 1; } });
    room.onMessage = ({ from, m }) => {
      if (round !== r) return;
      if (m.t === 'focus') { focus[from] = m.id; r.board.setCursor(from, m.id); r.netSync(); return; }
      if (m.t !== 'act' || g.status !== 'playing' || !g.player(from)) return;
      if (m.a === 'add') g.addWord(from, m.parentId ?? null, String(m.word || '').slice(0, 5));
      else if (m.a === 'hint') g.useHint(from);
      else if (m.a === 'seed') g.useSeed(from);
      else if (m.a === 'leap') g.armLeap(from, !!m.on);
      else if (m.a === 'prune' || m.a === 'freeze') {
        const res = m.a === 'prune' ? g.usePrune(from, m.nodeId) : g.useFreeze(from, m.nodeId);
        if (!res.ok) room.net.send({ t: 'reject', reason: res.reason }, from);
      }
      r.netSync();
    };
  } else {
    const me = room.me;
    const localOf = (gid) => (gid === me ? 'you' : gid);
    room.onMessage = (m) => {
      if (round !== r) return;
      if (m.t === 'snap') {
        applySnapshot(g, m.s, localOf);
        for (const [gid, id] of Object.entries(m.s.focus || {})) if (gid !== me) r.board.setCursor(gid, id ?? null);
      } else if (m.t === 'hint' && g.node(m.id)) g.emit('hint', { playerId: 'you', node: g.node(m.id), steps: m.steps });
      else if (m.t === 'reject') g.emit('reject', { playerId: 'you', reason: m.reason });
    };
  }
}

/** Guest moves go to the host; the local mirror only validates them for instant feedback. */
function guestAdd(parentId, word) {
  const g = round.game;
  const me = g.player('you');
  const res = g.check('you', parentId, word, { leap: me.leapArmed && me.powers.leap > 0 });
  if (!res.ok) { g.emit('reject', { playerId: 'you', reason: res.reason }); return res; }
  room.net.send({ t: 'act', a: 'add', parentId: res.parent.id, word: res.word });
  return { ok: true };
}
const guestAct = (a, extra = {}) => room?.net.send({ t: 'act', a, ...extra });

// ---------- bot duel ----------
const DUEL_OPPONENTS = [
  { skill: 'sprout', name: 'Pip', color: '#9be15d', blurb: 'Still learning to spell. Slow and curious.' },
  { skill: 'rookie', name: 'Juno', color: '#7cc8ff', blurb: 'Knows the basics, sometimes wanders off.' },
  { skill: 'skilled', name: 'Ravi', color: '#ffb84d', blurb: 'Quick, sharp, and loves stealing branches.' },
  { skill: 'expert', name: 'Odile', color: '#ff6b6b', blurb: 'Lightning fast. Prunes without mercy.' },
];
const duelCfg = { skill: 'rookie', difficulty: 'easy', seconds: 120, best: 3, ...(store.get().duelCfg || {}) };

let duelStep = 1;
/** Two steps: 1) pick your opponent, 2) match settings + Start (straight into round 1). */
function renderDuel() {
  const rec = store.get().duel || {};
  const el = $('#duel-setup');
  if (duelStep === 1) {
    el.innerHTML = `
      <p class="step-label"><b>Step 1 of 2</b> · Choose your opponent</p>
      <div class="opp-grid">${DUEL_OPPONENTS.map(o => {
        const r = rec[o.skill];
        return `<button class="opp ${duelCfg.skill === o.skill ? 'on' : ''}" data-skill="${o.skill}" style="--c:${o.color}">
          <i class="av">${o.name[0]}</i><b>${o.name}</b><small class="opp-skill">${BOT_SKILL[o.skill].label}</small>
          <span class="opp-blurb">${o.blurb}</span><span class="opp-rec">${r ? `${r.w}W – ${r.l}L` : 'Not yet played'}</span></button>`;
      }).join('')}</div>`;
    for (const b of $$('.opp', el)) b.addEventListener('click', () => { duelCfg.skill = b.dataset.skill; saveDuelCfg(); duelStep = 2; renderDuel(); });
    ($('.opp.on', el) || $('.opp', el))?.focus({ preventScroll: true });
    return;
  }
  const o = DUEL_OPPONENTS.find(x => x.skill === duelCfg.skill) || DUEL_OPPONENTS[1];
  const r = rec[o.skill];
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  el.innerHTML = `
    <p class="step-label"><b>Step 2 of 2</b> · Match settings</p>
    <div class="opp-chosen" style="--c:${o.color}"><i class="av">${o.name[0]}</i>
      <div><b>vs ${o.name}</b><small>${BOT_SKILL[o.skill].label} · ${r ? `${r.w}W – ${r.l}L` : 'first duel'}</small></div>
      <button class="btn ghost" id="duel-change">Change <kbd class="k">Esc</kbd></button></div>
    <div class="field" id="d-vocab"></div>
    <div class="field"><label>Puzzle</label>${seg('difficulty', [['easy', 'Easy', '4 letters'], ['medium', 'Medium', '4 · bottlenecks'], ['hard', 'Hard', '5 letters']], duelCfg.difficulty)}</div>
    <div class="field"><label>Round timer</label>${seg('seconds', [[0, 'No timer'], [60, '1 min'], [90, '1:30'], [120, '2 min'], [180, '3 min']], duelCfg.seconds)}</div>
    <div class="field"><label>Series</label>${seg('best', [[1, 'Single round'], [3, 'Best of 3'], [5, 'Best of 5']], duelCfg.best)}</div>
    <button class="btn big primary start-btn" id="duel-start">⚔️ Start duel <kbd class="k">↵</kbd></button>`;
  for (const sg of $$('.seg[data-name]', el)) {
    sg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      duelCfg[sg.dataset.name] = sg.dataset.name === 'difficulty' ? b.dataset.v : Number(b.dataset.v);
      saveDuelCfg(); renderDuel();
    });
  }
  vocabPicker($('#d-vocab'), renderDuel);
  $('#duel-change').addEventListener('click', () => { duelStep = 1; renderDuel(); });
  $('#duel-start').addEventListener('click', () => startDuel());
}
function saveDuelCfg() { store.set({ duelCfg: { ...duelCfg } }); }

function startDuel(series) {
  const opp = DUEL_OPPONENTS.find(o => o.skill === duelCfg.skill) || DUEL_OPPONENTS[1];
  if (!series) series = { best: duelCfg.best, need: Math.ceil(duelCfg.best / 2), you: 0, bot: 0, round: 0, history: [], opp: opp.skill };
  series.round++;
  const { root, target } = generatePuzzle(duelCfg.difficulty, Math.random, vocab());
  const leap = duelCfg.difficulty === 'easy' ? 0 : 1;
  // No extra confirmation: settings were chosen in step 2, so go straight into the round.
  startRound({
    kind: 'duel', name: 'Bot Duel', root, target, mode: 'race', difficulty: duelCfg.difficulty,
    bots: [{ skill: opp.skill, name: opp.name, color: opp.color }],
    powers: { hint: 1, leap, prune: 1, freeze: 1 }, time: duelCfg.seconds || 120, untimed: !duelCfg.seconds, series,
  });
  runBanner(series.best === 1 ? `<b>vs ${esc(opp.name)}</b><small>One round · winner takes all</small>`
    : `<b>Round ${series.round}</b><small>You ${series.you}–${series.bot} ${esc(opp.name)} · first to ${series.need}</small>`);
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
let howtoDemo = null;
function renderHowTo() {
  $('#howto').innerHTML = `
  <div class="howto-demo" id="howto-demo"></div>
  <ul class="howto-list">
    <li><span>👆</span>Tap a letter, then a new letter</li>
    <li><span>🌳</span>Grow from any word on the tree</li>
    <li><span class="dots-ico">●●○</span>Dots above a word = letters already where the Crown has them</li>
    <li><span>💡</span>Stuck? Tap Hint — it's always there (your results count them)</li>
    <li><span>📖</span>Tap a word to see its meaning</li>
  </ul>
  <button class="btn big primary" id="howto-play">Play ▶</button>`;
  howtoDemo = mountDemo($('#howto-demo'), { reducedMotion: () => !!store.get().reducedMotion });
  $('#howto-play').onclick = () => show('play');
}

// ======================================================================
// Party: teams take turns on one screen (made for the TV) — pass the remote!
// Every team gets its own puzzle of the same length (par) each round; fastest total time wins.
// ======================================================================
const PARTY_TEAMS = [
  { name: 'Foxes', icon: '🦊', color: '#ff9f5a' }, { name: 'Owls', icon: '🦉', color: '#c39bff' },
  { name: 'Frogs', icon: '🐸', color: '#9be15d' }, { name: 'Bees', icon: '🐝', color: '#ffd76a' },
  { name: 'Whales', icon: '🐳', color: '#7cc8ff' }, { name: 'Pandas', icon: '🐼', color: '#f2efe6' },
];
const PARTY_HINT_S = 10;   // each 💡 press adds this many seconds
const PARTY_MISS_S = 30;   // not solved: the full time limit plus this
const partyCfg = { teams: 2, turns: 2, difficulty: 'easy', ...(store.get().partyCfg || {}) };
let party = null;

function renderParty() {
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  $('#party-body').innerHTML = `
    <p class="party-lede">Play together on one screen. Teams take turns — <b>pass the remote!</b> Fastest total time wins.</p>
    <div class="party-teams">${PARTY_TEAMS.slice(0, partyCfg.teams).map(t => `<span class="pl" style="--c:${t.color}"><i>${t.icon}</i>${t.name}</span>`).join('')}</div>
    <div class="field"><label>Teams</label>${seg('teams', [2, 3, 4, 5, 6].map(n => [n, n]), partyCfg.teams)}</div>
    <div class="field"><label>Turns per team</label>${seg('turns', [[1, '1'], [2, '2'], [3, '3']], partyCfg.turns)}</div>
    <div class="field"><label>Level</label>${seg('difficulty', ['easy', 'medium', 'hard'].map(d => [d, DIFFICULTY[d].label, fmt(QUICK_PRESETS[d].time * 1000)]), partyCfg.difficulty)}</div>
    <p class="muted party-rule">💡 Each hint adds ${PARTY_HINT_S} s · Not solved = time limit + ${PARTY_MISS_S} s</p>
    <button class="btn big primary play-btn" id="party-start" data-primary>Start party ▶</button>`;
  for (const b of $$('#party-body .seg button')) b.addEventListener('click', () => {
    const k = b.parentElement.dataset.name;
    partyCfg[k] = k === 'difficulty' ? b.dataset.v : Number(b.dataset.v);
    store.set({ partyCfg: { ...partyCfg } });
    renderParty();
    focusEl($(`#party-body .seg[data-name="${k}"] button.on`));
  });
  $('#party-start').onclick = () => { sfx.unlock(); startParty(); };
}

/** One puzzle per team per round, all with the same par so every turn is equally hard. */
function partyPuzzles(difficulty, teams, turns) {
  const v = vocab(), seen = new Set(), out = [];
  const parOf = (p) => getDict(p.root.length).shortestPath(p.root, p.target).length - 1;
  for (let t = 0; t < turns; t++) {
    const row = [];
    let par = null;
    for (let i = 0; i < teams; i++) {
      let p = null;
      for (let tries = 0; tries < 80; tries++) {
        const c = generatePuzzle(difficulty, Math.random, v);
        if (seen.has(c.root) || seen.has(c.target)) continue;
        p = c;
        if (par == null || parOf(c) === par) break;
      }
      seen.add(p.root); seen.add(p.target);
      par ??= parOf(p);
      row.push(p);
    }
    out.push(row);
  }
  return out;
}

function startParty() {
  const { teams, turns, difficulty } = partyCfg;
  party = {
    difficulty, turns,
    teams: PARTY_TEAMS.slice(0, teams).map(t => ({ ...t, total: 0, solved: 0, log: [] })),
    puzzles: partyPuzzles(difficulty, teams, turns),
    round: 0, turn: 0,
  };
  partyNextTurn();
}
const partyTeam = () => party.teams[party.turn];
// Lowest total time first; teams that haven't played yet go last.
const partyRank = () => [...party.teams].sort((a, b) => (!a.log.length - !b.log.length) || a.total - b.total || b.solved - a.solved);
const partyScore = (t) => `${fmt(t.total * 1000)}`;
function partyStandings(highlight) {
  const rows = partyRank();
  return `<ol class="party-table">${rows.map((t, i) => `<li class="${t === highlight ? 'me' : ''}" style="--c:${t.color}">
    <span class="pt-rank">${t.log.length ? ['🥇', '🥈', '🥉'][i] || i + 1 : '·'}</span><span class="pt-name">${t.icon} ${t.name}</span>
    <span class="pt-done">${t.log.map(l => (l.solved ? '✓' : '✗')).join(' ') || '—'}</span><b>${t.log.length ? partyScore(t) : '–'}</b></li>`).join('')}</ol>`;
}

function partyNextTurn() {
  const t = partyTeam();
  const p = party.puzzles[party.round][party.turn];
  const par = getDict(p.root.length).shortestPath(p.root, p.target).length - 1;
  const played = party.teams.some(x => x.log.length);
  openModal(`<div class="intro party-turn">
      <div class="party-ico" style="--c:${t.color}">${t.icon}</div>
      <div class="intro-kicker">Round ${party.round + 1} of ${party.turns} · ${DIFFICULTY[party.difficulty].label}</div>
      <h2>${t.name}' turn</h2>
      <p class="intro-text">Pass the remote to the <b>${t.name}</b>! The clock starts when you press Ready.</p>
      <div class="intro-words">${tiles(p.root, 'root')}<span class="arrow">→</span>${tiles(p.target, 'crown')}</div>
      <div class="intro-meta"><span>🎯 Best: ${par} steps</span><span>⏱ ${fmt(QUICK_PRESETS[party.difficulty].time * 1000)}</span></div>
      ${played ? partyStandings(t) : ''}
      <div class="modal-actions">
        <button class="btn ghost" id="intro-back" data-cancel>Quit party</button>
        <button class="btn primary big" id="pt-go" data-primary>Ready ▶</button>
      </div></div>`, { dismissable: false });
  $('#intro-back').onclick = () => { closeModal(); if (round) endRoundCleanup(); party = null; show('party'); };
  $('#pt-go').onclick = () => {
    closeModal();
    startRound({
      kind: 'party', name: 'Party', root: p.root, target: p.target, mode: 'solo', difficulty: party.difficulty, bots: [],
      time: QUICK_PRESETS[party.difficulty].time, untimed: false, player: { name: t.name, color: t.color },
    });
  };
  setTimeout(() => $('#pt-go')?.focus(), 30);
}

function partyTurnEnd(r) {
  const g = r.game, t = partyTeam();
  const solved = g.status === 'won';
  const timeS = solved ? Math.ceil(g.elapsed / 1000) : r.spec.time + PARTY_MISS_S;
  const hintS = r.hints * PARTY_HINT_S;
  t.total += timeS + hintS; t.solved += solved ? 1 : 0;
  t.log.push({ solved, timeS, hintS });
  (solved ? sfx.win : sfx.lose)();
  music.scene('menu');
  // Advance: next team, or next round, or the final podium.
  party.turn++;
  if (party.turn >= party.teams.length) { party.turn = 0; party.round++; }
  const over = party.round >= party.turns;
  const ranked = partyRank();
  const next = over ? null : partyTeam();
  r.showResults = () => {
    if (round !== r) return;
    openModal(`<div class="results party-res ${solved ? 'win' : 'lose'}">
      <div class="res-top"><div class="res-emoji">${over ? '🏆' : t.icon}</div>
        <h2>${over ? `${ranked[0].icon} ${ranked[0].name} win the party!` : solved ? `${t.name}: Crown in ${fmt(g.elapsed)}!` : `${t.name} ran out of time`}</h2></div>
      ${over ? '' : `<div class="res-stats3">
        <div><small>Time</small><b>${solved ? fmt(timeS * 1000) : '✗'}</b></div>
        <div><small>Hints</small><b>${hintS ? `+${hintS}s` : '0'}</b></div>
        <div><small>Turn</small><b>${fmt((timeS + hintS) * 1000)}</b></div></div>`}
      ${solved && !over ? '' : over ? '' : `<section class="res-words"><h4>Shortest path · ${g.par} steps</h4><div class="chain">${g.parPath.map(w => `<span class="chain-w par">${up(w)}</span>`).join('<i>›</i>')}</div></section>`}
      ${partyStandings(over ? ranked[0] : t)}
      <div class="res-actions">
        <button class="btn primary big" id="pt-next" data-primary>${over ? 'Play again ▶' : `Next: ${next.icon} ${next.name} ▶`}</button>
        <div class="res-secondary"><button class="btn ghost" id="r-menu" data-cancel>${over ? 'Menu' : 'Quit party'}</button></div>
      </div></div>`, { dismissable: false });
    $('#pt-next').onclick = () => { closeModal(); endRoundCleanup(); if (over) startParty(); else partyNextTurn(); };
    $('#r-menu').onclick = () => { closeModal(); endRoundCleanup(); party = null; show(over ? 'home' : 'party'); };
  };
  setTimeout(r.showResults, solved ? 1400 : 900);
}

// ======================================================================
// Modal
// ======================================================================
function openModal(html, { onClose, dismissable = true } = {}) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  $('#modal').onclick = (e) => { if (dismissable && e.target.id === 'modal') { closeModal(); onClose && onClose(); } };
  if (TV) setTimeout(() => { if (!$('#modal').hidden && !$('#modal-body').contains(document.activeElement)) focusHome(); }, 30);
}
function closeModal() {
  $('#modal').hidden = true; $('#modal-body').innerHTML = '';
  if (TV) setTimeout(() => { if ($('#modal').hidden && !navScope()?.contains(document.activeElement)) focusHome(); }, 30);
}

// ---------- keyboard: every dialog and screen works without a mouse ----------
// Dialogs: Enter = the highlighted (primary) button, Esc = back/close. Screens: Esc = back.
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const modalOpen = !$('#modal').hidden;
  const tag = document.activeElement?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  if (modalOpen) {
    const body = $('#modal-body');
    // Handled keys stop here so the game underneath doesn't also react (e.g. Esc re-pausing).
    const done = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Enter' && !(tag === 'BUTTON' && body.contains(document.activeElement)) && !typing) {
      const p = body.querySelector('[data-primary]'); if (p) { done(); p.click(); }
    } else if (e.key === 'Escape') {
      done();
      const c = body.querySelector('[data-cancel]');
      if (c) c.click(); else { $('#modal').click(); }
    } else if ((e.key === 'r' || e.key === 'R') && $('#p-restart')) { done(); $('#p-restart').click(); }
    else if ((e.key === 'q' || e.key === 'Q') && $('#p-quit')) { done(); $('#p-quit').click(); }
    else if ((e.key === 't' || e.key === 'T') && $('#tt-switch') && !$('#tt-switch').disabled) { done(); $('#tt-switch').click(); }
    return;
  }
  const screen = document.body.dataset.screen;
  if (screen === 'game' || screen === 'home') return; // the game has its own keys; home uses Tab + Enter
  if (screen === 'online' && room?.lobby) {
    if (e.key === 'Escape') { e.preventDefault(); leaveRoom(); }
    else if (e.key === 'Enter' && !typing && $('#room-start') && !$('#room-start').disabled) { e.preventDefault(); $('#room-start').click(); }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (screen === 'duel' && duelStep === 2) { duelStep = 1; renderDuel(); return; }
    show('home');
  } else if (e.key === 'Enter' && !typing && !(tag === 'BUTTON' || tag === 'SUMMARY')) {
    const start = { quick: '#q-start', duel: '#duel-start', play: '#start-play' }[screen];
    if (start && $(start)) { e.preventDefault(); $(start).click(); }
  }
});

function openLevelIntro(level) {
  openIntro({ ...level, kind: 'campaign', levelIndex: ALL_LEVELS.findIndex(l => l.id === level.id) });
}

function goalsFor(spec, par) {
  if (spec.kind !== 'campaign') return '';
  const win = spec.mode === 'race' ? 'Win the race' : 'Reach the Crown';
  return `<ul class="goals">
    <li><i>★</i>${win}</li>
    <li><i>★</i>Reach it in ${par + spec.slack} steps or fewer <small>(best is ${par})</small></li>
    <li><i>★</i>Solve it without a hint</li></ul>`;
}

// ---------- timer on / off ----------
// On by default; players can switch it off before any round to play without time pressure.
// Forest Run (time bank) and the Blitz twist are about the clock, so they stay timed.
const timerLocked = (spec) => spec.kind === 'run' || spec.twist === 'blitz';
const timerOn = (spec) => timerLocked(spec) || store.get().timer !== false;
function timerToggle(spec) {
  const on = timerOn(spec), locked = timerLocked(spec);
  return `<div class="timer-toggle ${on ? 'on' : ''} ${locked ? 'locked' : ''}">
    <span class="tt-ico">⏱</span>
    <div class="tt-txt"><b>Timer</b><small id="tt-sub">${locked ? `${spec.kind === 'run' ? 'Forest Run is a race against the clock' : 'Blitz is all about the clock'}`
      : on ? `${fmt(spec.time * 1000)} per round` : 'Off — play at your own pace'}</small></div>
    ${locked ? '' : `<button class="switch" id="tt-switch" role="switch" aria-checked="${on}" aria-label="Timer"><i></i></button>`}
    ${locked ? '' : '<kbd class="k">T</kbd>'}
  </div>`;
}
function wireTimerToggle(spec) {
  const sw = $('#tt-switch');
  if (!sw || timerLocked(spec)) return;
  sw.onclick = () => {
    store.set({ timer: !timerOn(spec) });
    const on = timerOn(spec);
    sw.setAttribute('aria-checked', on);
    sw.closest('.timer-toggle').classList.toggle('on', on);
    $('#tt-sub').textContent = on ? `${fmt(spec.time * 1000)} per round` : 'Off — play at your own pace';
  };
}

function openIntro(spec) {
  const d = getDict(spec.root.length);
  const par = d.shortestPath(spec.root, spec.target).length - 1;
  const name = store.get().name;
  const bn = botNames(spec.bots);
  const players = [{ name, color: COLORS[0], you: true }, ...spec.bots.map((b, i) => ({ name: bn[i], color: b.color || COLORS[i + 1], skill: b.skill }))];
  openModal(`
    <div class="intro">
      <div class="intro-kicker">${spec.kind === 'campaign' ? `Level ${spec.levelIndex + 1}` : esc(spec.name)} · ${spec.kind === 'duel' ? `Best of ${spec.series.best}` : MODE_LABEL[spec.mode]} · ${DIFFICULTY[spec.difficulty].label}</div>
      <h2>${spec.kind === 'campaign' ? esc(spec.name) : spec.kind === 'duel' ? `Round ${spec.series.round}` : 'Ready?'}</h2>
      <div class="intro-words">${tiles(spec.root, 'root')}<span class="arrow">→</span>${tiles(spec.target, 'crown')}</div>
      ${spec.intro && (spec.kind === 'campaign' || spec.kind === 'twist') ? `<p class="intro-text">${esc(spec.intro)}</p>` : ''}
      ${goalsFor(spec, par)}
      ${spec.kind === 'duel' ? duelScoreboard(spec) : ''}
      <div class="intro-grid">
        <div ${players.length < 2 ? 'hidden' : ''}><h4>${spec.kind === 'duel' ? 'Duelists' : spec.mode === 'race' ? 'Racers' : 'Team'}</h4><div class="intro-players">${players.map(p => `<span class="pl" style="--c:${p.color}"><i>${p.you ? '★' : esc(p.name[0])}</i>${esc(p.name)}${p.skill ? `<small>${BOT_SKILL[p.skill].label}</small>` : ''}</span>`).join('')}</div></div>
      </div>
      <div class="intro-meta"><span>🎯 Best: ${par} steps</span><span>${DIFFICULTY[spec.difficulty].label}</span></div>
      ${timerToggle(spec)}
      <div class="modal-actions">
        <button class="btn ghost" id="intro-back" data-cancel>Back <kbd class="k">Esc</kbd></button>
        <button class="btn primary big" id="intro-go" data-primary>Play ▶ <kbd class="k">↵</kbd></button>
      </div>
    </div>`);
  $('#intro-back').onclick = () => {
    closeModal();
    // Leaving from a finished round (e.g. "Next level" / "Round 2" then Back): return to that mode's menu.
    if (round?.ended) { endRoundCleanup(); show({ campaign: 'campaign', duel: 'duel', quick: 'quick' }[spec.kind] || 'home'); }
  };
  wireTimerToggle(spec);
  $('#intro-go').onclick = () => { sfx.unlock(); closeModal(); startRound({ ...spec, untimed: !timerOn(spec) }); };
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

// Touch devices get the built-in letter keyboard; the system keyboard never opens during play,
// so the tree keeps the whole screen and the camera never jumps.
const TOUCH = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', TOUCH);

function startRound(spec) {
  if (round) endRoundCleanup();
  show('game');
  const clock = makeClock();
  const HINTS = { hint: 999 }; // unlimited: hints are help, not a resource
  const you = { id: 'you', name: spec.player?.name || store.get().name || 'You', color: spec.player?.color || COLORS[0], isBot: false, powers: { ...HINTS } };
  // Online: every device lists the same players (same colours); each calls itself 'you'.
  const netPlayers = spec.online ? spec.online.players.map((p, i) => ({
    id: p.gid === (room?.me || 'h') ? 'you' : p.gid, name: p.name, color: COLORS[i], isBot: false, online: true, powers: { ...HINTS },
  })) : null;
  const bn = botNames(spec.bots);
  const botPlayers = netPlayers ? [] : spec.bots.map((b, i) => ({
    id: `bot${i}`, name: bn[i], color: b.color || COLORS[i + 1], isBot: true, skill: b.skill,
    powers: {},
  }));
  const game = new Game({
    root: spec.root, target: spec.target, mode: spec.mode === 'solo' ? 'coop' : spec.mode, difficulty: spec.difficulty,
    timeLimitMs: spec.untimed ? 0 : spec.time * 1000, players: netPlayers || [you, ...botPlayers], now: clock.now, remote: !!spec.online && room?.role === 'guest', vocab: spec.vocab || vocab(),
    twist: spec.twist || null, lockPos: spec.lockPos, fruit: false,
  });
  game.displayMode = spec.mode;
  const r = round = {
    spec, game, clock, run: spec.run || null, selected: null, typed: '', swapPos: null, cycleIdx: 0, targeting: null,
    raf: 0, last: performance.now(), lastSec: null, ended: false, warned: new Set(), hint: null, hints: 0,
  };

  $('#hud-root').textContent = up(spec.root);
  $('#hud-target').textContent = up(spec.target);
  $('#hud-meta').textContent = spec.kind === 'online'
    ? `Room ${spec.online.code} · ${spec.mode === 'race' ? 'Race' : 'Co-op'} · ${ONLINE_DIFF[spec.difficulty]}`
    : spec.kind === 'run'
    ? `Forest Run · Tree ${spec.run.index + 1} · ${spec.run.solved} solved`
    : spec.kind === 'twist' ? `${spec.name} · Best ${game.par}`
    : spec.kind === 'duel'
    ? `Round ${spec.series.round} · ${spec.series.you}–${spec.series.bot} vs ${spec.bots[0].name} · Best ${game.par}`
    : spec.kind === 'party' ? `🎉 ${spec.player.name} · Round ${party.round + 1}/${party.turns} · Best ${game.par}`
    : spec.kind === 'start' ? `${DIFFICULTY[spec.difficulty]?.label || spec.difficulty} · Best ${game.par} steps`
    : `${MODE_LABEL[spec.mode]} · ${WORD_LEVELS[game.vocabLevel].icon} ${WORD_LEVELS[game.vocabLevel].label} · Best ${game.par}`;
  $('#feed').innerHTML = '';
  $('#ticker').innerHTML = '';
  $('#timebar').hidden = !game.timed;
  if (!game.timed) $('#hud-meta').textContent += ' · No timer';
  $('#screen-game').dataset.mode = spec.mode;
  $('#screen-game').classList.toggle('no-warmth', !game.showWarmth());
  // Solo: there are no other players and the activity list only repeats your own moves — keep the board clean.
  $('#screen-game').classList.toggle('solo', game.players.length === 1);
  $('#side').classList.toggle('collapsed', TV || window.innerWidth < 900);

  r.board = new Board($('#board'), game, {
    localId: 'you',
    colorOf: id => game.player(id)?.color || '#ccc',
    nameOf: id => game.player(id)?.name || '?',
    onNodeClick: onNodeClick,
    onNodeInfo: (node) => node && showMeaning(node.word),
    onBackgroundClick: () => { if (r.targeting) setTargeting(null); },
    getInsets: boardInsets,
    reducedMotion: store.get().reducedMotion,
  });
  r.bots = botPlayers.map(p => new Bot(game, p.id, p.skill, {
    trait: PERSONAS[p.name]?.trait,
    onFocus: (pid, nodeId, kind) => r.board.setCursor(pid, nodeId, kind),
  }));

  bindGameEvents(r);
  buildTiles();
  buildKeyboard();
  renderPowers();
  renderPlayers();
  // No countdown overlay: the round starts right away from the Root, which is pre-selected.
  game.start();
  sfx.go();
  setTimeout(prefetchDefs, 2500); // warm the dictionary in the background
  if (spec.online && room) {
    attachOnline(r);
    runBanner(`<b>Round ${spec.online.round}</b><small>${up(spec.root)} → ${up(spec.target)} · ${spec.online.players.length} players</small>`);
  }
  select([...game.nodes.values()].find(n => n.isRoot).id);
  feed(`<b>${up(spec.root)}</b> planted. Reach <b class="gold">${up(spec.target)}</b>!`, '#c9a27e', '🌱');
  ticker(`🌱 Grow from <b>${up(spec.root)}</b> to <b class="gold">${up(spec.target)}</b>`, '#c9a27e');
  showCoach(spec.tutorial);
  if (TV) setTimeout(() => { if (round === r && $('#modal').hidden) focusTile(0); }, 60);
  r.raf = requestAnimationFrame(loop);
}

function boardInsets() {
  const scr = $('#screen-game');
  const hudBottom = $('.hud-top', scr).getBoundingClientRect().bottom - scr.getBoundingClientRect().top;
  // The ticker sits just under the header; keep one ticker line clear of the tree.
  $('#ticker').style.top = `${hudBottom + 2}px`;
  const top = hudBottom + ($('#side').classList.contains('collapsed') ? 34 : 6);
  const dock = $('#dock');
  const bottom = dock.offsetParent ? scr.getBoundingClientRect().bottom - dock.getBoundingClientRect().top + 4 : 8;
  const side = $('#side');
  // On a phone the panel floats over the board while open; only a wide screen sets room aside for it.
  const right = scr.classList.contains('solo') || side.classList.contains('collapsed') || innerWidth < 900 ? 8 : side.getBoundingClientRect().width + 16;
  // TV (landscape): the dock is a column on the right, so the tree uses the full height on the left.
  if (TV && innerWidth > innerHeight) return { top, bottom: 12, left: 12, right: scr.getBoundingClientRect().right - dock.getBoundingClientRect().left + 12 };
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
  renderCombo();
  // Time is a thin progress bar, not a clock to read. Untimed rounds hide it entirely.
  if (!g.timed) {
    const sec = Math.floor(g.elapsed / 1000);
    if (sec !== r.lastSec) { r.lastSec = sec; r.board.refreshStates(); renderPowers(); driveMusic(r, Infinity); }
    r.raf = requestAnimationFrame(loop);
    return;
  }
  const rem = g.status === 'ready' ? g.timeLimitMs : g.remaining;
  const frac = Math.min(1, rem / (r.spec.kind === 'run' ? RUN.maxMs : g.timeLimitMs));
  const bar = $('#timebar');
  bar.style.setProperty('--left', frac.toFixed(4));
  const sec = Math.ceil(rem / 1000);
  if (sec !== r.lastSec) {
    r.lastSec = sec;
    const playing = g.status === 'playing';
    bar.classList.toggle('low', playing && frac < 0.3);
    bar.classList.toggle('critical', playing && sec <= 10);
    $('#timebar-sec').textContent = playing && sec <= 10 ? sec : '';
    if (sec <= 5 && sec > 0 && playing) sfx.tick();
    r.board.refreshStates(); // locks expiring etc.
    renderPowers();
    driveMusic(r, rem);
  }
  r.raf = requestAnimationFrame(loop);
}
/** Music follows the round: the melody joins as the tree nears the Crown; the rush layer for the final stretch. */
function driveMusic(r, remMs) {
  const g = r.game;
  if (g.status !== 'playing') return;
  // Follows the warmest word on the tree (letters in place), which anyone can see — never the hidden distance.
  let best = 0, base = g.warmth(g.root);
  for (const n of g.nodes.values()) if (!n.isTarget) best = Math.max(best, g.warmth(n.word));
  const progress = Math.max(0, Math.min(1, (best - base) / Math.max(1, g.len - 1 - base)));
  music.drive({ progress, rush: g.bestDist <= 1 || remMs < 30000 });
}

function endRoundCleanup() {
  const r = round;
  if (!r) return;
  cancelAnimationFrame(r.raf);
  r.board.destroy();
  $('#coach').hidden = true;
  hideMeaning();
  clearInterval(r.netTimer);
  if (room) room.onMessage = null;
  round = null;
}

// ---------- delights ----------
const WARMER = ['Warmer!', 'Letter in place!', 'Getting warm!', 'Nice one!', 'Good move!'];
const OOPS = ['Hmm —', 'Not quite —', 'Oops —'];
const NEUTRAL = ['Nice!', 'Neat!', 'Ooh!', 'Good find!', 'Sneaky!'];
/** Your word just grew: a note that rises as you close in, and a little cheer above the word. */
function cheer(r, node, parent) {
  const g = r.game;
  const d = g.targetDist.get(node.word);
  r.cheers = (r.cheers || 0) + 1;
  haptic('light');
  if (d === 0) { sfx.place(1); return; } // the Crown itself — the win celebration takes over
  if (!g.showWarmth() || d == null) {
    // No warmth in this mode: don't leak closeness — walk up the scale instead.
    sfx.place(((r.cheers - 1) % 5) / 4);
    r.board.praise(node.id, NEUTRAL[(r.cheers - 1) % NEUTRAL.length]);
    return;
  }
  // Feedback follows what the dots show — letters already in the Crown's spot — not the hidden shortest
  // path. Otherwise "Warmer!" becomes an oracle you can brute-force by trying letters until it cheers.
  const w = g.warmth(node.word), pw = g.warmth(parent.word);
  sfx.place(w / g.len);
  if (d === 1) {
    r.board.praise(node.id, 'One away! 🔥', { color: '#ffd76a', big: true });
    r.oneAwayAt = performance.now();
    setTimeout(() => sfx.oneAway(), 140);
  } else if (w > pw) {
    r.warmer = (r.warmer || 0) + 1;
    r.board.praise(node.id, WARMER[(r.warmer - 1) % WARMER.length], { color: '#9be15d' });
  } else {
    r.board.praise(node.id, NEUTRAL[(r.cheers - 1) % NEUTRAL.length], { color: '#cfe8dc' });
  }
}

// ---------- events from the engine ----------
function bindGameEvents(r) {
  const g = r.game;
  const name = (p) => `<b style="color:${p.color}">${esc(p.name)}</b>`;
  g.on('add', ({ node, player }) => {
    r.board.nodeAdded(node);
    if (node.wasSeed) r.board.seedConsumed(node.word);
    const parent = g.node(node.parentId);
    const isYou = player.id === 'you';
    if (isYou) r.hint = null;
    if (isYou) cheer(r, node, parent); else sfx.other();
    const warm = g.showWarmth() ? ` <span class="pips-txt">${'●'.repeat(g.warmth(node.word))}${'○'.repeat(g.len - g.warmth(node.word))}</span>` : '';
    const steal = g.mode === 'race' && parent.owner && parent.owner !== player.id ? ` <em>built on ${parent.owner === 'you' ? 'your' : esc(g.player(parent.owner).name) + "'s"} branch!</em>` : '';
    feed(`${name(player)} ${up(parent.word)} → <b class="w">${up(node.word)}</b>${node.leap ? ' <em>⤴ leap</em>' : ''}${warm}${steal}`, player.color, null, node.id);
    if (!isYou) ticker(`${name(player)} ${up(parent.word)} → <b>${up(node.word)}</b>${steal ? ' <em>(stole a branch)</em>' : ''}`, player.color);
    if (!isYou && parent.owner === 'you') taunt(player, 'steal', 0.7);
    // Urgency: call out a word that is one step from the Crown (once per word).
    if (g.status === 'playing' && g.targetDist.get(node.word) === 1 && !r.warned.has(node.id)) {
      r.warned.add(node.id);
      const msg = isYou ? `🔥 <b>${up(node.word)}</b> is one letter from the Crown!`
        : g.mode === 'race' ? `⚠ ${name(player)} is one letter from the Crown!` : `🔥 <b>${up(node.word)}</b> is one letter away — find it!`;
      ticker(msg, '#ffd76a', 'hot');
    }
    // Momentum: keep building from the word you just placed.
    if (isYou) { select(node.id); hideMeaning(); }
    renderPlayers(); renderPowers(); updateInput();
    driveMusic(r, g.timed ? g.remaining : Infinity); // the music reacts the moment the tree grows
  });
  g.on('reject', ({ playerId, reason }) => {
    if (playerId !== 'you') return;
    if (inOnlineRound()) status('✗ ' + esc(reason), 'bad');
    sfx.reject();
    shake();
  });
  g.on('remove', ({ node, by, victim }) => {
    r.board.nodeRemoved(node);
    sfx.prune();
    if (r.selected === node.id) select(node.parentId);
    feed(`${name(by)} ✂ pruned ${victim ? `${esc(victim.name)}'s ` : ''}<s>${up(node.word)}</s>`, by.color, '✂');
    if (by.id === 'you' && victim?.isBot) taunt(victim, 'hit');
    ticker(`✂ ${name(by)} pruned ${victim?.id === 'you' ? 'your' : victim ? esc(victim.name) + "'s" : ''} <s>${up(node.word)}</s>`, by.color, victim?.id === 'you' ? 'hot' : '');
    renderPlayers(); updateInput();
  });
  g.on('lock', ({ node, by }) => {
    r.board.lockFx(node); r.board.refreshStates();
    feed(`${name(by)} ❄ froze <b class="w">${up(node.word)}</b> for 10s`, by.color, '❄', node.id);
    if (by.id !== 'you') ticker(`❄ ${name(by)} froze <b>${up(node.word)}</b>`, by.color);
    updateInput();
  });
  g.on('unlock', () => { r.board.refreshStates(); updateInput(); });
  g.on('hint', ({ playerId, node, steps }) => {
    if (playerId !== 'you') return;
    sfx.hint();
    r.board.hint(node.id);
    select(node.id);
    feed(`Hint pulse on <b class="w">${up(node.word)}</b>`, '#ffd76a', '💡', node.id);
    ticker(`💡 Try <b>${up(node.word)}</b> — about ${steps} step${steps === 1 ? '' : 's'} from the Crown`, '#ffd76a');
  });
  g.on('seed', ({ seed }) => {
    sfx.power();
    r.board.seedAdded(seed);
    feed(`Seed dropped: <b>${up(seed.word)}</b> (${seed.stepsToCrown} from the Crown)`, '#9be15d', '🌱');
    ticker(`🌱 Stepping stone: <b>${up(seed.word)}</b> — build toward it`, '#9be15d');
  });
  g.on('power', (p) => {
    if (p.type === 'leap-unlocked') { sfx.power(); feed('Free 2-Letter Leap unlocked', '#ffd76a', '⤴'); ticker('⤴ Stuck? A free <b>2-Letter Leap</b> is ready', '#ffd76a'); }
    if (p.type === 'leap' && p.playerId !== 'you') feed(`${name(g.player(p.playerId))} used a 2-Letter Leap`, g.player(p.playerId).color, '⤴');
    renderPowers(); updateInput();
  });
  g.on('score', ({ player, node, points, combo, bridge, fruit }) => {
    const isYou = player.id === 'you';
    if (bridge) {
      if (!isYou) taunt(player, 'bridge', 0.35);
      // Your own words already get a cheer from cheer(); just add the ring.
      r.board.bridgeFx(node, { label: !isYou });
      if (!isYou) sfx.bridge();
      if (isYou) haptic('medium');
      // Your own bridges already pop on the board; the ticker only reports rivals'.
      if (!isYou) ticker(`🌉 ${name(player)} built a bridge · ${g.frontier} to go`, player.color);
    }
  });
  g.on('tension', ({ dist }) => {
    r.board.setTension(dist);
    if (dist === 1) { if (performance.now() - (r.oneAwayAt || 0) > 600) sfx.oneAway(); haptic('heavy'); }
  });
  g.on('win', ({ player, path }) => {
    r.board.setTension(-1);
    if (player.isBot) taunt(player, 'win');
    haptic(player.id === 'you' || g.mode !== 'race' ? 'success' : 'warn');
    r.board.showWin(path);
    if (player.id === 'you' || g.mode !== 'race') { r.board.celebrate(path.at(-1).id); music.dip(3); }
    feed(`${name(player)} reached the Crown in ${path.length - 1} steps!`, '#ffd76a', '♛');
    finishRound();
  });
  g.on('timeout', ({ winner }) => {
    r.board.setTension(-1);
    haptic('warn');
    music.dip(2.5);
    if (g.winPath) r.board.showWin(g.winPath, { timeout: true });
    else r.board.showWin([], { timeout: true });
    feed(winner ? `Time! ${esc(winner.name)}'s branch got closest.` : 'Time is up.', '#ff6b6b', '⏱');
    finishRound();
  });
}

/** Full activity log (side panel). */
function feed(html, color, icon, nodeId) {
  const li = document.createElement('li');
  li.style.setProperty('--c', color);
  const t = round ? fmt(round.game.elapsed).replace(/^0:/, ':') : '';
  li.innerHTML = `<span class="f-ico">${icon || '●'}</span><span class="f-txt">${html}</span><time>${round?.game.status === 'playing' ? t : ''}</time>`;
  if (nodeId) { li.classList.add('clickable'); li.addEventListener('click', () => { round?.board.focusNode(nodeId); select(nodeId); }); }
  const f = $('#feed');
  f.prepend(li);
  while (f.children.length > 60) f.lastChild.remove();
}

/** One quiet line under the header for what others just did — never covers the tree or the input. */
function ticker(html, color, kind = '') {
  const el = $('#ticker');
  const line = document.createElement('div');
  line.className = `tk ${kind}`;
  line.style.setProperty('--c', color);
  line.innerHTML = html;
  el.prepend(line);
  while (el.children.length > 2) el.lastChild.remove();
  setTimeout(() => line.classList.add('old'), 3500);
  setTimeout(() => line.remove(), 6000);
}

// Kept for non-round messages (e.g. clipboard); in rounds everything goes through the ticker/status.
function toast(msg) { if (round) ticker(esc(msg), '#7cc8ff'); }

// ---------- players ----------
function renderPlayers() {
  const r = round; if (!r) return;
  const g = r.game;
  const ranked = [...g.players];
  ranked.sort((a, b) => b.score - a.score || b.placed - a.placed);
  $('#players').innerHTML = ranked.map(p => `
    <li style="--c:${p.color}" class="${p.id === 'you' ? 'you' : ''}">
      <i class="av">${p.id === 'you' ? '★' : esc(p.name[0])}</i>
      <span class="pn">${esc(p.name)}${p.isBot ? `<small>${BOT_SKILL[p.skill]?.label || 'bot'}</small>` : `<small>${p.id === 'you' ? 'you' : 'online'}</small>`}</span>
      <span class="ps"><b>${p.placed}</b> word${p.placed === 1 ? '' : 's'}${g.showWarmth() ? `<span class="pips-txt" title="Best warmth">${'●'.repeat(p.bestWarmth)}${'○'.repeat(g.len - p.bestWarmth)}</span>` : ''}</span>
    </li>`).join('');
  // Compact avatar strip in the header (phones): who's playing and how many words each.
  $('.puzzle-title').classList.toggle('multi', g.players.length > 1);
  // Phones have room for ~5 chips: the top 4 plus you.
  const strip = ranked.slice(0, 4);
  if (!strip.some(p => p.id === 'you')) strip.push(g.player('you'));
  $('#hud-players').innerHTML = g.players.length > 1 ? strip.map(p =>
    `<span class="hp" style="--c:${p.color}" title="${esc(p.name)}: ${p.placed} words"><i>${p.id === 'you' ? '★' : esc(p.name[0])}</i><b>${p.placed}</b></span>`).join('') : '';
  renderScore();
}
$('#online-back').addEventListener('click', () => { if (room) leaveRoom(); show('home'); });
$('#side-toggle').addEventListener('click', () => {
  $('#side').classList.toggle('collapsed');
  if (round?.board.autoFit) setTimeout(() => round?.board.fit(), 260);
});

// ---------- score & combo HUD ----------
function renderScore() {
  const r = round; if (!r) return;
  const me = r.game.player('you');
  const el = $('#score-val');
  const v = String((r.run?.score || 0) + me.score);
  if (el.textContent !== v) { el.textContent = v; $('#hud-score').classList.remove('bump'); void el.offsetWidth; $('#hud-score').classList.add('bump'); }
}
/** Combo meter: shows ×N and drains over COMBO_MS — place another word before it empties. */
function renderCombo() {
  return; // combos are no longer shown — the game keeps to words, hints and the Crown
  const r = round; if (!r) return;
  const me = r.game.player('you');
  const left = 1 - (r.game.now() - me.lastPlaceAt) / COMBO_MS;
  const on = me.combo >= 2 && left > 0 && r.game.status === 'playing';
  const el = $('#combo');
  if (el.hidden === on) el.hidden = !on;
  if (!on) return;
  $('#combo-x').textContent = `×${me.combo}`;
  $('#combo-bar').style.transform = `scaleX(${left.toFixed(3)})`;
  el.dataset.level = Math.min(me.combo, 5);
}

// ---------- dictionary: meanings on demand ----------
/** HTML for a word's meaning (shared by the in-game card and the results page). */
async function meaningHtml(word, shown = 2) {
  let e;
  try { e = await lookup(word); } catch { return `<p class="wc-none">Couldn't load the dictionary. Try again in a moment.</p>`; }
  const head = `<div class="wc-head"><b class="wc-word">${up(word)}</b>${canSpeak() ? `<button class="wc-say" data-say="${esc(word)}" aria-label="Say it">🔊</button>` : ''}
    ${e.base ? `<span class="wc-base">form of <button class="wc-link" data-word="${esc(e.base)}">${up(e.base)}</button></span>` : ''}</div>`;
  if (!e.senses.length) return head + `<p class="wc-none">No meaning available for this word yet.</p>`;
  return head + `<ol class="wc-senses">${e.senses.map((s, i) => `<li class="${i >= shown ? 'more' : ''}"><i>${esc(s.pos)}</i> ${esc(s.def)}${s.ex ? `<span class="wc-ex">“${esc(s.ex)}”</span>` : ''}</li>`).join('')}</ol>
    ${e.senses.length > shown || (shown === 1 && e.senses[0].ex) ? '<button class="wc-more">More</button>' : ''}`;
}
function wireMeaning(el) {
  el.onclick = (ev) => {
    if (ev.target.closest('.wc-close')) { hideMeaning(); return; }
    const say = ev.target.closest('[data-say]'); if (say) { speak(say.dataset.say); return; }
    // Only the "form of …" links: the card itself also carries data-word (the word it shows).
    const link = ev.target.closest('.wc-link[data-word]'); if (link) { fillMeaning(el, link.dataset.word); return; }
    if (ev.target.closest('.wc-more')) { el.classList.add('show-more'); ev.target.closest('.wc-more').remove(); }
  };
}
async function fillMeaning(el, word) {
  el.classList.remove('show-more');
  el.dataset.word = word;
  const close = el.id === 'word-card' ? '<button class="icon-btn sm wc-close" aria-label="Close meaning">✕</button>' : '';
  el.innerHTML = `<div class="wc-head"><b class="wc-word">${up(word)}</b></div><p class="wc-none">Looking it up…</p>` + close;
  const html = await meaningHtml(word, el.id === 'word-card' ? 1 : 2);
  if (el.dataset.word !== word) return; // a newer lookup replaced this one
  el.innerHTML = html + close;
}
/** In-game card above the tiles. Doesn't pause the round; closes on ✕, Esc, or your next word. */
function showMeaning(word) {
  const c = $('#word-card');
  if (!c.hidden && c.dataset.word === word) { hideMeaning(); return; } // tap again to close
  c.hidden = false;
  wireMeaning(c);
  fillMeaning(c, word).then(refitSoon);
  refitSoon();
}
function hideMeaning() {
  const c = $('#word-card');
  if (c && !c.hidden) { c.hidden = true; c.dataset.word = ''; refitSoon(); }
}
/** The dock changed height: keep the whole tree visible above it. */
function refitSoon() { setTimeout(() => { if (round?.board.autoFit) round.board.fit(); }, 40); }
$('#btn-meaning').addEventListener('click', () => {
  const r = round; if (!r) return;
  const sel = r.selected && r.game.node(r.selected);
  const word = r.typed.length === r.game.len ? r.typed : sel?.word;
  if (word) showMeaning(word);
});

// ---------- selection & input ----------
// You always build from a selected word (the Root at first, then the word you last placed).
// Two ways to play a word:
//   • Swap: tap a letter tile, then a new letter → grows instantly if it's a real word (2 taps).
//   • Type: type a whole word → it grows as soon as it's valid (attached to the best matching word).
function onNodeClick(node) {
  const r = round; if (!r) return;
  if (r.targeting) { applyTargetPower(node); return; }
  if (node.isTarget) return;
  r.typed = ''; r.swapPos = null;
  select(node.id);
  // Tapping a word on the tree also tells you what it means (tap it again to close).
  showMeaning(node.word);
  if (TV) focusTile(0);
}

function select(id) {
  const r = round; if (!r) return;
  if (id != null && !r.game.node(id)) id = [...r.game.nodes.values()].find(n => n.isRoot).id;
  r.selected = id;
  r.board.setSelected(id);
  if (inOnlineRound()) { if (room.role === 'guest') room.net.send({ t: 'focus', id }); else r.netSync?.(); }
  updateInput();
}

function buildTiles() {
  const len = round.game.len;
  $('#tiles').innerHTML = Array.from({ length: len }, (_, i) => `<button class="tile" data-i="${i}" aria-label="Letter ${i + 1}"></button>`).join('');
  round.typed = ''; round.swapPos = null;
}
$('#tiles').addEventListener('click', (e) => {
  const t = e.target.closest('.tile'); if (!t || !round) return;
  const i = Number(t.dataset.i);
  if (round.game.lockPos === i) { status(`🔒 The ${up(round.game.root[i])} is locked this round — change another letter.`, 'bad'); shake(); return; }
  round.typed = '';
  round.swapPos = round.swapPos === i ? null : i;
  updateInput();
  // Remote: slot picked → go to the keyboard, starting on the letter that's there now.
  if (TV && e.detail === 0 && round.swapPos != null) focusEl($(`#kbd .key[data-key="${round.game.node(round.selected)?.word[i]}"]`) || $('#kbd .key'));
});

const KB_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
function buildKeyboard() {
  $('#kbd').innerHTML = KB_ROWS.map((row, ri) => `<div class="kb-row">${[...row].map(c => `<button class="key" data-key="${c}">${up(c)}</button>`).join('')}${ri === 2 ? '<button class="key wide" data-key="back" aria-label="Delete">⌫</button>' : ''}</div>`).join('');
}
// pointerdown (not click) so fast tapping feels instant on phones.
$('#kbd').addEventListener('pointerdown', (e) => {
  const k = e.target.closest('.key'); if (!k || !round) return;
  e.preventDefault();
  if (k.dataset.key === 'back') backspace(); else letter(k.dataset.key);
});
// Remote / keyboard OK on a focused key (clicks from a pointer were already handled on pointerdown).
$('#kbd').addEventListener('click', (e) => {
  const k = e.target.closest('.key'); if (!k || !round || e.detail !== 0) return;
  const r = round, pos = r.swapPos;
  if (k.dataset.key === 'back') { backspace(); if (r.swapPos == null && pos != null) focusTile(pos); return; }
  letter(k.dataset.key);
  // The word grew: hop back to the same letter of the new word, ready for the next change.
  if (TV && pos != null && r.swapPos == null) focusTile(pos);
});
$('#btn-clear').addEventListener('click', () => { if (round) { round.typed = ''; round.swapPos = null; updateInput(); } });

function letter(c) {
  const r = round; const g = r.game;
  if (g.status !== 'playing' || r.targeting) return;
  if (r.swapPos != null && !r.typed) { swapLetter(c); return; }
  if (r.typed.length >= g.len) return;
  r.typed += c;
  r.cycleIdx = 0;
  updateInput();
  if (r.typed.length === g.len) {
    const { parent, sel, leap } = currentParentPreview();
    const res = g.check('you', parent?.id || sel?.id || null, r.typed, { leap });
    if (res.ok) submit(); else shake();
  }
}

function swapLetter(c) {
  const r = round; const g = r.game;
  const base = r.selected && g.node(r.selected);
  if (!base) return;
  const word = base.word.slice(0, r.swapPos) + c + base.word.slice(r.swapPos + 1);
  if (word === base.word) { status(`That's already ${up(c)} — pick a different letter.`, 'bad'); shake(); return; }
  const res = isGuest() ? guestAdd(base.id, word) : g.addWord('you', base.id, word);
  if (res.ok) { r.swapPos = null; r.typed = ''; updateInput(); }
  else { r.board.reject(base.id); status(`${OOPS[(r.oops = (r.oops || 0) + 1) % OOPS.length]} ${res.reason}`, 'bad'); }
}

function backspace() {
  const r = round;
  if (r.typed) r.typed = r.typed.slice(0, -1);
  else r.swapPos = null;
  updateInput();
}

function shake() {
  const el = $('#word-entry');
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
}

function status(html, kind = '') {
  const st = $('#dock-status');
  st.className = 'dock-status ' + kind;
  st.innerHTML = html;
}

function currentParentPreview() {
  const r = round; const g = r.game;
  const word = r.typed;
  const me = g.player('you');
  const leap = me.leapArmed && me.powers.leap > 0;
  const sel = r.selected ? g.node(r.selected) : null;
  let cands = word.length === g.len ? g.candidateParents('you', word, { leap }).filter(() => !g.words.has(word)) : [];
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
  const swapping = r.swapPos != null && !word;
  $$('#tiles .tile').forEach((t, i) => {
    const c = word[i] || '';
    t.className = 'tile';
    if (word) {
      t.textContent = (c || base?.word[i] || '').toUpperCase();
      t.classList.add(c ? 'filled' : 'ghost');
      if (base && c && base.word[i] !== c) t.classList.add('chg');
      if (i === word.length) t.classList.add('caret');
    } else {
      // Idle: show the word you're building from; tap a letter to change it.
      t.textContent = base ? base.word[i].toUpperCase() : '';
      t.classList.add('base');
      if (swapping && i === r.swapPos) t.classList.add('pick');
      if (g.lockPos === i) t.classList.add('locked');
    }
  });
  // Show which letter is in the slot being changed.
  $$('#kbd .key').forEach(k => k.classList.toggle('cur', swapping && base && k.dataset.key === base.word[r.swapPos]));
  const h = r.hint && swapping && sel && r.hint.nodeId === sel.id && r.hint.pos === r.swapPos ? r.hint : null;
  $$('#kbd .key').forEach(k => k.classList.toggle('hinted', !!(h?.letter && k.dataset.key === h.word[h.pos])));
  r.board.setCandidates(word.length ? cands.map(n => n.id) : []);
  $('#word-entry').classList.toggle('leap', leap);
  $('#word-entry').classList.toggle('swapping', swapping);
  $('#btn-clear').hidden = !word && !swapping;

  if (g.status !== 'playing') { status(g.status === 'ready' ? 'Get ready…' : 'Round over.'); return; }
  if (r.targeting) {
    status(r.targeting === 'prune' ? '✂ Tap a rival\'s tip word to prune it — tap ✂ again to cancel' : '❄ Tap one of your words to freeze it — tap ❄ again to cancel', 'info');
    return;
  }
  if (!word) {
    if (!sel) { status('Tap a word on the tree to build from it.'); return; }
    const open = g.openMoves(sel.word).length;
    if (!g.canBuildOn('you', sel)) { status(`❄ <b>${up(sel.word)}</b> is frozen — tap another word`, 'bad'); return; }
    if (!open) { status(`<b>${up(sel.word)}</b> is full — every one-letter change is already on the tree. Tap another word`, 'bad'); return; }
    if (leap) { status('<b class="gold">⤴ Leap armed</b> — type a word that changes two letters'); return; }
    if (h) {
      status(h.letter ? `💡 Make <b class="gold">${up(h.word)}</b> — tap <b>${up(h.word[h.pos])}</b>`
        : `💡 Change the <b>${up(sel.word[h.pos])}</b> in <b>${up(sel.word)}</b> <span class="muted">· 💡 again for the letter</span>`, 'info');
      return;
    }
    if (swapping) { status(`Change the <b>${up(sel.word[r.swapPos])}</b> in <b>${up(sel.word)}</b> → pick a new letter`); return; }
    status(TV ? `Pick a letter of <b>${up(sel.word)}</b> to change it · ← words on the tree`
      : TOUCH ? `Tap a letter of <b>${up(sel.word)}</b> to change it` : `Type a word, or click a letter of <b>${up(sel.word)}</b> to change it`);
    return;
  }
  if (word.length < g.len) { status(`${g.len - word.length} more letter${g.len - word.length === 1 ? '' : 's'}…`); return; }
  const res = g.check('you', parent?.id || sel?.id || null, word, { leap });
  if (res.ok) status(`✓ <b>${up(word)}</b> grows from <b>${up(res.parent.word)}</b>`, 'ok');
  else status('✗ ' + res.reason + ' <span class="muted">(⌫ to fix)</span>', 'bad');
}

function submit() {
  const r = round; if (!r) return;
  const g = r.game;
  const { word, parent, sel } = currentParentPreview();
  if (g.status !== 'playing' || word.length !== g.len) return;
  const res = isGuest() ? guestAdd(parent?.id || sel?.id || null, word) : g.addWord('you', parent?.id || sel?.id || null, word);
  if (res.ok) { r.typed = ''; r.cycleIdx = 0; }
  else r.board.reject(parent?.id || sel?.id);
  updateInput();
}

function cycleParent() {
  const r = round;
  const { word, cands } = currentParentPreview();
  if (word.length === r.game.len && cands.length > 1) { r.cycleIdx++; updateInput(); return; }
  // Cycle the selected word through open words, warmest first.
  const g = r.game;
  const open = [...g.nodes.values()].filter(n => !n.isTarget && g.canBuildOn('you', n) && !g.isDeadEnd(n))
    .sort((a, b) => g.warmth(b.word) - g.warmth(a.word) || b.createdAt - a.createdAt);
  if (!open.length) return;
  const i = open.findIndex(n => n.id === r.selected);
  const next = open[(i + 1) % open.length];
  r.typed = ''; r.swapPos = null;
  select(next.id);
  r.board.focusNode(next.id, { keepAuto: true });
}

/** Esc peels back one layer at a time: power → typing → meaning card → pause menu. */
function escape() {
  const r = round;
  if (r.targeting) setTargeting(null);
  else if (r.typed || r.swapPos != null) { const pos = r.swapPos; r.typed = ''; r.swapPos = null; updateInput(); if (TV) focusTile(pos ?? 0); }
  else if (!$('#word-card').hidden) hideMeaning();
  else pause();
}

// ---------- remote control (TV) ----------
function focusTile(i) {
  const tiles = $$('#tiles .tile');
  focusEl(tiles[Math.min(i, tiles.length - 1)] || tiles[0]);
}
/** Where focus starts on each screen / dialog when the remote is first pressed. */
function homeFor(root) {
  if (root.id === 'modal-body') return $('[data-primary]', root) || $('button', root);
  if (root.id === 'screen-game') return $('#tiles .tile.pick') || $('#tiles .tile');
  if (root.id === 'screen-play') return $('#start-play');
  return $('[data-primary], .menu-play, .btn.primary:not([disabled]), .on', root);
}
const navScope = () => (!$('#modal').hidden ? $('#modal-body') : $(`#screen-${document.body.dataset.screen}`));
function focusHome() { const root = navScope(); if (root) focusEl(homeFor(root)); }
initRemote({
  // Arrow keys drive the menus everywhere; in a round they belong to the game unless this is a TV.
  active: () => TV || !(document.body.dataset.screen === 'game' && $('#modal').hidden),
  scope: navScope,
  home: homeFor,
  grabEnter: () => TV,
  // In a round, ← from the letters / keyboard goes straight to the word you're building from.
  jump: (from, dir) => (dir === 'left' && round && document.body.dataset.screen === 'game' && $('#modal').hidden && from.closest('#dock')
    && from === $$('#dock [data-nav], #dock button:not([disabled])').filter(b => Math.abs(b.getBoundingClientRect().top - from.getBoundingClientRect().top) < 8)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]
    ? $(`#board .node[data-id="${round.selected}"]`) : null),
});

// Physical keyboard (laptops, tablets with keyboards). Nothing to focus: just type.
document.addEventListener('keydown', (e) => {
  const r = round;
  if (!r || document.body.dataset.screen !== 'game' || !$('#modal').hidden) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const g = r.game;
  if (/^[a-z]$/i.test(e.key)) { e.preventDefault(); letter(e.key.toLowerCase()); return; }
  switch (e.key) {
    case 'Backspace': e.preventDefault(); backspace(); break;
    case 'Enter': e.preventDefault(); submit(); break;
    case 'Escape': escape(); break;
    case '?': $('#btn-meaning').click(); break;
    case 'Tab': e.preventDefault(); cycleParent(); break;
    case 'ArrowLeft': case 'ArrowRight': {
      e.preventDefault();
      if (r.typed) break;
      const d = e.key === 'ArrowLeft' ? -1 : 1;
      r.swapPos = r.swapPos == null ? (d > 0 ? 0 : g.len - 1) : (r.swapPos + d + g.len) % g.len;
      updateInput();
      break;
    }
    default:
      if (/^[0-5]$/.test(e.key)) hotkey(e.key);
  }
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
  const off = g.status !== 'playing' ? 'disabled' : '';
  const html = `<button class="power hint-btn" data-power="hint" ${off} title="Hint — tap again for the letter"><span class="p-ico">💡</span><span class="p-name">Hint</span></button>`;
  const skip = r.spec.kind === 'run' ? `<button class="power skip" data-power="skip" ${off} title="Skip this tree (−${RUN.skipCostMs / 1000}s)"><span class="p-ico">⏭</span><span class="p-name">Skip</span><span class="p-n">−${RUN.skipCostMs / 1000}s</span></button>` : '';
  const el = $('#powers');
  if (el.dataset.html !== html + skip) { el.innerHTML = html + skip; el.dataset.html = html + skip; }
}
$('#powers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-power]');
  if (b && !b.disabled) { if (b.dataset.power === 'skip') skipRunPuzzle(); else usePower(b.dataset.power); }
});

function usePower(type) {
  if (type === 'hint') giveHint();
}
/**
 * Hints, as many as you like. 1st tap: lights up the best word to grow from and the letter to change.
 * 2nd tap (same spot): also shows the new letter on the keyboard.
 */
function giveHint() {
  const r = round; const g = r?.game;
  if (!g || g.status !== 'playing') return;
  const s = g.suggestMove('you');
  if (!s) { status('No open words to grow from right now.', 'bad'); return; }
  const again = r.hint && r.hint.nodeId === s.node.id && r.hint.word === s.word && r.selected === s.node.id && r.swapPos === s.pos;
  r.hint = { nodeId: s.node.id, word: s.word, pos: s.pos, letter: again };
  r.hints++;
  sfx.hint(again); haptic('light');
  hideMeaning();
  r.board.hint(s.node.id);
  r.typed = '';
  r.selected = null; // force re-select so the board highlights it
  select(s.node.id);
  r.swapPos = s.pos;
  updateInput();
  if (TV && r.hint.letter) focusEl($('#kbd .key.hinted'));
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
  if (isGuest()) { guestAct(type, { nodeId: node.id }); setTargeting(null); return; }
  const res = type === 'prune' ? g.usePrune('you', node.id) : g.useFreeze('you', node.id);
  if (!res.ok) { status('✗ ' + res.reason, 'bad'); sfx.reject(); shake(); return; }
  if (type === 'freeze') sfx.power();
  setTargeting(null);
}

// ---------- coach (tutorial tips) ----------
function firstMoveExample(g) {
  const next = g.parPath[1];
  const i = [...g.root].findIndex((c, k) => c !== next[k]);
  return { next, from: g.root[i], to: next[i] };
}
const COACH = {
  basics: (g) => {
    const ex = firstMoveExample(g);
    return TV
      ? `<b>How to grow:</b> pick the <b>${up(ex.from)}</b> in <b>${up(g.root)}</b>, press OK, then pick <b>${up(ex.to)}</b> → <b>${up(ex.next)}</b> sprouts!`
      : TOUCH
      ? `<b>How to grow:</b> tap the <b>${up(ex.from)}</b> in <b>${up(g.root)}</b> below, then tap <b>${up(ex.to)}</b> → <b>${up(ex.next)}</b> sprouts!`
      : `<b>How to grow:</b> click the <b>${up(ex.from)}</b> in <b>${up(g.root)}</b> below and press <b>${up(ex.to)}</b> — or just type <b>${up(ex.next)}</b>.`;
  },
  warmth: () => '<b>Warmth:</b> dots above a word = letters already in the Crown\'s spot. Tap the warmest word and build from it!',
  hint: () => 'Stuck? Tap <b>💡 Hint</b> to see which letter to change — tap again for the letter.',
};
function showCoach(kind) {
  const c = $('#coach');
  if (!kind || !COACH[kind]) { c.hidden = true; return; }
  c.innerHTML = `<div>${COACH[kind](round.game)}</div><button class="icon-btn sm" aria-label="Dismiss tip">✕</button>`;
  c.hidden = false;
  const close = () => { c.hidden = true; if (round?.board.autoFit) round.board.fit(); };
  c.querySelector('button').onclick = close;
  const g = round.game;
  // Tips disappear on their own once you act — no extra taps needed.
  const off = g.on('add', ({ player }) => { if (player.id === 'you') { setTimeout(close, kind === 'basics' ? 1500 : 4000); off(); } });
}

// ---------- pause ----------
$('#btn-pause').addEventListener('click', pause);
function pause() {
  const r = round; if (!r || r.game.isOver()) return;
  if (r.spec.kind === 'online') {
    openModal(`<div class="pause"><h2>Menu</h2><p class="muted">Room ${r.spec.online.code} · the game keeps going while this is open.</p>
      <div class="modal-actions col"><button class="btn primary big" id="p-resume" data-primary data-cancel>Back to game <kbd class="k">Esc</kbd></button><button class="btn ghost" id="p-leave">Leave room</button></div></div>`);
    $('#p-resume').onclick = () => closeModal();
    $('#p-leave').onclick = () => leaveRoom();
    return;
  }
  r.clock.pause();
  music.duck(true);
  openModal(`<div class="pause"><h2>Paused</h2><p class="muted">${up(r.spec.root)} → ${up(r.spec.target)} · ${r.game.timed ? `${fmt(r.game.remaining)} left` : 'No timer — take your time'}</p>
    <div class="modal-actions col"><button class="btn primary big" id="p-resume" data-primary data-cancel>Resume <kbd class="k">Esc</kbd></button><button class="btn" id="p-restart">Restart <kbd class="k">R</kbd></button><button class="btn ghost" id="p-quit">Quit to menu <kbd class="k">Q</kbd></button></div></div>`,
  { onClose: () => { r.clock.resume(); music.duck(false); } });
  $('#p-resume').onclick = () => { closeModal(); r.clock.resume(); music.duck(false); };
  $('#p-restart').onclick = () => { closeModal(); music.duck(false); startRound(r.spec); };
  if (r.spec.kind === 'duel' || r.spec.kind === 'party') $('#p-restart').remove(); // no take-backs
  $('#p-quit').onclick = () => { closeModal(); music.duck(false); endRoundCleanup(); show({ campaign: 'campaign', party: 'party' }[r.spec.kind] || 'home'); };
}
document.addEventListener('visibilitychange', () => { if (document.hidden && round && round.game.status === 'playing' && $('#modal').hidden && round.spec.kind !== 'online') pause(); });

// ======================================================================
// Results
// ======================================================================
function finishRound() {
  const r = round;
  if (r.ended) return;
  r.ended = true;
  r.swapPos = null; r.typed = '';
  setTargeting(null);
  select(null);
  updateInput();
  if (r.spec.kind === 'run') { runRoundEnd(r); return; }
  if (r.spec.kind === 'party') { partyTurnEnd(r); return; }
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
  music.scene('menu');


  let stars = 0, starList = '';
  if (spec.kind === 'campaign') {
    const goals = [youWon, youWon && steps <= g.par + spec.slack, youWon && !r.hints];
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
    const streak = dailyStreak();
    if (streak >= 2) starList += `<p class="streak-msg">🔥 ${streak}-day streak — see you tomorrow!</p>`;
    const heat = g.winPath.slice(1).map(n => ['⬜', '🟫', '🟧', '🟨', '🟩', '🟩'][Math.round(matches(n.word, g.target) / g.len * 4)]).join('');
    shareText = `Word Tree #${spec.daily.number}${spec.daily.vocab === 'everyday' ? '' : ` (${WORD_LEVELS[spec.daily.vocab].label})`} 🌳\n${up(g.root)} → ${up(g.target)}\n${heat}\n${steps} steps (best ${g.par}) · ${r.hints ? `💡${r.hints}` : 'no hints'} · ⏱ ${fmt(timeMs)}${streak >= 2 ? `\n🔥 ${streak}-day streak` : ''}`;
  }

  const title = youWon ? (g.mode === 'race' ? 'You won the race!' : 'Crown reached!')
    : won ? `${esc(g.winner.name)} won the race`
    : g.mode === 'race' && g.winner ? (g.winner.id === 'you' ? 'Time! Your branch was closest' : `Time! ${esc(g.winner.name)} got closest`)
    : 'Time\'s up!';
  const emoji = youWon ? '🏆' : won ? '🥈' : g.winner?.id === 'you' ? '🥇' : '🍂';
  // Words are buttons: tap/click any of them to see what it means (information on demand).
  const wordBtn = (w, color, cls = '') => `<button class="chain-w ${cls}" data-word="${esc(w)}" style="--c:${color}">${up(w)}</button>`;
  const chain = (nodes) => nodes.map(n => wordBtn(n.word, n.owner ? g.player(n.owner).color : n.isRoot ? '#c9a27e' : '#ffd76a')).join('<i>›</i>');
  const plainChain = (words) => words.map((w, i) => wordBtn(w, '', `par ${i === 0 ? 'r' : i === words.length - 1 ? 'c' : ''}`)).join('<i>›</i>');
  const next = spec.kind === 'campaign' ? nextLevel(spec.id) : null;

  // Actions: exactly one primary (Enter), one way back (Esc), the rest secondary.
  const back = { id: 'r-menu', label: spec.kind === 'campaign' ? 'Levels' : 'Menu', cancel: true, fn: () => { closeModal(); endRoundCleanup(); show(spec.kind === 'campaign' ? 'campaign' : 'home'); } };
  const retry = { id: 'r-retry', label: spec.kind === 'quick' ? 'Same puzzle' : 'Try again', fn: () => { closeModal(); startRound(spec); } };
  const view = { id: 'r-view', label: 'View tree', fn: () => { closeModal(); showReviewBar(); } };
  const share = shareText && { id: 'r-share', label: 'Share 📋', fn: async () => {
    try { await navigator.clipboard.writeText(shareText); $('#r-share').textContent = 'Copied ✓'; } catch { $('#r-share').textContent = 'Copy failed'; }
  } };
  let primary, secondary;
  if (spec.kind === 'online') {
    const leave = { id: 'r-leave', label: 'Leave room', cancel: true, fn: () => leaveRoom() };
    const lobby = { id: 'r-lobby', label: 'Room', fn: () => { closeModal(); endRoundCleanup(); if (room) room.net.inGame = false; show('online'); } };
    if (room?.role === 'host') {
      primary = { id: 'r-online-next', label: 'Next round ▶', fn: () => { room.net.inGame = false; hostStartRound(); } };
      secondary = [view, lobby, leave];
    } else {
      primary = { id: 'r-lobby2', label: 'Back to room', fn: () => { closeModal(); endRoundCleanup(); show('online'); } };
      secondary = [view, leave];
    }
    if (room?.role === 'host') { room.net.inGame = false; room.net.broadcastLobby(); }
  } else if (spec.kind === 'duel') {
    primary = { id: 'r-duel', label: duelOver ? 'Rematch ▶' : `Round ${spec.series.round + 1} ▶`, fn: () => { closeModal(); duelOver ? startDuel() : startDuel(spec.series); } };
    secondary = [view, back];
  } else if (spec.kind === 'campaign' && next && stars) {
    primary = { id: 'r-next', label: 'Next level ▶', fn: () => { closeModal(); openLevelIntro(next); } };
    secondary = [retry, view, back];
  } else if (spec.kind === 'start') {
    primary = { id: 'r-new', label: 'Next words ▶', fn: () => { closeModal(); renderStart(true); playNow(); } };
    secondary = [{ ...retry, label: 'Same words' }, back];
  } else if (spec.kind === 'quick') {
    primary = { id: 'r-new', label: 'New puzzle ▶', fn: () => { closeModal(); startQuick(); } };
    secondary = [retry, view, back];
  } else if (share) {
    primary = { ...share, label: 'Share result 📋' };
    secondary = [retry, view, back];
  } else {
    primary = { ...retry, label: 'Try again ▶' };
    secondary = [view, back];
  }
  const btn = (a, cls) => `<button class="btn ${cls}" id="${a.id}" ${a === primary ? 'data-primary' : ''} ${a.cancel ? 'data-cancel' : ''}>${a.label}${a === primary ? '<kbd class="k">↵</kbd>' : a.cancel ? '<kbd class="k">Esc</kbd>' : ''}</button>`;

  r.showResults = () => {
    if (round !== r) return;
    // Only what matters after a round: how long you took, the path you made, and the shortest path.
    const yourNodes = won ? g.winPath : (() => { const nm = g.nearMiss(); return nm ? g.pathTo(nm.node.id) : null; })();
    const yourSteps = yourNodes ? yourNodes.length - 1 : 0;
    const pathLabel = !won ? 'Closest branch' : youWon || g.mode !== 'race' ? 'Your path' : `${esc(g.winner.name)}'s path`;
    const perfect = won && steps === g.par;
    openModal(`
    <div class="results ${youWon ? 'win' : 'lose'}">
      <div class="res-top">
        <div class="res-emoji">${duelOver ? (spec.series.you > spec.series.bot ? '👑' : '🤖') : emoji}</div>
        <h2>${duelOver ? duelTitle : title}</h2>
      </div>
      ${starList}${duelHtml}
      <div class="res-stats3">
        <div><small>Time</small><b>${fmt(timeMs)}</b></div>
        <div><small>${won ? 'Steps' : 'Closest'}</small><b>${won ? steps : `${yourNodes ? g.targetDist.get(yourNodes.at(-1).word) ?? '–' : '–'} away`}</b><em>${won ? (perfect ? 'best possible ✓' : `best is ${g.par}`) : `best path ${g.par}`}</em></div>
        <div><small>Hints</small><b>${r.hints || 0}</b><em>${r.hints ? 'used' : youWon ? 'all on your own ✨' : ''}</em></div>
      </div>
      ${yourNodes ? `<section class="res-words">
        <h4>${pathLabel}</h4>
        <div class="chain">${chain(yourNodes)}</div>
        <div class="res-meaning" hidden></div>
      </section>` : ''}
      ${perfect ? '' : `<section class="res-words">
        <h4>Shortest path · ${g.par} steps</h4>
        <div class="chain">${plainChain(g.parPath)}</div>
        <div class="res-meaning" hidden></div>
      </section>`}
      <p class="res-tip">Tap a word to see its meaning</p>
      ${spec.kind === 'campaign' && youWon && !next ? '<p class="gold big-msg">🌳 You finished every level!</p>' : ''}
      <div class="res-actions">
        ${btn(primary, 'primary big')}
        <div class="res-secondary">${secondary.map(a => btn(a, 'ghost')).join('')}</div>
      </div>
    </div>`, { dismissable: false });
    for (const a of [primary, ...secondary]) $('#' + a.id).onclick = a.fn;
    // Inline meanings: tap a word → its meaning opens right under that list; tap again to close.
    for (const box of $$('.results .chain')) {
      box.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-word]'); if (!b) return;
        const panel = box.parentElement.querySelector('.res-meaning');
        const same = panel.dataset.word === b.dataset.word && !panel.hidden;
        $$('.results .chain-w.on').forEach(x => x.classList.remove('on'));
        if (same) { panel.hidden = true; panel.dataset.word = ''; return; }
        b.classList.add('on');
        panel.hidden = false; wireMeaning(panel); fillMeaning(panel, b.dataset.word);
      });
    }
    if (spec.kind === 'online' && room?.role === 'guest') $('.res-actions').insertAdjacentHTML('afterend', '<p class="muted res-wait">The host starts the next round — you\'ll join automatically.</p>');
  };
  // Let the moment land: the path lights up, leaves burst and the sting plays before the card covers the tree.
  // Any tap or key shows the results sooner.
  const reveal = () => { skipOff(); if (r.resultsShown || round !== r) return; r.resultsShown = true; r.showResults(); };
  const skip = (e) => { if (!$('#modal').hidden) return; e.preventDefault?.(); reveal(); };
  const skipOff = () => { $('#screen-game').removeEventListener('pointerdown', skip, true); window.removeEventListener('keydown', skip, true); };
  setTimeout(() => { $('#screen-game').addEventListener('pointerdown', skip, true); window.addEventListener('keydown', skip, true); }, 350);
  setTimeout(reveal, youWon ? 2600 : won ? 1600 : 1100);
}

/**
 * "One more round": the main results button fills up and fires by itself after a few seconds.
 * Any tap or key on the results card cancels it, so it never hijacks a player who is reading.
 */
function autoAdvance(btn, ms = 6000) {
  if (!btn) return;
  btn.classList.add('auto');
  btn.style.setProperty('--auto-ms', `${ms}ms`);
  const timer = setTimeout(() => { if (document.body.contains(btn)) btn.click(); }, ms);
  const cancel = (e) => {
    if (e?.target === btn) return;
    clearTimeout(timer); btn.classList.remove('auto');
    $('#modal').removeEventListener('pointerdown', cancel, true);
    $('#modal').removeEventListener('focusin', cancel, true);
    window.removeEventListener('keydown', cancel, true);
  };
  $('#modal').addEventListener('pointerdown', cancel, true);
  // On a TV the remote moves focus around the card: that counts as reading, too.
  setTimeout(() => $('#modal').addEventListener('focusin', cancel, true), 60);
  window.addEventListener('keydown', cancel, true);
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
      if (round && !round.game.isOver()) escape(); // letter → meaning card → pause menu
      else if (round?.showResults && $('#back-results')) round.showResults();
      else { endRoundCleanup(); show('home'); }
    } else if (screen === 'play') $('#play-back').click();
    else if (screen !== 'home') show('home');
    else CapApp.exitApp();
  });
  // Pause automatically when the app goes to the background.
  CapApp.addListener('pause', () => { if (round && round.game.status === 'playing' && $('#modal').hidden && round.spec.kind !== 'online') pause(); });
}

// ======================================================================
// Boot
// ======================================================================
/** Splash: the native Android splash (coral + sapling tile) hands over to this identical-looking
 *  web splash, which grows the sprout, shows the name and then fades into the menu. */
function runSplash() {
  const el = $('#splash');
  const params = new URLSearchParams(location.search);
  const skip = params.has('nosplash') || location.hash.length > 1 || params.has('room');
  window.Capacitor?.Plugins?.SplashScreen?.hide?.({ fadeOutDuration: 0 }).catch?.(() => {});
  if (skip) { el.remove(); return; }
  const quick = !isNative && sessionStorage.getItem('wt-splash'); // web: full splash once per visit
  try { sessionStorage.setItem('wt-splash', '1'); } catch {}
  const hold = quick || store.get().reducedMotion ? 250 : 1500;
  getDict(4); // warm the dictionary while the logo plays
  el.classList.add('go');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, hold);
}
// Read-only hook for automated tests and marketing capture (screenshots / trailer recording).
window.__wt = {
  get round() { return round; },
  get parPath() { return round?.game.parPath; },
  startRound: (spec) => startRound(spec),
  letter: (c) => letter(c),
  get music() { return music.state; },
};

applyMotion();
show('home');
runSplash();
if (isNative) CapApp?.getInfo?.().then((i) => { $('#app-version').textContent = `Version ${i.version}`; }).catch(() => {});
// Deep links: #daily, #quick, #campaign, #howto
const hash = location.hash.replace('#', '');
if (['daily', 'quick', 'campaign', 'howto', 'duel', 'online'].includes(hash)) show(hash);
if (new URLSearchParams(location.search).get('room')) show('online');
