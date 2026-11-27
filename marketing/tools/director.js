// Word Tree — marketing "director".
// Injected into the running game (index.html) by scripts/marketing/*.cjs to stage real gameplay
// for store screenshots and ad videos: scripted words, taps, captions and an end card.
// Every visible beat is logged to window.__director.events so the soundtrack can be synced.
(() => {
  const wt = window.__wt;
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const t0 = { v: performance.now() };
  const events = [];
  const log = (type, extra = {}) => events.push({ t: (performance.now() - t0.v) / 1000, type, ...extra });

  // ---- ad overlay (captions, tap ripple, end card) ----
  const css = document.createElement('style');
  css.textContent = `
    body.ad #btn-pause, body.ad #side-toggle, body.ad .side, body.ad #coach { display: none !important; }
    body.ad .hud-top { padding-bottom: var(--cap-space, 150px); }
    body.board-only .kbd, body.board-only .powers, body.board-only .dock-status { display: none !important; }
    body.no-dock .dock { display: none !important; }
    .ad-cap { position: fixed; left: 0; right: 0; top: var(--cap-top, 96px); z-index: 30; text-align: center; pointer-events: none; padding: 0 28px; }
    .ad-cap .line { display: inline-block; font-family: Fredoka, sans-serif; font-weight: 700; color: #fff; font-size: var(--cap-size, 34px); line-height: 1.12;
      text-shadow: 0 3px 0 rgba(0,0,0,.35), 0 10px 30px rgba(0,0,0,.55); letter-spacing: -.01em; }
    .ad-cap .line em { font-style: normal; color: #ffd76a; }
    .ad-cap .line.in { animation: capIn .45s cubic-bezier(.2,1.5,.4,1) both; }
    .ad-cap .line.out { animation: capOut .25s ease-in both; }
    @keyframes capIn { from { opacity: 0; transform: translateY(18px) scale(.9); } }
    @keyframes capOut { to { opacity: 0; transform: translateY(-10px); } }
    .ad-tap { position: fixed; z-index: 40; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; pointer-events: none;
      background: rgba(255,255,255,.45); border: 3px solid #fff; box-shadow: 0 0 0 6px rgba(94,230,168,.35); animation: tap .55s ease-out forwards; }
    @keyframes tap { from { transform: scale(.4); opacity: 1; } to { transform: scale(1.25); opacity: 0; } }
    .key.ad-press { background: #5ee6a8 !important; color: #062418 !important; transform: scale(.92); }
    .ad-end { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; align-content: center; gap: 16px; text-align: center;
      background: radial-gradient(70% 55% at 50% 38%, rgba(255,255,255,.22), transparent 70%), linear-gradient(#FFB25B, #FF6F5B); animation: endIn .5s ease-out both; }
    .ad-end img.icon { width: var(--end-icon, 180px); height: var(--end-icon, 180px); border-radius: 22%; box-shadow: 0 18px 50px rgba(120,40,10,.35); animation: endPop .6s .1s cubic-bezier(.2,1.6,.4,1) both; }
    .ad-end img.mark { width: calc(var(--end-title, 64px) * 5.4); max-width: 86vw; height: auto; animation: endPop .6s .2s cubic-bezier(.2,1.6,.4,1) both; }
    .ad-end p { margin: 0; font-family: Nunito, sans-serif; font-weight: 800; font-size: var(--end-sub, 24px); color: #4A2412; max-width: 85%; }
    .ad-end .pill { margin-top: 6px; font-family: Fredoka, sans-serif; font-weight: 700; font-size: var(--end-pill, 26px); color: #FFFFFF; background: linear-gradient(180deg,#2FA65A,#1B6B47);
      padding: 14px 34px; border-radius: 999px; box-shadow: 0 6px 0 #124B32, 0 12px 30px rgba(18,75,50,.35); animation: pulse 1.1s .6s ease-in-out infinite; }
    .ad-end small { font-family: Nunito, sans-serif; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: #6B2F14; font-size: var(--end-small, 15px); }
    @keyframes endIn { from { opacity: 0; } }
    @keyframes endPop { from { transform: scale(.5); opacity: 0; } }
    @keyframes pulse { 50% { transform: scale(1.06); } }
  `;
  document.head.appendChild(css);
  const cap = document.createElement('div');
  cap.className = 'ad-cap';
  document.body.appendChild(cap);

  function caption(html) {
    const old = cap.querySelector('.line');
    if (old) { old.classList.remove('in'); old.classList.add('out'); setTimeout(() => old.remove(), 250); }
    if (!html) return;
    const l = document.createElement('div');
    l.className = 'line in';
    l.innerHTML = html;
    setTimeout(() => cap.appendChild(l), old ? 180 : 0);
    log('caption', { text: l.textContent });
  }
  function ripple(el) {
    const r = el.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = 'ad-tap';
    d.style.left = `${r.left + r.width / 2}px`; d.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 600);
  }
  function endCard({ sub = 'Change one letter. Grow the tree. Reach the Crown.', pill = 'Play free', small = 'Free on Android · Works offline' } = {}) {
    const e = document.createElement('div');
    e.className = 'ad-end';
    e.innerHTML = `<img class="icon" src="assets/icon-only.png" alt=""><img class="mark" src="marketing/brand/logo/final/wordtree-wordmark-ink.svg" alt="Word Tree"><p>${sub}</p><div class="pill">${pill}</div><small>${small}</small>`;
    document.body.appendChild(e);
    log('endcard');
  }

  // ---- game staging ----
  const g = () => wt.round.game;
  const P = { you: 'you', mira: 'bot0', juno: 'bot1', ravi: 'bot2', kai: 'bot3' };
  function stage({ root = 'harm', target = 'free', mode = 'race', bots = 4, difficulty = 'medium', kind = 'quick', time = 180, run } = {}) {
    const spec = {
      kind, name: 'Quick Play', root, target, mode, difficulty, time, run,
      bots: Array.from({ length: bots }, () => ({ skill: 'rookie' })),
      powers: mode === 'race' ? { hint: 1, leap: 1, prune: 2, freeze: 2 } : { hint: 2, leap: 1, seed: 1 },
    };
    const modal = document.querySelector('#modal');
    modal.hidden = true; document.querySelector('#modal-body').innerHTML = '';
    wt.startRound(spec);
    const r = wt.round;
    r.bots = [];                 // scripted players only — the director decides every move
    if (window.__forceOrient) r.board.forceOrient = window.__forceOrient;
    r.game.fruitOn = false;      // fruit appears only when a scene asks for it
    $('#coach').hidden = true;
    log('stage', { root, target });
    r.game.on('score', (e) => log('score', { you: e.player.id === 'you', combo: e.combo, bridge: e.bridge }));
    r.game.on('win', () => log('win'));
    r.game.on('tension', (e) => { if (e.dist === 1) log('tension'); });
    return r;
  }
  /** Place a word as a player (parent = word on the tree, or auto). */
  function add(pid, word, parent) {
    const game = g();
    const pnode = parent ? game.nodeByWord(parent) : null;
    const res = game.addWord(pid, pnode ? pnode.id : null, word);
    if (!res.ok) console.warn('director: rejected', pid, word, res.reason);
    else log(pid === 'you' ? 'place-you' : 'place', { word, warm: game.warmth(word) / game.len });
    return res;
  }
  function cursor(pid, word) {
    const n = g().nodeByWord(word);
    if (n) wt.round.board.setCursor(pid, n.id);
  }
  /** The real 2-tap move, with visible taps: tile, then key. */
  async function swap(pos, letter, { gap = 420 } = {}) {
    const tile = document.querySelector(`.tile[data-i="${pos}"]`);
    ripple(tile); tile.click(); log('tap');
    await sleep(gap);
    const key = document.querySelector(`.key[data-key="${letter}"]`);
    if (key) { ripple(key); key.classList.add('ad-press'); setTimeout(() => key.classList.remove('ad-press'), 220); }
    const before = g().nodes.size;
    wt.letter(letter); log('tap');
    if (g().nodes.size > before) log('place-you', { word: [...g().nodes.values()].at(-1).word, combo: g().player('you').combo });
  }
  function select(word) { const n = g().nodeByWord(word); if (n) wt.round.board.onNodeClick(n); }

  window.__director = { events, log, caption, ripple, endCard, stage, add, cursor, swap, select, sleep, P,
    reset() { events.length = 0; t0.v = performance.now(); this.wall0 = Date.now() / 1000; return this.wall0; },
    noDock(on = true, immediate = true) { document.body.classList.toggle('no-dock', on); setTimeout(() => { wt.round?.board.relayout(); wt.round?.board.fit(immediate); }, 60); },
    boardOnly(on = true, immediate = true) { document.body.classList.toggle('board-only', on); setTimeout(() => { wt.round?.board.relayout(); wt.round?.board.fit(immediate); }, 30); },
    adMode(vars = {}) { document.body.classList.add('ad'); for (const k in vars) document.documentElement.style.setProperty(k, vars[k]); },
  };
})();
