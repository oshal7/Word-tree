import { Game, POWER_INFO, DIFFICULTY, FRUIT, COMBO_MS } from './engine.js';
import { Bot, BOT_NAMES, BOT_SKILL, PERSONAS } from './bots.js';
import { Board } from './board.js';
import { CHAPTERS, ALL_LEVELS, levelById, nextLevel, generatePuzzle, dailyPuzzle, todayKey, QUICK_PRESETS, WORD_LEVELS, weeklyTwist, RUN, runDifficulty } from './levels.js';
import { getDict, hamming, matches } from './dict.js';
import { store } from './storage.js';
import { lookup, prefetchDefs, canSpeak, speak } from './defs.js';
import { HostRoom, GuestRoom, cleanCode } from './net.js';
import { snapshot, applySnapshot, trackEffects } from './netgame.js';
import { sfx, haptic } from './audio.js';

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
  if (id === 'duel') { duelStep = 1; renderDuel(); }
  if (id === 'online') renderOnline();
  if (id === 'daily') { show('home'); startDaily(); }
  if (id === 'run') { show('home'); startRun(); }
  if (id === 'twist') { show('home'); startTwist(); }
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
  const bestRun = s.best?.run || 0;
  $('#home-run-sub').textContent = bestRun ? `Best: ${bestRun} points · endless puzzles` : 'Endless — solve as many trees as you can';
  const tw = weeklyTwist(new Date(), vocab());
  $('#home-twist-ico').textContent = tw.icon;
  $('#home-twist-name').textContent = `Weekly Twist: ${tw.name}`;
  $('#home-twist-sub').textContent = tw.desc;
  const dr = Object.values(s.duel || {}).reduce((a, d) => ({ w: a.w + d.w, l: a.l + d.l }), { w: 0, l: 0 });
  $('#home-duel-sub').textContent = dr.w + dr.l ? `Duel record ${dr.w}W – ${dr.l}L` : '1-on-1 vs a bot · timed rounds';
  $('#toggle-sound').setAttribute('aria-pressed', s.sound);
  $('#toggle-sound').textContent = s.sound ? '🔊 Sound' : '🔇 Muted';
  $('#toggle-motion').setAttribute('aria-pressed', s.reducedMotion);
  $('#toggle-haptics').setAttribute('aria-pressed', s.haptics !== false);
}
$('#player-name').addEventListener('input', (e) => store.set({ name: e.target.value.trim().slice(0, 12) || 'You' }));
$('#toggle-sound').addEventListener('click', () => { store.set({ sound: !store.get().sound }); renderHome(); });
$('#toggle-haptics').addEventListener('click', () => { store.set({ haptics: store.get().haptics === false }); haptic('medium'); renderHome(); });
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
  openIntro({ ...spec, intro: `Solve tree after tree before your time runs out. Every Crown adds ${RUN.crownBonusMs / 1000}s (more if you beat par). Stuck? Skip for −${RUN.skipCostMs / 1000}s. Trees get harder as you go.` });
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
  const prev = s.best.run || 0;
  const best = run.score > prev;
  if (best) s.best.run = run.score;
  s.stats.played++; s.stats.words += run.words;
  store.save();
  sfx.lose(); haptic('warn');
  const nm = g.nearMiss();
  setTimeout(() => {
    if (round !== r) return;
    openModal(`<div class="results">
      <div class="res-emoji">🌲</div>
      <h2>Forest Run over</h2>
      <div class="score-line ${best ? 'best' : ''}"><div class="sc-main"><b>${run.score}</b><small>points${best ? ' · <span class="gold">NEW BEST!</span>' : prev ? ` · best ${prev}` : ''}</small></div>
        <div class="sc-bits"><span>🌳 ${run.solved} tree${run.solved === 1 ? '' : 's'} solved</span><span>🔥 Best combo ×${run.bestCombo}</span><span>🌉 ${run.bridges} bridges</span><span>✏️ ${run.words} words</span></div></div>
      ${nm?.path ? `<div class="near-miss">Last tree: <b>${up(g.root)} → ${up(g.target)}</b>. ${nm.d === 1 ? `<b>${up(nm.node.word)}</b> was one letter away!` : `From <b>${up(nm.node.word)}</b>: ${nm.path.slice(1).map(up).join(' › ')}`}</div>` : ''}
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
const ONLINE_DIFF = { easy: 'Easy', medium: 'Moderate', hard: 'Very difficult' };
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
  el.innerHTML = `
    <div class="room-code">
      <small>Room code</small>
      <b>${l.code.split('').map(c => `<i>${c}</i>`).join('')}</b>
      <div class="room-share"><button class="btn" id="room-copy">Copy code</button><button class="btn" id="room-invite">Share invite 🔗</button></div>
    </div>
    <div class="room-chips"><span>${st.mode === 'race' ? '🏁 Branch Race' : '🤝 Co-op Swarm'}</span><span>📶 ${ONLINE_DIFF[st.difficulty]}</span>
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
}

function renderOnlineSetup(el) {
  const seg = (name, opts, val) => `<div class="seg" data-name="${name}">${opts.map(([v, l, sub]) =>
    `<button class="${String(v) === String(val) ? 'on' : ''}" data-v="${v}"><b>${l}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  const code = new URLSearchParams(location.search).get('room') || '';
  el.innerHTML = `
    <p class="intro-text">Play live with 2–5 friends on one shared tree. Create a room and share its code — or join a friend's room.</p>
    ${room?.error ? `<p class="hint-txt err online-err">${esc(room.error)}</p>` : ''}
    <div class="field"><label>Your name</label><input class="name-input" id="on-name" maxlength="12" autocomplete="off" spellcheck="false" value="${esc(/^you$/i.test(store.get().name || '') ? '' : store.get().name || '')}" placeholder="Your name"></div>
    <section class="online-card">
      <h3>Join a room</h3>
      <div class="join-row"><input id="on-code" class="code-input" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" value="${esc(cleanCode(code))}">
        <button class="btn primary" id="on-join">Join ▶</button></div>
    </section>
    <section class="online-card">
      <h3>Create a room</h3>
      <div class="field"><label>Mode</label>${seg('mode', [['race', '🏁 Branch Race', 'First to the Crown wins'], ['coop', '🤝 Co-op Swarm', 'Everyone grows one tree']], onlineCfg.mode)}</div>
      <div class="field"><label>Difficulty</label>${seg('difficulty', [['easy', 'Easy', '4 letters · many routes'], ['medium', 'Moderate', '4 letters · bottlenecks'], ['hard', 'Very difficult', '5 letters · no warmth']], onlineCfg.difficulty)}</div>
      <div class="field" id="on-vocab"></div>
      <div class="field"><label>Timer</label>${seg('minutes', [[0, 'No timer'], [2, '2 min'], [3, '3 min'], [5, '5 min']], onlineCfg.timer ? onlineCfg.minutes : 0)}</div>
      <div class="field"><label>Players</label>${seg('max', [[2, '2'], [3, '3'], [4, '4'], [5, '5']], onlineCfg.max)}</div>
      <button class="btn big primary start-btn" id="on-create">Create room</button>
    </section>
    <p class="hint-txt">Needs an internet connection. Rooms are peer-to-peer: moves go straight between your devices.</p>`;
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
  const nameOk = () => { const n = $('#on-name').value.trim().slice(0, 12); if (!n || /^you$/i.test(n)) { $('#on-name').focus(); $('#on-name').classList.add('err'); return null; } store.set({ name: n }); return n; };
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
      <p class="intro-text">One bot, one tree, a ticking clock. First to the Crown takes the round.</p>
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
    <h3>👥 Play with Friends</h3>
    <p>Tap <b>Play with Friends</b> on the home screen. <b>Create a room</b> — choose Race or Co-op, Easy / Moderate / Very difficult, the word level, timer and 2–5 players — then share the room code or invite link. Friends tap <b>Join</b> and type the code. The host starts each round; everyone moves into the next round together. Needs internet.</p>
  </article>
  <article class="card-sec">
    <h3>⏱ Timer on or off</h3>
    <p>Every round has a timer by default. Prefer to relax? Switch the <b>Timer</b> off on the "Ready?" screen before a round (or pick <b>No timer</b> in Bot Duel) — the round then lasts until someone reaches the Crown. Your choice is remembered. Forest Run and the Blitz twist are always timed.</p>
  </article>
  <article class="card-sec">
    <h3>🏆 Scoring</h3>
    <ul class="rules">
      <li><b>Every word scores</b> — more if it gets warmer (closer letters to the Crown).</li>
      <li><b>Combos:</b> place another word within 4 seconds to multiply points (×2 … ×5). Watch the meter drain!</li>
      <li><b>🌉 BRIDGE:</b> bonus when your word brings the tree a step closer to the Crown.</li>
      <li><b>🍎 Fruit</b> ripens on random words — build from that word first to collect points, a hint or extra time.</li>
      <li>Reaching the Crown gives a big bonus. Even when you lose, you keep a score to beat next time.</li>
    </ul>
  </article>
  <article class="card-sec">
    <h3>🌲 Forest Run & 🌀 Weekly Twist</h3>
    <p><b>Forest Run</b> is endless: solve tree after tree before your time bank empties. Every Crown adds time (more if you beat par). Stuck? Skip for −15s.</p>
    <p><b>Weekly Twist</b> changes one rule each week — <b>Fog</b> (old words fade), <b>Blitz</b> (60s, double points) or <b>Locked Letter</b> (one letter can never change).</p>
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
    <h3>🎮 Controls</h3>
    <ul class="rules">
      <li><b>On a phone:</b> the word you're building from is shown in big tiles. <b>Tap a letter, then tap a new letter</b> on the game keyboard — if it's a real word it grows instantly. You can also type a whole new word.</li>
      <li>Tap any word on the tree to build from it instead. After you grow a word, you keep building from it.</li>
      <li><b>On a computer:</b> just type a word (no need to click anything), or click a letter / use <kbd>←</kbd><kbd>→</kbd> and press a key to swap it. <kbd>Tab</kbd> picks another word, <kbd>Esc</kbd> clears, <kbd>1</kbd>–<kbd>5</kbd> use powers.</li>
      <li>The camera follows the tree by itself. You can pinch or drag to look around — it goes back to following after a few seconds.</li>
      <li>The bar at the top is your time. The line under the title tells you what other players just did.</li>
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
    const start = { quick: '#q-start', duel: '#duel-start' }[screen];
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
    <li><i>★</i>Winning path of ${par + spec.slack} steps or fewer <small>(par ${par})</small></li>
    <li><i>★</i>Finish within ${fmt(spec.starTime * 1000)}</li></ul>`;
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
    <div class="tt-txt"><b>Timer</b><small id="tt-sub">${locked ? `Always on in ${spec.kind === 'run' ? 'Forest Run' : 'Blitz'}`
      : on ? `${fmt(spec.time * 1000)} per round` : 'Off — play at your own pace'}</small></div>
    <button class="switch" id="tt-switch" role="switch" aria-checked="${on}" aria-label="Timer" ${locked ? 'disabled' : ''}><i></i></button>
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
      <div class="intro-meta"><span title="${esc(WORD_LEVELS[spec.vocab || vocab()].desc)}">${WORD_LEVELS[spec.vocab || vocab()].icon} ${WORD_LEVELS[spec.vocab || vocab()].label} words</span><span>🎯 Par ${par} steps</span>${spec.twist ? `<span>${{ blitz: '⚡ Blitz', fog: '🌫 Fog', lock: `🔒 Letter ${(spec.lockPos ?? 0) + 1} locked` }[spec.twist]}</span>` : ''}<span>${spec.root.length} letters</span><span>${DIFFICULTY[spec.difficulty].warmth ? '🔥 Warmth on' : '🌫 Warmth hidden'}</span></div>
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
  const you = { id: 'you', name: store.get().name || 'You', color: COLORS[0], isBot: false, powers: { ...spec.powers } };
  // Online: every device lists the same players (same colours); each calls itself 'you'.
  const netPlayers = spec.online ? spec.online.players.map((p, i) => ({
    id: p.gid === (room?.me || 'h') ? 'you' : p.gid, name: p.name, color: COLORS[i], isBot: false, online: true, powers: { ...spec.powers },
  })) : null;
  const botPlayers = netPlayers ? [] : spec.bots.map((b, i) => ({
    id: `bot${i}`, name: b.name || BOT_NAMES[i], color: b.color || COLORS[i + 1], isBot: true, skill: b.skill,
    powers: spec.mode === 'race' ? { prune: 1, freeze: 1 } : {},
  }));
  const game = new Game({
    root: spec.root, target: spec.target, mode: spec.mode === 'solo' ? 'coop' : spec.mode, difficulty: spec.difficulty,
    timeLimitMs: spec.untimed ? 0 : spec.time * 1000, players: netPlayers || [you, ...botPlayers], now: clock.now, remote: !!spec.online && room?.role === 'guest', vocab: spec.vocab || vocab(),
    twist: spec.twist || null, lockPos: spec.lockPos,
  });
  game.displayMode = spec.mode;
  const r = round = {
    spec, game, clock, run: spec.run || null, selected: null, typed: '', swapPos: null, cycleIdx: 0, targeting: null,
    raf: 0, last: performance.now(), lastSec: null, ended: false, warned: new Set(),
  };

  $('#hud-root').textContent = up(spec.root);
  $('#hud-target').textContent = up(spec.target);
  $('#hud-meta').textContent = spec.kind === 'online'
    ? `Room ${spec.online.code} · ${spec.mode === 'race' ? 'Race' : 'Co-op'} · ${ONLINE_DIFF[spec.difficulty]}`
    : spec.kind === 'run'
    ? `Forest Run · Tree ${spec.run.index + 1} · ${spec.run.solved} solved`
    : spec.kind === 'twist' ? `${spec.name} · Par ${game.par}`
    : spec.kind === 'duel'
    ? `Round ${spec.series.round} · ${spec.series.you}–${spec.series.bot} vs ${spec.bots[0].name} · Par ${game.par}`
    : `${MODE_LABEL[spec.mode]} · ${WORD_LEVELS[game.vocabLevel].icon} ${WORD_LEVELS[game.vocabLevel].label} · Par ${game.par}`;
  $('#feed').innerHTML = '';
  $('#ticker').innerHTML = '';
  $('#timebar').hidden = !game.timed;
  if (!game.timed) $('#hud-meta').textContent += ' · No timer';
  $('#screen-game').dataset.mode = spec.mode;
  $('#screen-game').classList.toggle('no-warmth', !game.showWarmth());
  $('#side').classList.toggle('collapsed', window.innerWidth < 900);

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
  const right = side.classList.contains('collapsed') ? 8 : side.getBoundingClientRect().width + 16;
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
    if (sec !== r.lastSec) { r.lastSec = sec; r.board.refreshStates(); renderPowers(); }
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
  }
  r.raf = requestAnimationFrame(loop);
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

// ---------- events from the engine ----------
function bindGameEvents(r) {
  const g = r.game;
  const name = (p) => `<b style="color:${p.color}">${esc(p.name)}</b>`;
  g.on('add', ({ node, player }) => {
    r.board.nodeAdded(node);
    if (node.wasSeed) r.board.seedConsumed(node.word);
    const parent = g.node(node.parentId);
    const isYou = player.id === 'you';
    if (isYou) { sfx.place(g.warmth(node.word) / g.len); haptic('light'); } else sfx.other();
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
    const label = `${isYou ? '' : player.name + ' '}+${points}${combo > 1 ? ` ×${combo}` : ''}`;
    r.board.scoreFx(node, label, player.color, isYou && (combo >= 3 || bridge));
    if (isYou && combo > 1) sfx.combo(combo);
    if (bridge) {
      if (!isYou) taunt(player, 'bridge', 0.35);
      r.board.bridgeFx(node);
      sfx.bridge();
      if (isYou) haptic('medium');
      // Your own bridges already pop on the board; the ticker only reports rivals'.
      if (!isYou) ticker(`🌉 ${name(player)} built a bridge · ${g.frontier} to go`, player.color);
    }
    if (fruit) {
      r.board.clearFruit(node.parentId, true);
      sfx.fruit();
      if (isYou) { haptic('medium'); ticker(`${FRUIT[fruit].icon} You picked the fruit: <b>${FRUIT[fruit].label}</b>`, '#9be15d'); }
      else ticker(`${FRUIT[fruit].icon} ${name(player)} grabbed the fruit (${FRUIT[fruit].label})`, player.color);
    }
    renderScore();
  });
  g.on('fruit', ({ node, fruit }) => {
    r.board.setFruit(node.id, FRUIT[fruit.type].icon);
    ticker(`${FRUIT[fruit.type].icon} Fruit ripened on <b>${up(node.word)}</b> — build from it first!`, '#9be15d');
  });
  g.on('fruit-gone', ({ nodeId }) => r.board.clearFruit(nodeId));
  g.on('tension', ({ dist }) => {
    r.board.setTension(dist);
    if (dist === 1) { sfx.heartbeat(); haptic('heavy'); }
  });
  g.on('win', ({ player, path }) => {
    r.board.setTension(-1);
    if (player.isBot) taunt(player, 'win');
    haptic(player.id === 'you' || g.mode !== 'race' ? 'success' : 'warn');
    r.board.showWin(path);
    feed(`${name(player)} reached the Crown in ${path.length - 1} steps!`, '#ffd76a', '♛');
    finishRound();
  });
  g.on('timeout', ({ winner }) => {
    r.board.setTension(-1);
    haptic('warn');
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
      <span class="ps"><b>${p.score}</b> pts · ${p.placed} words${g.showWarmth() ? `<span class="pips-txt" title="Best warmth">${'●'.repeat(p.bestWarmth)}${'○'.repeat(g.len - p.bestWarmth)}</span>` : ''}</span>
    </li>`).join('');
  // Compact avatar strip in the header (phones): who's playing and how many words each.
  $('.puzzle-title').classList.toggle('multi', g.players.length > 1);
  // Phones have room for ~5 chips: the top 4 plus you.
  const strip = ranked.slice(0, 4);
  if (!strip.some(p => p.id === 'you')) strip.push(g.player('you'));
  $('#hud-players').innerHTML = g.players.length > 1 ? strip.map(p =>
    `<span class="hp" style="--c:${p.color}" title="${esc(p.name)}: ${p.score} points"><i>${p.id === 'you' ? '★' : esc(p.name[0])}</i><b>${p.score}</b></span>`).join('') : '';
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
async function meaningHtml(word) {
  let e;
  try { e = await lookup(word); } catch { return `<p class="wc-none">Couldn't load the dictionary. Try again in a moment.</p>`; }
  const head = `<div class="wc-head"><b class="wc-word">${up(word)}</b>${canSpeak() ? `<button class="wc-say" data-say="${esc(word)}" aria-label="Say it">🔊</button>` : ''}
    ${e.base ? `<span class="wc-base">form of <button class="wc-link" data-word="${esc(e.base)}">${up(e.base)}</button></span>` : ''}</div>`;
  if (!e.senses.length) return head + `<p class="wc-none">No meaning available for this word yet.</p>`;
  return head + `<ol class="wc-senses">${e.senses.map((s, i) => `<li class="${i >= 2 ? 'more' : ''}"><i>${esc(s.pos)}</i> ${esc(s.def)}${s.ex ? `<span class="wc-ex">“${esc(s.ex)}”</span>` : ''}</li>`).join('')}</ol>
    ${e.senses.length > 2 ? '<button class="wc-more">More meanings</button>' : ''}`;
}
function wireMeaning(el) {
  el.onclick = (ev) => {
    const say = ev.target.closest('[data-say]'); if (say) { speak(say.dataset.say); return; }
    const link = ev.target.closest('[data-word]'); if (link) { fillMeaning(el, link.dataset.word); return; }
    if (ev.target.closest('.wc-more')) { el.classList.add('show-more'); ev.target.closest('.wc-more').remove(); }
    if (ev.target.closest('.wc-close')) hideMeaning();
  };
}
async function fillMeaning(el, word) {
  el.classList.remove('show-more');
  el.dataset.word = word;
  el.innerHTML = `<div class="wc-head"><b class="wc-word">${up(word)}</b></div><p class="wc-none">Looking it up…</p>`;
  const html = await meaningHtml(word);
  if (el.dataset.word !== word) return; // a newer lookup replaced this one
  el.innerHTML = html + (el.id === 'word-card' ? '<button class="icon-btn sm wc-close" aria-label="Close meaning">✕</button>' : '');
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
  else { r.board.reject(base.id); status('✗ ' + res.reason, 'bad'); }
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
    if (!open) { status(`<b>${up(sel.word)}</b> is a dead end — tap another word`, 'bad'); return; }
    if (leap) { status('<b class="gold">⤴ Leap armed</b> — type a word that changes two letters'); return; }
    if (swapping) { status(`Change the <b>${up(sel.word[r.swapPos])}</b> in <b>${up(sel.word)}</b> → pick a new letter`); return; }
    status(TOUCH ? `Tap a letter of <b>${up(sel.word)}</b> to change it` : `Type a word, or click a letter of <b>${up(sel.word)}</b> to change it`);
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
  else if (r.typed || r.swapPos != null) { r.typed = ''; r.swapPos = null; updateInput(); }
  else if (!$('#word-card').hidden) hideMeaning();
  else pause();
}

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
    return `<button class="power ${active ? 'active' : ''}" data-power="${k}" ${disabled ? 'disabled' : ''} title="${esc(POWER_INFO[k].name + ' — ' + POWER_INFO[k].desc)}">
      <span class="p-ico">${POWER_ICON[k]}</span><span class="p-name">${POWER_INFO[k].name}</span><span class="p-n">${n > 0 ? n : ''}</span><kbd>${POWER_ORDER.indexOf(k) + 1}</kbd></button>`;
  }).join('');
  const skip = r.spec.kind === 'run' ? `<button class="power skip" data-power="skip" ${g.status !== 'playing' ? 'disabled' : ''} title="Skip this tree (−${RUN.skipCostMs / 1000}s)"><span class="p-ico">⏭</span><span class="p-name">Skip</span><span class="p-n">−${RUN.skipCostMs / 1000}s</span></button>` : '';
  const el = $('#powers');
  if (el.dataset.html !== html + skip) { el.innerHTML = html + skip; el.dataset.html = html + skip; }
}
$('#powers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-power]');
  if (b && !b.disabled) { if (b.dataset.power === 'skip') skipRunPuzzle(); else usePower(b.dataset.power); }
});

