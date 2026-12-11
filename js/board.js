// SVG board: tidy tree layout, animated nodes/edges, auto-fitting camera with pan/zoom/pinch,
// live player cursors and visual feedback (warmth, dead ends, hints, seeds, winning path).
import { changedPositions } from './dict.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const TILE = 20;          // width per letter
const CARD_H = 38;
const LEVEL_H = 100;      // vertical distance between depths
const GAP = 14;           // horizontal gap between sibling subtrees
const STACK_H = CARD_H + 22; // vertical step between stacked sibling leaves
const STEM = 14;          // room for the stem line left of a stacked column

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

const lerp = (a, b, t) => a + (b - a) * t;

export class Board {
  constructor(svg, game, { localId, colorOf, nameOf, onNodeClick, onNodeInfo, onBackgroundClick, getInsets, reducedMotion } = {}) {
    this.svg = svg;
    this.game = game;
    this.localId = localId;
    this.colorOf = colorOf;
    this.nameOf = nameOf;
    this.onNodeClick = onNodeClick || (() => {});
    this.onNodeInfo = onNodeInfo || (() => {});
    this.onBackgroundClick = onBackgroundClick || (() => {});
    this.getInsets = getInsets || (() => ({ top: 0, right: 0, bottom: 0, left: 0 }));
    this.reducedMotion = !!reducedMotion;
    this.fog = game.twist === 'fog';
    this.nodeW = game.len * TILE + 14;

    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    defs.innerHTML = `
      <radialGradient id="crownGlow"><stop offset="0" stop-color="#ffd76a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient>
      <radialGradient id="warmGlow"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".75"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>`;
    this.world = el('g', { class: 'world' }, svg);
    this.gEdges = el('g', { class: 'edges' }, this.world);
    this.gSeeds = el('g', { class: 'seeds' }, this.world);
    this.gNodes = el('g', { class: 'nodes' }, this.world);
    this.gCursors = el('g', { class: 'cursors' }, this.world);
    this.gFx = el('g', { class: 'fx' }, this.world);

    this.views = new Map();   // nodeId -> view
    this.edges = new Map();   // nodeId -> path element (edge to its parent)
    this.seedViews = new Map();
    this.cursors = new Map(); // playerId -> {g, nodeId, x, y}
    this.selected = null;
    this.candidates = new Set();
    this.hinted = null;
    this.winSet = null;

    this.cam = { x: 0, y: 0, k: 1 };
    this.camT = { x: 0, y: 0, k: 1 };
    this.autoFit = true;
    this.lastManual = 0;
    this.onAutoFitChange = null;

    this._makeCrown();
    for (const n of game.nodes.values()) this._addView(n, false);
    this.relayout();
    this._snap();
    this._bindPointer();
    this.fit(true);
  }

