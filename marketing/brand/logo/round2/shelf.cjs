// Renders round-2 icon concepts large + on a mock Play Store shelf next to generic word-game stand-ins
// (drawn here to represent category conventions — not copies of any real app's icon).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const root = path.join(dir, '..', '..', '..', '..');
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'css/fonts', f)).toString('base64');
const FONTS = `@font-face{font-family:Fredoka;src:url(${font('fredoka-latin.woff2')});font-weight:300 700}@font-face{font-family:Nunito;src:url(${font('nunito-latin.woff2')});font-weight:200 1000}`;
const mine = ['1-word-leaf', '2-tile-canopy', '3-word-path-bold', '4-sprout-buddy'].map(n => [n, fs.readFileSync(path.join(dir, n + '.svg'), 'utf8')]);
const tile = (x, y, l, s = 120, bg = '#E8B97A', fg = '#5A3510') => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="18" fill="${bg}" stroke="#B9824A" stroke-width="6"/><text x="${x + s / 2}" y="${y + s * .7}" text-anchor="middle" font-family="Georgia" font-weight="700" font-size="${s * .6}" fill="${fg}">${l}</text>`;
const stand = [
  ['Word Tiles Saga', `<svg viewBox="0 0 512 512"><rect width="512" height="512" fill="#2F6FE0"/>${tile(70, 150, 'W')}${tile(196, 150, 'O')}${tile(322, 150, 'R')}${tile(196, 276, 'D')}</svg>`],
  ['Letter Wheel', `<svg viewBox="0 0 512 512"><rect width="512" height="512" fill="#6B3FD1"/><circle cx="256" cy="256" r="170" fill="#F4EEFF"/>${['A', 'R', 'T', 'S', 'E'].map((l, i) => { const a = i / 5 * Math.PI * 2 - Math.PI / 2; return `<text x="${256 + Math.cos(a) * 110}" y="${256 + Math.sin(a) * 110 + 26}" text-anchor="middle" font-family="Arial" font-weight="700" font-size="72" fill="#6B3FD1">${l}</text>`; }).join('')}</svg>`],
  ['Crossword Daily', `<svg viewBox="0 0 512 512"><rect width="512" height="512" fill="#1D3557"/>${[0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => `<rect x="${86 + c * 88}" y="${86 + r * 88}" width="80" height="80" fill="${(r + c) % 3 === 0 ? '#14213D' : '#F1FAEE'}"/>`).join('')).join('')}</svg>`],
  ['Words Journey', `<svg viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5EC8F2"/><stop offset="1" stop-color="#2A7BD5"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><path d="M0 380 Q140 300 256 360 T512 340 V512 H0Z" fill="#3BB273"/>${tile(150, 140, 'W', 100)}${tile(262, 140, 'O', 100)}</svg>`],
  ['Brain Words', `<svg viewBox="0 0 512 512"><rect width="512" height="512" fill="#E63946"/><circle cx="256" cy="256" r="150" fill="#fff"/><text x="256" y="300" text-anchor="middle" font-family="Arial" font-weight="900" font-size="150" fill="#E63946">Aa</text></svg>`],
];
const card = ([name, svg], size, label) => `<div class="app"><div class="ico" style="width:${size}px;height:${size}px">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>${label ? `<div class="nm">${label}</div><div class="st">★ 4.${Math.floor(Math.random() * 4 + 5)} · Word</div>` : ''}</div>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 1200 } });
  const labels = { '1-word-leaf': '1 · Word Leaf', '2-tile-canopy': '2 · Tile Canopy', '3-word-path-bold': '3 · Word Path (bold)', '4-sprout-buddy': '4 · Sprout Buddy' };
  const big = mine.map(([n, s]) => `<figure><div class="ico big">${s.replace('<svg ', '<svg width="100%" height="100%" ')}</div><figcaption>${labels[n]}</figcaption>
    <div class="sizes">${[96, 48, 32, 24].map(z => `<div class="ico" style="width:${z}px;height:${z}px">${s.replace('<svg ', '<svg width="100%" height="100%" ')}</div>`).join('')}</div></figure>`).join('');
  const shelves = mine.map(([n, s]) => {
    const row = [...stand.slice(0, 2), [n, s], ...stand.slice(2)];
    return `<div class="shelf"><div class="shelf-h">Play Store · "word game" · ${labels[n]}</div><div class="row">${row.map(it => card(it, 72, it[0] === n ? 'Word Tree' : it[0])).join('')}</div></div>`;
  }).join('');
  await p.setContent(`<style>${FONTS}body{margin:0;padding:32px;background:#fff;font-family:Nunito,sans-serif;color:#202124}
    h1{font-family:Fredoka;margin:0 0 18px;font-size:30px}.grid{display:flex;gap:34px}figure{margin:0;text-align:center}
    .ico{border-radius:22%;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.25)}.ico.big{width:300px;height:300px}
    figcaption{font-family:Fredoka;font-weight:600;font-size:20px;margin:10px 0}.sizes{display:flex;gap:14px;justify-content:center;align-items:flex-end}
    .shelves{margin-top:34px;display:grid;grid-template-columns:1fr 1fr;gap:18px}.shelf{background:#F8F9FA;border-radius:16px;padding:14px 16px}
    .shelf-h{font-size:13px;color:#5f6368;font-weight:700;margin-bottom:10px}.row{display:flex;gap:16px}.app{width:88px}.app .ico{border-radius:20px}
    .nm{font-size:12.5px;font-weight:700;margin-top:6px;line-height:1.2}.st{font-size:11px;color:#5f6368}</style>
    <h1>Round 2 — app-icon first</h1><div class="grid">${big}</div><div class="shelves">${shelves}</div>`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(dir, 'round2-sheet.png'), fullPage: true });
  for (const [n, s] of mine) {
    await p.setContent(`<style>${FONTS}body{margin:0}</style>${s.replace('<svg ', '<svg width="512" height="512" ')}`);
    await p.setViewportSize({ width: 512, height: 512 });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(dir, n + '.png') });
  }
  await b.close();
  console.log('ok');
})();
