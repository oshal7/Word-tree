// A tiny looping "how it's played" animation: a word tree grows from COLD to the Crown WARM,
// one letter at a time, with a side branch that goes nowhere. Used on the home screen and in How to play.
// Pure SVG (scales to any width); tap it to replay; shows the finished tree when motion is reduced.

const NS = 'http://www.w3.org/2000/svg';
const W = 320, H = 300, CW = 76, CH = 30;

// x, y = chip centre. parent = index of the word it grew from. pos = the letter that changed.
const STEPS = [
  { word: 'COLD', x: 160, y: 268, root: true, say: 'Start at <b>COLD</b>. Reach the 👑 <b>WARM</b>.' },
  { word: 'BOLD', x: 58, y: 214, parent: 0, pos: 0, say: 'Change <b>one letter</b> to grow a branch.' },
  { word: 'CORD', x: 160, y: 200, parent: 0, pos: 2, say: 'Every word can grow new branches.' },
  { word: 'WORD', x: 72, y: 136, parent: 2, pos: 0, say: 'Try different ways…' },
  { word: 'CARD', x: 228, y: 140, parent: 2, pos: 1, say: '…and keep the ones that get closer.' },
  { word: 'WARD', x: 228, y: 82, parent: 4, pos: 0, say: 'One letter away from the Crown!' },
  { word: 'WARM', x: 160, y: 26, parent: 5, pos: 3, crown: true, say: '👑 Crown reached — you win!' },
];
const WIN = new Set([0, 2, 4, 5, 6]);

const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function chip(svg, s) {
  // Outer group places the chip; the inner one animates (a CSS transform would override the SVG one).
  const at = el('g', { transform: `translate(${s.x} ${s.y})` }, svg);
  const g = el('g', { class: 'dm-chip' + (s.root ? ' root' : '') + (s.crown ? ' crown' : '') }, at);
  el('rect', { x: -CW / 2, y: -CH / 2, width: CW, height: CH, rx: 9 }, g);
  const t = el('text', { y: 6 }, g);
  [...s.word].forEach((c, i) => {
    const sp = el('tspan', { x: -CW / 2 + 15 + i * 15.3 }, t);
    sp.textContent = c;
    if (i === s.pos) sp.setAttribute('class', 'chg');
  });
  return g;
}

export function mountDemo(box, { reducedMotion = () => false } = {}) {
  box.innerHTML = '';
  box.classList.add('demo-tree');
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Example: COLD grows into WARM one letter at a time' }, box);
  const edges = el('g', { class: 'dm-edges' }, svg);
  const chips = el('g', {}, svg);
  const cap = document.createElement('p');
  cap.className = 'demo-cap';
  box.appendChild(cap);

  // Crown is visible from the start (the goal), as a dashed outline until it's reached.
  const goal = chip(chips, { ...STEPS[6], pos: -1 });
  goal.classList.add('goal');

  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const nodes = [];

  function reset() {
    timers.forEach(clearTimeout); timers = [];
    edges.innerHTML = '';
    nodes.splice(0).forEach(n => n.parentNode.remove());
    goal.classList.remove('hit');
    svg.classList.remove('won');
  }
  function grow(i, animate = true) {
    const s = STEPS[i];
    if (s.parent != null) {
      const p = STEPS[s.parent];
      const d = `M${p.x} ${p.y - CH / 2} C${p.x} ${(p.y + s.y) / 2} ${s.x} ${(p.y + s.y) / 2} ${s.x} ${s.y + CH / 2}`;
      el('path', { d, class: 'dm-edge' + (WIN.has(i) ? ' win' : '') + (animate ? ' born' : '') }, edges);
    }
    if (s.crown) { goal.classList.add('hit'); svg.classList.add('won'); }
    else { const g = chip(chips, s); if (animate) g.classList.add('born'); if (WIN.has(i)) g.classList.add('win'); nodes.push(g); }
    cap.innerHTML = s.say;
  }
  function play() {
    reset();
    if (reducedMotion()) { STEPS.forEach((_, i) => grow(i, false)); cap.innerHTML = 'Change one letter at a time to reach the 👑'; return; }
    STEPS.forEach((_, i) => later(() => grow(i), 300 + i * 1500));
    later(play, 300 + STEPS.length * 1500 + 2600); // loop
  }
  box.onclick = play;
  play();
  return { stop: reset, play };
}