  // ---------- public API ----------
  nodeAdded(node) {
    this._addView(node, true);
    // New words glow for a moment so you can see what just appeared, and where.
    const v = this.views.get(node.id);
    if (v) { v.g.classList.add('fresh'); setTimeout(() => v.g.classList.remove('fresh'), 2600); }
    this.relayout();
    if (this.autoFit) this.fit();
  }
  nodeRemoved(node) {
    const v = this.views.get(node.id);
    if (v) {
      v.g.classList.add('leaving');
      this._floatText(v.x, v.y - CARD_H, '✂ pruned', '#ff6b6b');
      setTimeout(() => v.g.remove(), 450);
      this.views.delete(node.id);
    }
    const e = this.edges.get(node.id);
    if (e) { e.remove(); this.edges.delete(node.id); }
    if (this.selected === node.id) this.selected = null;
    this.relayout();
    if (this.autoFit) this.fit();
  }
  seedAdded(seed) {
    const g = el('g', { class: 'seed born' }, this.gSeeds);
    const w = this.nodeW;
    el('rect', { x: -w / 2, y: -CARD_H / 2, width: w, height: CARD_H, rx: 12, class: 'seed-card' }, g);
    this._letters(g, seed.word, []);
    const t = el('text', { y: CARD_H / 2 + 16, class: 'seed-label' }, g);
    t.textContent = `🌱 stepping stone · ${seed.stepsToCrown} to crown`;
    this.seedViews.set(seed.word, { g, seed, x: 0, y: 0, tx: 0, ty: 0 });
    this.relayout();
    const sv = this.seedViews.get(seed.word);
    sv.x = sv.tx; sv.y = sv.ty;
    if (this.autoFit) this.fit();
  }
  seedConsumed(word) {
    const sv = this.seedViews.get(word);
    if (sv) { sv.g.remove(); this.seedViews.delete(word); }
  }
  refreshStates() {
    const g = this.game;
    const t = g.now();
    for (const [id, v] of this.views) {
      const n = g.node(id);
      if (!n) continue;
      const dead = !n.isRoot && !n.isTarget && g.status === 'playing' && g.isDeadEnd(n);
      v.g.classList.toggle('dead', dead && !(this.winSet && this.winSet.has(id)));
      v.g.classList.toggle('locked', !!(n.lockedUntil && n.lockedUntil > t));
      v.g.classList.toggle('selected', this.selected === id);
      v.g.classList.toggle('cand', this.candidates.has(id));
      v.g.classList.toggle('hint', this.hinted === id);
      // Fog twist: words older than 6s fade out (Root, your selection and the win path stay visible).
      if (this.fog) v.g.classList.toggle('fogged', g.status === 'playing' && !n.isRoot && this.selected !== id && t - n.createdAt > 6000);
    }
  }
  setSelected(id) { this.selected = id; this.refreshStates(); }
  setCandidates(ids) { this.candidates = new Set(ids); this.refreshStates(); }
  hint(nodeId) {
    this.hinted = nodeId;
    this.refreshStates();
    this.focusNode(nodeId, { keepAuto: true });
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => { this.hinted = null; this.refreshStates(); }, 7000);
  }
  reject(nodeId) {
    const v = nodeId && this.views.get(nodeId);
    if (!v) return;
    v.g.classList.remove('shake'); void v.g.getBBox(); v.g.classList.add('shake');
  }
  /** Floating score popup over a word ("+30 ×2"). */
  scoreFx(node, text, color, big = false) {
    const v = this.views.get(node.id);
    if (!v || this.reducedMotion) return;
    const t = el('text', { x: v.tx, y: v.ty - CARD_H / 2 - (big ? 34 : 24), class: 'score-pop' + (big ? ' big' : '') }, this.gFx);
    t.style.fill = color;
    t.textContent = text;
    setTimeout(() => t.remove(), 1500);
  }
  /** BRIDGE! — the tree just got a step closer to the Crown. (label=false: just the ring, when praise is already showing.) */
  bridgeFx(node, { label = true } = {}) {
    const v = this.views.get(node.id);
    if (!v) return;
    const g = el('g', { class: 'bridge-fx', transform: `translate(${v.tx} ${v.ty})` }, this.gFx);
    el('circle', { r: this.nodeW * 0.6, class: 'burst' }, g);
    if (label) {
      const t = el('text', { y: -CARD_H - 8, class: 'bridge-text' }, g);
      t.textContent = 'BRIDGE!';
    }
    setTimeout(() => g.remove(), 1400);
  }
  /** A little cheer that pops above a word you just placed ("Warmer!", "One away! 🔥"). */
  praise(nodeId, text, { color = '#bdf5c8', big = false } = {}) {
    const v = this.views.get(nodeId);
    if (!v) return;
    // One cheer at a time, drawn on the top layer on a dark pill (readable even over a neighbouring card),
    // and it follows its word while the tree re-lays out (see frame()).
    for (const old of this.praises || []) old.g.remove();
    const g = el('g', { class: 'praise-wrap', transform: `translate(${v.x} ${v.y})` }, this.gFx);
    const inner = el('g', { class: 'praise' + (big ? ' big' : '') + (this.reducedMotion ? ' still' : '') }, g);
    const w = text.length * (big ? 11.5 : 9) + 22, h = big ? 30 : 24, y = -CARD_H / 2 - h / 2 - 12;
    el('rect', { x: -w / 2, y: y - h / 2, width: w, height: h, rx: h / 2, class: 'praise-bg' }, inner);
    const t = el('text', { x: 0, y: y + (big ? 7 : 5.5), class: 'praise-txt' }, inner);
    t.style.fill = color;
    t.textContent = text;
    const entry = { g, id: nodeId };
    this.praises = [entry];
    setTimeout(() => { g.remove(); this.praises = (this.praises || []).filter(e => e !== entry); }, big ? 1900 : 1400);
  }
  /** Crown reached: leaves and sparkles burst out of the winning word. */
  celebrate(nodeId) {
    const v = this.views.get(nodeId);
    if (!v) return;
    for (const old of this.praises || []) old.g.remove();
    this.praises = [];
    const g = el('g', { class: 'celebrate' }, v.g);
    el('circle', { r: this.nodeW * 0.55, class: 'ring' }, g);
    if (!this.reducedMotion) {
      const COLORS = ['#9be15d', '#5fd38d', '#ffd76a', '#ffe9a8', '#7cc8ff'];
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 70 + Math.random() * 90;
        const leaf = i % 3 !== 2;
        const p = el(leaf ? 'path' : 'circle', leaf
          ? { d: 'M0 -7 C5 -3 5 3 0 7 C-5 3 -5 -3 0 -7Z', class: 'bit' }
          : { r: 3 + Math.random() * 2, class: 'bit' }, g);
        p.style.fill = COLORS[i % COLORS.length];
        p.style.setProperty('--dx', `${Math.cos(a) * dist}px`);
        p.style.setProperty('--dy', `${Math.sin(a) * dist - 20}px`);
        p.style.setProperty('--rot', `${Math.round(Math.random() * 540 - 270)}deg`);
        p.style.animationDelay = `${Math.random() * 120}ms`;
      }
    }
    setTimeout(() => g.remove(), 2200);
  }
  /** Fruit ripening on a word: the first player to build from it collects it. */
  setFruit(nodeId, icon) {
    const v = this.views.get(nodeId);
    if (!v) return;
    v.fruit?.remove();
    const g = el('g', { class: 'fruit', transform: `translate(${this.nodeW / 2 - 2} ${-CARD_H / 2 - 4})` }, v.g);
    el('circle', { r: 13, class: 'fruit-bg' }, g);
    const t = el('text', { y: 5.5, class: 'fruit-ico' }, g);
    t.textContent = icon;
    v.fruit = g;
  }
  clearFruit(nodeId, collected = false) {
    const v = this.views.get(nodeId);
    if (!v?.fruit) return;
    const f = v.fruit; v.fruit = null;
    f.classList.add(collected ? 'collected' : 'gone');
    setTimeout(() => f.remove(), 500);
  }
  /** 2 / 1 / 0 steps from the Crown → the Crown glows harder. */
  setTension(dist) {
    this.svg.classList.toggle('tension-2', dist === 2);
    this.svg.classList.toggle('tension-1', dist === 1);
  }

  lockFx(node) {
    const v = this.views.get(node.id);
    if (v) this._floatText(v.x, v.y - CARD_H, '❄ frozen 10s', '#7cc8ff');
  }
  setCursor(playerId, nodeId, kind = 'word') {
    let c = this.cursors.get(playerId);
    if (!nodeId) { if (c) c.g.classList.add('idle'); if (c) c.nodeId = null; return; }
    if (!c) {
      const g = el('g', { class: 'cursor' }, this.gCursors);
      const color = this.colorOf(playerId);
      el('path', { d: 'M0 0 L0 17 L5 13 L9 21 L12 20 L8 12 L14 12 Z', fill: color, stroke: '#0b1a17', 'stroke-width': 1.5 }, g);
      const tag = el('g', { transform: 'translate(14 18)' }, g);
      const name = this.nameOf(playerId);
      const tw = name.length * 7.2 + 28;
      el('rect', { x: 0, y: 0, width: tw, height: 20, rx: 10, fill: color }, tag);
      const tx = el('text', { x: 9, y: 14, class: 'cursor-name' }, tag);
      tx.textContent = name;
      const dots = el('text', { x: tw - 16, y: 14, class: 'cursor-dots' }, tag);
      dots.textContent = '…';
      c = { g, tag, dots, nodeId: null, x: 0, y: 0, tx: 0, ty: 0, fresh: true };
      this.cursors.set(playerId, c);
    }
    c.g.classList.remove('idle');
    c.g.classList.toggle('attack', kind === 'prune');
    c.nodeId = nodeId;
    const v = this.views.get(nodeId);
    if (v) {
      c.tx = v.tx + this.nodeW / 2 - 8; c.ty = v.ty + 2;
      if (c.fresh) { c.x = c.tx - 60; c.y = c.ty + 50; c.fresh = false; }
    }
  }
  showWin(path, { timeout = false } = {}) {
    this.winSet = new Set(path.map(n => n.id));
    for (const [id, v] of this.views) v.g.classList.toggle('win', this.winSet.has(id));
    for (const [id, e] of this.edges) e.classList.toggle('win', this.winSet.has(id));
    // Fade the rest of the tree only when there's a path to show; a plain time-out keeps the tree as it was.
    if (path.length) this.svg.classList.add(timeout ? 'ended' : 'won');
    for (const c of this.cursors.values()) c.g.classList.add('idle');
    this.crown.g.classList.toggle('hidden', !timeout);
    this.relayout();
    this.autoFit = true;
    this.fit();
    this.refreshStates();
  }

  /** Smoothly fit everything into view (respecting UI insets). */
  fit(immediate = false) {
    const box = this._bbox();
    const r = this.svg.getBoundingClientRect();
    const ins = this.getInsets();
    const pad = 36;
    const w = Math.max(100, r.width - ins.left - ins.right - pad * 2);
    const h = Math.max(100, r.height - ins.top - ins.bottom - pad * 2);
    const bw = box.maxX - box.minX, bh = box.maxY - box.minY;
    const fitK = Math.max(0.12, Math.min(1.5, w / bw, h / bh));
    // Calm camera: zoom out as soon as the tree no longer fits, but only zoom back in when there's
    // lots of spare room. Small growth just pans, so the board doesn't keep breathing in and out.
    let k = fitK;
    if (!immediate && this.autoFit && this.camT.k < fitK && fitK < this.camT.k * 1.12) k = this.camT.k;
    const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
    this.camT = {
      k,
      x: ins.left + pad + w / 2 - cx * k,
      y: ins.top + pad + h / 2 - cy * k,
    };
    if (immediate) this.cam = { ...this.camT };
  }
  setAutoFit(on) {
    this.autoFit = on;
    if (on) this.fit();
    this.onAutoFitChange && this.onAutoFitChange(on);
  }
  focusNode(id, { keepAuto = false } = {}) {
    const v = this.views.get(id);
    if (!v) return;
    if (!keepAuto) this._manual();
    const r = this.svg.getBoundingClientRect();
    const ins = this.getInsets();
    const k = Math.max(this.camT.k, 0.9);
    const cx = ins.left + (r.width - ins.left - ins.right) / 2;
    const cy = ins.top + (r.height - ins.top - ins.bottom) / 2;
    if (keepAuto && this.autoFit) {
      // Only pan if the node is off-screen.
      const sx = v.tx * this.camT.k + this.camT.x, sy = v.ty * this.camT.k + this.camT.y;
      if (sx > ins.left && sx < r.width - ins.right && sy > ins.top && sy < r.height - ins.bottom) return;
    }
    this.camT = { k, x: cx - v.tx * k, y: cy - v.ty * k };
  }
  zoomBy(f) {
    this._manual();
    const r = this.svg.getBoundingClientRect();
    this._zoomAt(r.width / 2, r.height / 2, f);
  }
  destroy() {
    this._unbind && this._unbind();
    this.svg.innerHTML = '';
  }

  /** Called every animation frame. */
  frame(dt) {
    const a = this.reducedMotion ? 1 : 1 - Math.pow(0.0008, dt / 1000); // smooth, frame-rate independent
    const ac = this.reducedMotion ? 1 : 1 - Math.pow(0.004, dt / 1000);
    // Resume auto-follow a while after the player stops panning/zooming by hand.
    if (!this.autoFit && this.lastManual && performance.now() - this.lastManual > 5000) { this.lastManual = 0; this.setAutoFit(true); }
    for (const pr of this.praises || []) {
      const pv = this.views.get(pr.id);
      if (pv) pr.g.setAttribute('transform', `translate(${pv.x.toFixed(1)} ${pv.y.toFixed(1)})`);
    }
    for (const v of this.views.values()) {
      v.x = lerp(v.x, v.tx, a); v.y = lerp(v.y, v.ty, a);
      v.g.setAttribute('transform', `translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})`);
    }
    for (const sv of this.seedViews.values()) {
      sv.x = lerp(sv.x, sv.tx, a); sv.y = lerp(sv.y, sv.ty, a);
      sv.g.setAttribute('transform', `translate(${sv.x.toFixed(1)} ${sv.y.toFixed(1)})`);
    }
    const cr = this.crown;
    cr.x = lerp(cr.x, cr.tx, a); cr.y = lerp(cr.y, cr.ty, a);
    cr.g.setAttribute('transform', `translate(${cr.x.toFixed(1)} ${cr.y.toFixed(1)})`);
    for (const [id, e] of this.edges) {
      const n = this.game.node(id);
      const v = this.views.get(id);
      const p = n && this.views.get(n.parentId);
      if (!v || !p) continue;
      if (this.horiz) {
        const x1 = p.x + this.nodeW / 2, x2 = v.x - this.nodeW / 2, mx = (x1 + x2) / 2;
        e.setAttribute('d', `M${x1.toFixed(1)} ${p.y.toFixed(1)} C${mx.toFixed(1)} ${p.y.toFixed(1)} ${mx.toFixed(1)} ${v.y.toFixed(1)} ${x2.toFixed(1)} ${v.y.toFixed(1)}`);
        continue;
      }
      const y1 = p.y - CARD_H / 2;
      if (v.row >= 0) {
        // Stacked leaf: curve to the column's stem, run up it, then tick into the word.
        const sx = v.x - this.nodeW / 2 - STEM / 2 - 1;
        const by = v.y + v.row * STACK_H + CARD_H / 2;
        const my = (y1 + by) / 2;
        e.setAttribute('d', `M${p.x.toFixed(1)} ${y1.toFixed(1)} C${p.x.toFixed(1)} ${my.toFixed(1)} ${sx.toFixed(1)} ${my.toFixed(1)} ${sx.toFixed(1)} ${by.toFixed(1)} L${sx.toFixed(1)} ${(v.y + 6).toFixed(1)} Q${sx.toFixed(1)} ${v.y.toFixed(1)} ${(sx + 6).toFixed(1)} ${v.y.toFixed(1)} L${(v.x - this.nodeW / 2).toFixed(1)} ${v.y.toFixed(1)}`);
        continue;
      }
      const y2 = v.y + CARD_H / 2, my = (y1 + y2) / 2;
      e.setAttribute('d', `M${p.x.toFixed(1)} ${y1.toFixed(1)} C${p.x.toFixed(1)} ${my.toFixed(1)} ${v.x.toFixed(1)} ${my.toFixed(1)} ${v.x.toFixed(1)} ${y2.toFixed(1)}`);
    }
    for (const c of this.cursors.values()) {
      if (c.nodeId) {
        const v = this.views.get(c.nodeId);
        if (v) { c.tx = v.x + this.nodeW / 2 - 8; c.ty = v.y + 2; }
      }
      c.x = lerp(c.x, c.tx, a * 0.8); c.y = lerp(c.y, c.ty, a * 0.8);
      c.g.setAttribute('transform', `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`);
    }
    this.cam.x = lerp(this.cam.x, this.camT.x, ac);
    this.cam.y = lerp(this.cam.y, this.camT.y, ac);
    this.cam.k = lerp(this.cam.k, this.camT.k, ac);
    this.world.setAttribute('transform', `translate(${this.cam.x.toFixed(2)} ${this.cam.y.toFixed(2)}) scale(${this.cam.k.toFixed(4)})`);
    this.svg.style.setProperty('--zoom', this.cam.k.toFixed(3));
  }

  // ---------- layout ----------
  /**
   * Tidy tree layout. On wide screens the tree grows upward (Root at the bottom, Crown on top);
   * on tall/narrow screens it grows sideways (Root left, Crown right) so sibling words stack down
   * the long axis and stay readable. Layout works in (breadth b, depth d) and is mapped to x/y.
   * In upward mode, groups of sibling leaves may be stacked into columns ("combs") of up to `rows`
   * words; several stack heights are tried and the one that lets the camera zoom in most wins.
   */
  _layout(rows, horiz) {
    const nodes = this.game.nodes;
    const W = this.nodeW;
    const BW = horiz ? CARD_H + 18 : W;           // breadth of one word card
    const BG = horiz ? 6 : GAP;                   // gap between siblings
    const DSTEP = horiz ? W + 36 : LEVEL_H;       // distance between depths
    const width = new Map();
    const split = (n) => {
      const kids = n.children.map(id => nodes.get(id)).filter(Boolean);
      const stack = !horiz && rows > 1 && kids.filter(k => !k.children.length).length >= 2;
      if (!stack) return { branch: kids, leaves: [], cols: 0 };
      const leaves = kids.filter(k => !k.children.length);
      return { branch: kids.filter(k => k.children.length), leaves, cols: Math.ceil(leaves.length / rows) };
    };
    const blockW = (cols) => cols * (W + STEM) + (cols - 1) * GAP;
    const measure = (n) => {
      const s = split(n);
      let w = 0, parts = 0;
      for (const k of s.branch) { w += measure(k); parts++; }
      if (s.cols) { w += blockW(s.cols); parts++; }
      w += BG * Math.max(0, parts - 1);
      w = Math.max(BW, w);
      width.set(n.id, w);
      return w;
    };
    const pos = new Map();
    const put = (id, b, d, row = -1) => pos.set(id, horiz ? { x: d, y: b, row } : { x: b, y: -d, row });
    const root = [...nodes.values()].find(n => n.isRoot);
    const total = measure(root);
    const place = (n, left) => {
      const w = width.get(n.id);
      const b = left + w / 2;
      put(n.id, b, n.depth * DSTEP);
      const s = split(n);
      let kw = s.branch.reduce((a, k) => a + width.get(k.id), 0);
      let parts = s.branch.length;
      if (s.cols) { kw += blockW(s.cols); parts++; }
      kw += BG * Math.max(0, parts - 1);
      let cur = b - kw / 2;
      for (const k of s.branch) { place(k, cur); cur += width.get(k.id) + BG; }
      if (s.cols) {
        const r = Math.ceil(s.leaves.length / s.cols);
        s.leaves.forEach((l, i) => {
          const c = Math.floor(i / r), row = i % r;
          put(l.id, cur + c * (W + STEM + GAP) + STEM + W / 2, (n.depth + 1) * DSTEP + row * STACK_H, row);
        });
      }
    };
    place(root, -total / 2);
    const rp = pos.get(root.id);
    const sx = -rp.x, sy = -rp.y;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pos.values()) {
      p.x += sx; p.y += sy;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    return { pos, minX, maxX, minY, maxY, DSTEP };
  }

  relayout() {
    const g = this.game;
    const W = this.nodeW;
    const r = this.svg.getBoundingClientRect();
    const ins = this.getInsets();
    const vw = Math.max(200, r.width - ins.left - ins.right), vh = Math.max(200, r.height - ins.top - ins.bottom);
    // Try both orientations (and several stack heights) and keep whichever shows words largest.
    // Strong stickiness: the tree only flips orientation when the other is clearly better.
    // Start growing upward toward the Crown; switch to sideways only once the tree is clearly too wide for that.
    if (this.horiz === undefined) this.horiz = false;
    let best = null;
    // forceOrient: 'v' | 'h' pins the orientation (used for marketing captures).
    for (const horiz of this.forceOrient ? [this.forceOrient === 'h'] : [false, true]) {
      for (const rows of horiz ? [1] : [1, 2, 3, 4, 5, 6, 8]) {
        const L = this._layout(rows, horiz);
        const bw = L.maxX - L.minX + W + (horiz ? L.DSTEP * 1.3 : 40);
        const bh = L.maxY - L.minY + (horiz ? CARD_H + 40 : LEVEL_H * 1.6 + CARD_H);
        const k = Math.min(vw / bw, vh / bh);
        L.rows = rows; L.horiz = horiz;
        L.score = Math.min(k, 1.5) // same ceiling as the camera, so small trees pick the layout with bigger words
          * (rows === this.stackRows && horiz === this.horiz ? 1.05 : 1)  // less jitter
          * (horiz === this.horiz ? 1.3 : 1)                               // don't flip lightly
          * (1 - 0.01 * rows);                                             // prefer fewer stacks
        if (!best || L.score > best.score) best = L;
      }
    }
    const horiz = this.horiz = best.horiz;
    this.svg.classList.toggle('horiz', horiz);
    this.stackRows = best.rows;
    for (const [id, p] of best.pos) {
      const v = this.views.get(id);
      if (v) { v.tx = p.x; v.ty = p.y; v.row = p.row; }
    }
    this.maxDepth = Math.max(0, ...[...g.nodes.values()].map(n => n.depth));
    const crownGap = g.status === 'won' ? 0 : 1.35;
    let i = 0;
    if (horiz) {
      this.crown.tx = Math.max((this.maxDepth + crownGap * 0.8) * best.DSTEP, best.maxX + best.DSTEP * (g.status === "won" ? 0 : 1));
      this.crown.ty = 0;
      for (const sv of this.seedViews.values()) {
        sv.tx = Math.min(Math.max(1, sv.seed.depth) * best.DSTEP, this.crown.tx - best.DSTEP * 0.6);
        sv.ty = best.maxY + CARD_H * 2.2 + i * (CARD_H + 30);
        i++;
      }
    } else {
      this.crown.tx = 0;
      this.crown.ty = Math.min(-(this.maxDepth + crownGap) * LEVEL_H, best.minY - LEVEL_H * 1.1) - 10;
      const crownDepthEff = -this.crown.ty / LEVEL_H;
      for (const sv of this.seedViews.values()) {
        const d = Math.min(sv.seed.depth, crownDepthEff - 0.6);
        sv.tx = best.maxX + W + 40 + (i % 2) * 30;
        sv.ty = -Math.max(1, d) * LEVEL_H - (i * 18);
        i++;
      }
    }
  }

  _bbox() {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const add = (x, y, hw, hh) => { minX = Math.min(minX, x - hw); maxX = Math.max(maxX, x + hw); minY = Math.min(minY, y - hh); maxY = Math.max(maxY, y + hh); };
    for (const v of this.views.values()) add(v.tx, v.ty, this.nodeW / 2 + 6, CARD_H / 2 + 22);
    for (const sv of this.seedViews.values()) add(sv.tx, sv.ty, this.nodeW / 2 + 40, CARD_H / 2 + 26);
    if (!this.crown.g.classList.contains('hidden')) add(this.crown.tx, this.crown.ty, this.nodeW / 2 + 20, CARD_H / 2 + 40);
    // Keep a sensible minimum frame so a tiny tree isn't zoomed in absurdly.
    // Small trees zoom in (cards stay big enough to read and tap on a phone), but not absurdly.
    const minW = this.nodeW * 2.8, minH = LEVEL_H * 2.2;
    if (maxX - minX < minW) { const c = (minX + maxX) / 2; minX = c - minW / 2; maxX = c + minW / 2; }
    if (maxY - minY < minH) { const c = (minY + maxY) / 2; minY = c - minH / 2; maxY = c + minH / 2; }
    return { minX, maxX, minY, maxY };
  }

  // ---------- node views ----------
  _addView(n, animate) {
    if (n.isTarget) {
      this.crown.g.classList.add('hidden');
    }
    const g = el('g', { class: 'node' + (n.isRoot ? ' root' : '') + (n.isTarget ? ' target' : '') + (animate ? ' born' : ''), 'data-id': n.id,
      // Remote / keyboard: words can take focus (arrow keys) and be picked with OK.
      'data-nav': '', tabindex: '-1', role: 'button', 'aria-label': n.word.toUpperCase() }, this.gNodes);
    const W = this.nodeW;
    const game = this.game;
    const m = game.warmth(n.word);
    const heat = m / game.len;
    const showWarmth = game.showWarmth() || game.isOver();
    const color = n.owner ? this.colorOf(n.owner) : (n.isRoot ? '#c9a27e' : '#ffd76a');
    g.style.setProperty('--owner', color);
    g.style.setProperty('--heat', showWarmth ? heat.toFixed(2) : 0);

    if (showWarmth && heat > 0 && !n.isRoot && !n.isTarget) {
      el('ellipse', { cx: 0, cy: 0, rx: W * 0.75, ry: CARD_H * 1.1, fill: 'url(#warmGlow)', opacity: (heat * 0.9).toFixed(2), class: 'glow' }, g);
    }
    el('rect', { x: -W / 2 - 5, y: -CARD_H / 2 - 5, width: W + 10, height: CARD_H + 10, rx: 15, class: 'ring' }, g);
    el('rect', { x: -W / 2, y: -CARD_H / 2, width: W, height: CARD_H, rx: 11, class: 'card' }, g);
    el('rect', { x: -W / 2 + 6, y: CARD_H / 2 - 4, width: W - 12, height: 3, rx: 1.5, class: 'stripe' }, g);
    const parent = n.parentId ? game.node(n.parentId) : null;
    this._letters(g, n.word, parent ? changedPositions(parent.word, n.word) : []);

    if (showWarmth && !n.isRoot && !n.isTarget) {
      const pips = el('g', { class: 'pips', transform: `translate(${-((game.len - 1) * 9) / 2} ${-CARD_H / 2 - 9})` }, g);
      for (let i = 0; i < game.len; i++) el('circle', { cx: i * 9, cy: 0, r: 3.2, class: i < m ? 'on' : 'off' }, pips);
    }
    if (n.isRoot) {
      const t = el('text', { y: CARD_H / 2 + 17, class: 'node-label' }, g);
      t.textContent = 'ROOT';
    }
    if (n.leap) {
      const t = el('text', { x: W / 2 + 4, y: -CARD_H / 2 + 2, class: 'leap-badge' }, g);
      t.textContent = '⤴2';
    }
    const lock = el('text', { x: -W / 2 - 4, y: -CARD_H / 2 + 4, class: 'lock-badge' }, g);
    lock.textContent = '❄';

    g.addEventListener('click', (e) => {
      if (this._dragMoved || this._longPressed) { this._longPressed = false; return; }
      e.stopPropagation();
      const node = this.game.node(n.id);
      if (node) this.onNodeClick(node);
    });
    // Long-press (touch) or right-click (mouse): show what the word means — information on demand.
    let lp = null;
    g.addEventListener('pointerdown', () => {
      clearTimeout(lp);
      lp = setTimeout(() => { if (!this._dragMoved) { this._longPressed = true; this.onNodeInfo(this.game.node(n.id)); } }, 480);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) g.addEventListener(ev, () => clearTimeout(lp));
    g.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(lp); this.onNodeInfo(this.game.node(n.id)); });

    const view = { g, x: 0, y: 0, tx: 0, ty: 0, row: -1 };
    this.views.set(n.id, view);
    if (parent) {
      const path = el('path', { class: 'edge' + (animate ? ' born' : '') }, this.gEdges);
      path.style.setProperty('--owner', color);
      if (n.leap) path.classList.add('leap');
      this.edges.set(n.id, path);
      const pv = this.views.get(parent.id);
      if (pv) { view.x = pv.x; view.y = pv.y; } // grow out of the parent
    }
    if (animate && n.owner) this.relayout(); // the score pop ("Ravi +20") names the player
  }

  _letters(g, word, changed) {
    const L = word.length;
    const x0 = -((L - 1) * TILE) / 2;
    const target = this.game.target;
    const reveal = this.game.showWarmth() || this.game.isOver();
    for (let i = 0; i < L; i++) {
      const t = el('text', { x: x0 + i * TILE, y: 7.5, class: 'letter' + (changed.includes(i) ? ' chg' : '') + (reveal && word[i] === target[i] && word !== target ? ' hit' : '') }, g);
      t.textContent = word[i].toUpperCase();
    }
  }

  _makeCrown() {
    const g = el('g', { class: 'node crown', 'data-nav': '', tabindex: '-1', role: 'button', 'aria-label': `Crown: ${this.game.target.toUpperCase()}` }, this.gNodes);
    const W = this.nodeW;
    el('circle', { r: W * 0.9, fill: 'url(#crownGlow)', class: 'crown-glow' }, g);
    el('rect', { x: -W / 2, y: -CARD_H / 2, width: W, height: CARD_H, rx: 11, class: 'card' }, g);
    this._letters(g, this.game.target, []);
    const t = el('text', { y: -CARD_H / 2 - 12, class: 'crown-label' }, g);
    t.textContent = '♛ CROWN';
    this.crown = { g, x: 0, y: -LEVEL_H * 1.5, tx: 0, ty: -LEVEL_H * 1.5 };
    g.style.cursor = 'help';
    g.addEventListener('click', (e) => { if (this._dragMoved) return; e.stopPropagation(); this.onNodeInfo({ word: this.game.target }); });
  }

  _snap() {
    for (const v of this.views.values()) { v.x = v.tx; v.y = v.ty; }
    this.crown.x = this.crown.tx; this.crown.y = this.crown.ty;
  }

  _floatText(x, y, text, color) {
    if (this.reducedMotion) return;
    const t = el('text', { x, y, class: 'float-text' }, this.gFx);
    t.style.fill = color;
    t.textContent = text;
    setTimeout(() => t.remove(), 1700);
  }

  // ---------- camera input ----------
  _manual() {
    this.lastManual = performance.now();
    if (this.autoFit) { this.autoFit = false; this.onAutoFitChange && this.onAutoFitChange(false); }
  }
  _zoomAt(sx, sy, f) {
    const k = Math.max(0.1, Math.min(2.5, this.camT.k * f));
    const wx = (sx - this.camT.x) / this.camT.k, wy = (sy - this.camT.y) / this.camT.k;
    this.camT = { k, x: sx - wx * k, y: sy - wy * k };
  }
  _bindPointer() {
    const svg = this.svg;
    const pts = new Map();
    let last = null, pinch = null, downAt = null;
    const local = (e) => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e) => {
      pts.set(e.pointerId, local(e));
      this._dragMoved = false;
      downAt = local(e);
      last = local(e);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.camT.k };
      }
    };
    const move = (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = local(e);
      pts.set(e.pointerId, p);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this._manual();
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const f = (pinch.k * d / pinch.d) / this.camT.k;
        this._zoomAt(mid.x, mid.y, f);
        this.cam = { ...this.camT };
        this._dragMoved = true;
        return;
      }
      if (downAt && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 6) this._dragMoved = true;
      if (this._dragMoved && last) {
        this._manual();
        this.camT.x += p.x - last.x; this.camT.y += p.y - last.y;
        this.cam.x = this.camT.x; this.cam.y = this.camT.y;
        svg.classList.add('dragging');
      }
      last = p;
    };
    const up = (e) => {
            pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) {
        svg.classList.remove('dragging');
        setTimeout(() => { this._dragMoved = false; }, 0);
        last = null; downAt = null;
      }
    };
    const wheel = (e) => {
      e.preventDefault();
      this._manual();
      const p = local(e);
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      this._zoomAt(p.x, p.y, f);
    };
    const click = (e) => { if (!this._dragMoved && e.target === svg) this.onBackgroundClick(); };
    const dbl = (e) => { if (e.target === svg) this.setAutoFit(true); };
    const resize = () => { if (this.autoFit) this.fit(); };
    svg.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    svg.addEventListener('click', click);
    svg.addEventListener('wheel', wheel, { passive: false });
    svg.addEventListener('dblclick', dbl);
    window.addEventListener('resize', resize);
    this._unbind = () => {
      svg.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      svg.removeEventListener('click', click);
      svg.removeEventListener('wheel', wheel);
      svg.removeEventListener('dblclick', dbl);
      window.removeEventListener('resize', resize);
    };
  }
}