function usePower(type) {
  const r = round; const g = r.game;
  if (g.status !== 'playing') return;
  const me = g.player('you');
  if (me.powers[type] <= 0) return;
  if (isGuest() && type !== 'prune' && type !== 'freeze') {
    if (type === 'leap') { g.armLeap('you', !me.leapArmed); guestAct('leap', { on: me.leapArmed }); if (me.leapArmed) { sfx.power(); r.swapPos = null; } }
    else guestAct(type);
  } else if (type === 'hint') { if (!g.useHint('you')) status('No promising open words to hint at right now.', 'bad'); }
  else if (type === 'seed') { if (!g.useSeed('you')) status('No stepping stone found right now — try again soon.', 'bad'); }
  else if (type === 'leap') { g.armLeap('you', !me.leapArmed); if (me.leapArmed) { sfx.power(); r.swapPos = null; } }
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
    return TOUCH
      ? `<b>How to grow:</b> tap the <b>${up(ex.from)}</b> in <b>${up(g.root)}</b> below, then tap <b>${up(ex.to)}</b> → <b>${up(ex.next)}</b> sprouts!`
      : `<b>How to grow:</b> click the <b>${up(ex.from)}</b> in <b>${up(g.root)}</b> below and press <b>${up(ex.to)}</b> — or just type <b>${up(ex.next)}</b>.`;
  },
  warmth: () => '<b>Warmth:</b> dots above a word = letters already in the Crown\'s spot. Tap the warmest word and build from it!',
  hint: () => 'Stuck? Tap <b>💡</b> to light up the most promising word.',
  leap: () => 'Tap <b>⤴</b> to arm a 2-Letter Leap, then type a word that changes two letters. One per round!',
  seed: () => 'Tap <b>🌱</b> to reveal a stepping-stone word. Build toward it.',
  prune: () => 'Tap <b>✂</b> then a rival\'s tip word to snip it. <b>❄</b> protects your own word for 10s.',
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
  openModal(`<div class="pause"><h2>Paused</h2><p class="muted">${up(r.spec.root)} → ${up(r.spec.target)} · ${r.game.timed ? `${fmt(r.game.remaining)} left` : 'No timer — take your time'}</p>
    <div class="modal-actions col"><button class="btn primary big" id="p-resume" data-primary data-cancel>Resume <kbd class="k">Esc</kbd></button><button class="btn" id="p-restart">Restart <kbd class="k">R</kbd></button><button class="btn ghost" id="p-quit">Quit to menu <kbd class="k">Q</kbd></button></div></div>`,
  { onClose: () => r.clock.resume() });
  $('#p-resume').onclick = () => { closeModal(); r.clock.resume(); };
  $('#p-restart').onclick = () => { closeModal(); startRound(r.spec); };
  if (r.spec.kind === 'duel') $('#p-restart').remove(); // no take-backs in a duel
  $('#p-quit').onclick = () => { closeModal(); endRoundCleanup(); show(r.spec.kind === 'campaign' ? 'campaign' : 'home'); };
}
document.addEventListener('visibilitychange', () => { if (document.hidden && round && round.game.status === 'playing' && $('#modal').hidden && round.spec.kind !== 'online') pause(); });

