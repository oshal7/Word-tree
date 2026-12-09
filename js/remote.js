/**
 * Remote-control navigation for TVs (D-pad: ↑ ↓ ← → and OK) — also works with a keyboard's arrow keys.
 *
 * "Spatial navigation": an arrow press moves focus to the nearest control in that direction, judged by
 * where things are on screen, so every screen and dialog works without per-screen wiring.
 * OK (Enter / D-pad centre) presses whatever is focused, including tree words drawn in SVG.
 */

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), textarea, summary, [data-nav]';
const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

export const visible = (el) => {
  if (el.closest('[hidden], .collapsed, [inert]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
};
export const focusables = (scope) => [...scope.querySelectorAll(FOCUSABLE)].filter(visible);

/** Best candidate in a direction: close along the arrow's axis, and lined up across it. */
function pick(from, list, dir) {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === from || from.contains(el) || el.contains(from)) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const horiz = dir === 'left' || dir === 'right';
    const ahead = { right: bx - ax, left: ax - bx, down: by - ay, up: ay - by }[dir];
    if (ahead <= 2) continue;
    const gap = Math.max(0, { right: b.left - a.right, left: a.left - b.right, down: b.top - a.bottom, up: a.top - b.bottom }[dir]);
    const overlap = horiz ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const cross = horiz ? Math.abs(by - ay) : Math.abs(bx - ax);
    // Sideways moves stay roughly on the same row (~25° cone); up / down may travel further across.
    if (overlap <= 0 && cross > ahead * (horiz ? 0.5 : 3)) continue;
    const score = gap + (overlap > 0 ? cross * 0.4 : 40 + cross * 2.2);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

export function focusEl(el) {
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return document.activeElement === el;
}

/**
 * @param {object} o
 * @param {(e: KeyboardEvent) => boolean} o.active   should arrows / OK be handled right now?
 * @param {() => Element} o.scope                    the open dialog, or the current screen
 * @param {(scope: Element) => Element|null} o.home  where focus starts when nothing is focused
 * @param {() => boolean} o.grabEnter                if nothing is focused, should OK just show the focus?
 * @param {(from: Element, dir: string) => Element|null} [o.jump]  a screen's own shortcut for a move
 */
export function initRemote({ active, scope, home, grabEnter, jump = () => null }) {
  // window + capture: runs before the screens' and game's own key handlers.
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !active(e)) return;
    const dir = DIRS[e.key];
    const isOk = e.key === 'Enter' || e.key === 'Select' || e.keyCode === 23;
    if (!dir && !isOk) return;
    const root = scope();
    if (!root) return;
    const cur = document.activeElement;
    const inScope = cur && cur !== document.body && root.contains(cur) && visible(cur);
    const typing = cur && (cur.tagName === 'INPUT' || cur.tagName === 'TEXTAREA');
    if (typing && (isOk || dir === 'left' || dir === 'right')) return; // caret moves / IME opens
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };

    if (!inScope) {
      if (dir || grabEnter()) {
        const list = focusables(root);
        const start = home(root) || list[0];
        if (start && visible(start)) { stop(); focusEl(start); }
      }
      return;
    }
    if (isOk) {
      stop();
      if (e.repeat) return; // holding OK shouldn't machine-gun letters
      // SVG words and other non-buttons have no built-in "press": send a click (detail 0 = from a key).
      if (typeof cur.click === 'function') cur.click();
      else cur.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return;
    }
    stop();
    const j = jump(cur, dir);
    const next = j && visible(j) ? j : pick(cur, focusables(root), dir);
    if (next) focusEl(next);
  }, true);
}