// ======================================================================
// Results
// ======================================================================
function finishRound() {
  const r = round;
  if (r.ended) return;
  r.ended = true;
  setTargeting(null);
  select(null);
  updateInput();
  if (r.spec.kind === 'run') { runRoundEnd(r); return; }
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

  // Score + personal best for this kind of round.
  const me = g.player('you');
  const bestKey = spec.kind === 'campaign' ? `lvl:${spec.id}` : `${spec.kind}:${spec.difficulty}:${spec.mode}`;
  s.best ||= {};
  const prevBest = s.best[bestKey] || 0;
  const newBest = me.score > prevBest && me.score > 0;
  if (newBest) { s.best[bestKey] = me.score; store.save(); }
  const scoreHtml = `<div class="score-line ${newBest ? 'best' : ''}">
      <div class="sc-main"><b>${me.score}</b><small>points${newBest ? ' · <span class="gold">NEW BEST!</span>' : prevBest ? ` · best ${prevBest}` : ''}</small></div>
      <div class="sc-bits"><span>🔥 Best combo ×${me.bestCombo || 0}</span><span>🌉 ${me.bridges} bridge${me.bridges === 1 ? '' : 's'}</span>${me.fruits ? `<span>🍎 ${me.fruits} fruit</span>` : ''}${me.steals ? `<span>🦊 ${me.steals} steal${me.steals === 1 ? '' : 's'}</span>` : ''}</div>
    </div>`;
  // Near-miss: the strongest "one more round" pull is seeing how close you were.
  let missHtml = '';
  if (!youWon) {
    const nm = g.nearMiss();
    if (nm && nm.path) {
      const secs = Math.round(nm.openFor / 1000);
      missHtml = nm.d === 1
        ? `<p class="near-miss">😮 So close! <b>${up(nm.node.word)}</b> was one letter from <b>${up(g.target)}</b> for ${secs}s.</p>`
        : `<p class="near-miss">The tree got within <b>${nm.d} steps</b>. From <b>${up(nm.node.word)}</b>: ${nm.path.slice(1).map(up).join(' › ')}</p>`;
    }
  }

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
  // Words are buttons: tap/click any of them to see what it means (information on demand).
  const wordBtn = (w, color, cls = '') => `<button class="chain-w ${cls}" data-word="${esc(w)}" style="--c:${color}">${up(w)}</button>`;
  const chain = (nodes) => nodes.map(n => wordBtn(n.word, n.owner ? g.player(n.owner).color : n.isRoot ? '#c9a27e' : '#ffd76a')).join('<i>›</i>');
  const plainChain = (words) => words.map((w, i) => wordBtn(w, '', `par ${i === 0 ? 'r' : i === words.length - 1 ? 'c' : ''}`)).join('<i>›</i>');
  const contrib = g.players.filter(p => p.placed || !p.isBot).sort((a, b) => b.placed - a.placed)
    .map(p => `<span class="pl" style="--c:${p.color}"><i>${p.id === 'you' ? '★' : esc(p.name[0])}</i>${esc(p.name)} <b>${p.placed}</b></span>`).join('');
  const onPath = won ? g.winPath.filter(n => n.owner === 'you').length : 0;
  const next = spec.kind === 'campaign' ? nextLevel(spec.id) : null;
  // One line that sums the round up (the near-miss replaces it when you lost).
  const summary = won
    ? `${steps} steps${g.winPath.some(n => n.leap) ? ' (with Leap)' : ''} · par ${g.par} · ${fmt(timeMs)}`
    : missHtml ? '' : `The tree grew ${g.nodes.size} words · par ${g.par}`;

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
  const levelPath = g.vocabLevel !== 'advanced' && g.levelPath && g.levelPath.length > g.parPath.length ? g.levelPath : null;

  r.showResults = () => {
    if (round !== r) return;
    openModal(`
    <div class="results ${youWon ? 'win' : 'lose'}">
      <div class="res-top">
        <div class="res-emoji">${duelOver ? (spec.series.you > spec.series.bot ? '👑' : '🤖') : emoji}</div>
        <h2>${duelOver ? duelTitle : title}</h2>
        ${summary ? `<p class="res-sub">${summary}</p>` : ''}${missHtml}
      </div>
      ${starList}${duelHtml}
      <div class="res-score ${newBest ? 'best' : ''}">
        <b>${me.score}</b><span>points</span>${newBest ? '<em class="best-pill">NEW BEST</em>' : prevBest ? `<small>best ${prevBest}</small>` : ''}
        <div class="sc-bits">${me.bestCombo > 1 ? `<span>🔥 ×${me.bestCombo} combo</span>` : ''}${me.bridges ? `<span>🌉 ${me.bridges} bridge${me.bridges === 1 ? '' : 's'}</span>` : ''}${me.steals ? `<span>🦊 ${me.steals} steal${me.steals === 1 ? '' : 's'}</span>` : ''}</div>
      </div>
      <div class="res-actions">
        ${btn(primary, 'primary big')}
        <div class="res-secondary">${secondary.map(a => btn(a, 'ghost')).join('')}</div>
      </div>
      ${g.winPath?.length ? `<section class="res-words">
        <h4>${won ? 'Winning path' : 'Closest branch'} <span>· tap a word for its meaning</span></h4>
        <div class="chain">${chain(g.winPath)}</div>
        <div class="res-meaning" hidden></div>
      </section>` : ''}
      <details class="res-more"><summary>More details</summary>
        <h4>Shortest possible path · ${g.par} steps</h4><div class="chain">${plainChain(g.parPath)}</div>
        ${levelPath ? `<h4>Using only ${WORD_LEVELS[g.vocabLevel].label.toLowerCase()} words · ${levelPath.length - 1} steps</h4><div class="chain">${plainChain(levelPath)}</div>` : ''}
        <h4>Words placed · ${g.nodes.size} on the tree</h4><div class="intro-players">${contrib}</div>
        ${won && g.mode !== 'race' && g.players.length > 1 ? `<p class="muted">You placed ${onPath} of the ${steps} words on the winning path.</p>` : ''}
        <div class="res-meaning" hidden></div>
      </details>
      ${spec.kind === 'campaign' && youWon && !next ? '<p class="gold big-msg">🌳 You conquered the Ancient Grove! Try Hard Quick Play or the Daily Tree next.</p>' : ''}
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
    if (primary.id !== 'r-share' && spec.kind !== 'online') autoAdvance($('#' + primary.id));
    if (spec.kind === 'online' && room?.role === 'guest') $('.res-actions').insertAdjacentHTML('afterend', '<p class="muted res-wait">The host starts the next round — you\'ll join automatically.</p>');
  };
  setTimeout(r.showResults, won ? 1400 : 900);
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
    document.removeEventListener('keydown', cancel, true);
  };
  $('#modal').addEventListener('pointerdown', cancel, true);
  document.addEventListener('keydown', cancel, true);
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
  CapApp.addListener('pause', () => { if (round && round.game.status === 'playing' && $('#modal').hidden && round.spec.kind !== 'online') pause(); });
}

// ======================================================================
// Boot
// ======================================================================
// Read-only hook for automated tests and marketing capture (screenshots / trailer recording).
window.__wt = {
  get round() { return round; },
  get parPath() { return round?.game.parPath; },
  startRound: (spec) => startRound(spec),
  letter: (c) => letter(c),
};

applyMotion();
show('home');
// Deep links: #daily, #quick, #campaign, #howto
const hash = location.hash.replace('#', '');
if (['daily', 'quick', 'campaign', 'howto', 'duel', 'online'].includes(hash)) show(hash);
if (new URLSearchParams(location.search).get('room')) show('online');
