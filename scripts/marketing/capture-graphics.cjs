// Renders every Play Store graphic from real gameplay:
//   fastlane/metadata/android/en-US/images/{icon.png, featureGraphic.png,
//     phoneScreenshots/*.png, sevenInchScreenshots/*.png, tenInchScreenshots/*.png}
//   marketing/graphics/ (raw captures + social sizes)
// Usage: npm start (in another terminal) then: node scripts/marketing/capture-graphics.cjs
// Needs Playwright + Chromium.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const BASE = process.env.WT_URL || 'http://localhost:8080/';
const IMG = path.join(ROOT, 'fastlane/metadata/android/en-US/images');
const RAW = path.join(ROOT, 'marketing/graphics/raw');
const SOCIAL = path.join(ROOT, 'marketing/graphics/social');
for (const d of [IMG, RAW, SOCIAL, `${IMG}/phoneScreenshots`, `${IMG}/sevenInchScreenshots`, `${IMG}/tenInchScreenshots`]) fs.mkdirSync(d, { recursive: true });
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(ROOT, 'css/fonts', f)).toString('base64');
const FONTS = `@font-face{font-family:Fredoka;src:url(${font('fredoka-latin.woff2')});font-weight:300 700}
@font-face{font-family:Nunito;src:url(${font('nunito-latin.woff2')});font-weight:200 1000}`;
const director = fs.readFileSync(path.join(ROOT, 'marketing/tools/director.js'), 'utf8');

// Headline ≤ 5 words + one short support line per screenshot (one idea per frame).
const CAPTIONS = [
  ['Change <em>one letter.</em>', 'Grow a tree of words to the Crown'],
  ['Two taps <em>per word</em>', 'Tap a letter, then pick a new one'],
  ['Race <em>clever rivals</em>', 'Steal their branches before they steal yours'],
  ['Chain <em>combos.</em> Build <em>bridges.</em>', 'Fast words multiply your score'],
  ['Light up the <em>winning path</em>', 'First to the Crown wins'],
  ['Endless <em>Forest Run</em>', 'Beat the clock, tree after tree'],
  ['<em>Simple words</em> mode', 'Made for every English level'],
  ['30 levels + <em>daily</em> puzzles', 'Plus bot duels and weekly twists'],
];

async function newGamePage(browser, opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('console:', m.text()); });
  return { ctx, page };
}
async function boot(page, store = {}) {
  await page.goto(BASE + '?mk=' + Date.now());
  await page.evaluate((s) => localStorage.setItem('wordtree.v1', JSON.stringify({ name: 'You', sound: false, ...s })), store);
  await page.goto(BASE + '?mk2=' + Date.now());
  await page.addScriptTag({ content: director });
  await page.waitForTimeout(400);
}
const wait = (page, ms) => page.waitForTimeout(ms);
const D = (page, fn, arg) => page.evaluate(fn, arg);

/** The hero race tree used by several shots: bushy, colourful, ends with your ×3 combo on HEED. */
async function heroTree(page, { boardOnly = true } = {}) {
  await D(page, (bo) => {
    window.__forceOrient = 'v';
    const d = window.__director;
    d.stage({ root: 'harm', target: 'free', mode: 'race', bots: 4 });
    if (bo) d.boardOnly(true);
    const { mira, juno, ravi, kai } = d.P;
    d.add(mira, 'farm'); d.add(juno, 'hare'); d.add(ravi, 'warm');
    d.add(mira, 'firm'); d.add(juno, 'hire'); d.add(ravi, 'ward'); d.add(kai, 'form', 'farm');
  }, boardOnly);
  for (const w of ['hard', 'herd', 'heed']) { await D(page, (w) => window.__director.add('you', w), w); await wait(page, 500); }
  await D(page, () => {
    const d = window.__director;
    d.add(d.P.kai, 'card', 'hard');
    d.cursor(d.P.mira, 'firm'); d.cursor(d.P.juno, 'hire'); d.cursor(d.P.ravi, 'ward'); d.cursor(d.P.kai, 'card');
    d.select('heed');
  });
  await wait(page, 700); // let every word finish growing into place
}

async function phoneShots(browser) {
  const raws = [];
  const { ctx, page } = await newGamePage(browser, { viewport: { width: 400, height: 720 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await boot(page);
  // 1 hero: busy race tree + your combo pop
  await heroTree(page);
  await D(page, () => window.__director.add('you', 'herb', 'herd')); // fresh ×4 combo pop for the hero frame
  await wait(page, 450);
  raws.push(await shot(page, '1-hero'));
  // 2 the 2-tap swap (keyboard visible)
  await D(page, () => window.__director.boardOnly(false));
  await wait(page, 700);
  await D(page, () => document.querySelector('.tile[data-i="0"]').click());
  await wait(page, 500);
  raws.push(await shot(page, '2-swap'));
  await D(page, () => { document.querySelector('.tile[data-i="0"]').click(); window.__director.boardOnly(true); });
  await wait(page, 700);
  // 4 combo + bridge (captured before 3 to keep the combo alive)
  await D(page, () => window.__director.add('you', 'feed'));
  await wait(page, 260);
  const comboShot = await shot(page, '4-combo');
  // 3 rival one letter from the Crown
  await wait(page, 900);
  await D(page, () => { const d = window.__director; d.add(d.P.juno, 'fled', 'feed'); });
  await wait(page, 700);
  await D(page, () => { const d = window.__director; d.add(d.P.juno, 'flee'); d.cursor(d.P.juno, 'flee'); d.cursor(d.P.mira, 'fled'); d.select('flee'); });
  await wait(page, 700);
  raws.push(await shot(page, '3-race'));
  raws.push(comboShot);
  // 5 win: steal the winning branch
  await D(page, () => { window.__director.noDock(true); window.__director.add('you', 'free', 'flee'); });
  await wait(page, 1300);
  raws.push(await shot(page, '5-win'));
  await D(page, () => window.__director.noDock(false));
  // 6 forest run banner
  await D(page, () => {
    const d = window.__director;
    d.stage({ root: 'cold', target: 'warm', mode: 'solo', bots: 0, difficulty: 'easy', kind: 'run', time: 75,
      run: { index: 0, bankMs: 75000, score: 1240, solved: 4, words: 22, bestCombo: 4, bridges: 6 } });
    d.boardOnly(true);
  });
  for (const w of ['cord', 'word', 'ward']) { await D(page, (w) => window.__director.add('you', w), w); await wait(page, 350); }
  await D(page, () => { window.__director.noDock(true); window.__director.add('you', 'warm'); });
  await wait(page, 450);
  raws.push(await shot(page, '6-run'));
  await ctx.close();

  // 7 simple words (home) and 8 campaign progress
  const { ctx: c2, page: p2 } = await newGamePage(browser, { viewport: { width: 400, height: 720 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const progress = {};
  ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'm1', 'm2', 'm3', 'm4'].forEach((id, i) => { progress[id] = { stars: i % 4 === 3 ? 2 : 3, best: 40000 }; });
  await boot(p2, { vocab: 'simple', progress, best: { run: 3480 }, daily: {} });
  await wait(p2, 1600); // hero animation
  raws.push(await shot(p2, '7-simple'));
  await p2.click('[data-go=campaign]');
  await wait(p2, 500);
  await p2.evaluate(() => { const c = document.querySelector('#screen-campaign'); c.scrollTop = 0; });
  await wait(p2, 200);
  raws.push(await shot(p2, '8-campaign'));
  await c2.close();
  return raws;
}

async function shot(page, name) {
  const file = path.join(RAW, `phone-${name}.png`);
  await page.screenshot({ path: file });
  console.log('raw', name);
  return file;
}

/** Store screenshot: brand background, headline, gameplay in a phone frame. */
async function compose(browser, rawFile, [head, sub], out, { w = 1080, h = 1920 } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const img = 'data:image/png;base64,' + fs.readFileSync(rawFile).toString('base64');
  await page.setContent(`<style>${FONTS}
    html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
    body{background:radial-gradient(1100px 900px at 50% 105%,#245a49 0%,transparent 60%),radial-gradient(900px 700px at 50% -10%,#1d3a55 0%,transparent 60%),#0d1f1b;
      font-family:Nunito,sans-serif;color:#eaf5ee;display:flex;flex-direction:column;align-items:center}
    .cap{margin-top:${Math.round(h * 0.04)}px;height:${Math.round(h * 0.15)}px;display:flex;flex-direction:column;justify-content:center;text-align:center;padding:0 60px}
    h1{margin:0;font-family:Fredoka;font-weight:700;font-size:${Math.round(w * 0.078)}px;line-height:1.05;letter-spacing:-1px}
    h1 em{font-style:normal;color:#ffd76a}
    p{margin:${Math.round(h * 0.012)}px 0 0;font-size:${Math.round(w * 0.037)}px;font-weight:800;color:#a9cbbf}
    .phone{margin-top:${Math.round(h * 0.025)}px;width:${Math.round(w * 0.76)}px;aspect-ratio:400/720;border-radius:${Math.round(w * 0.06)}px;padding:${Math.round(w * 0.016)}px;
      background:#050d0b;box-shadow:0 0 0 3px rgba(201,230,214,.18),0 40px 90px rgba(0,0,0,.6),0 0 120px rgba(94,230,168,.12)}
    .phone img{width:100%;height:100%;border-radius:${Math.round(w * 0.047)}px;display:block;object-fit:cover}
    .leaf{position:absolute;width:${Math.round(w * 0.18)}px;opacity:.18}
  </style>
  <div class="cap"><h1>${head}</h1><p>${sub}</p></div>
  <div class="phone"><img src="${img}"></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out });
  await page.close();
  console.log('composed', path.relative(ROOT, out));
}

async function featureGraphic(browser) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
  const icon = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'assets/icon-only.png')).toString('base64');
  const card = (word, color, x, y, extra = '') => `<g transform="translate(${x} ${y})" ${extra}><rect x="-62" y="-24" width="124" height="48" rx="13" fill="#f6efe2" stroke="${color}" stroke-width="4"/><text y="10" text-anchor="middle" font-family="Fredoka" font-weight="600" font-size="26" letter-spacing="7" fill="#2a2018">${word}</text></g>`;
  await page.setContent(`<style>${FONTS}html,body{margin:0;width:1024px;height:500px;overflow:hidden}
    body{background:radial-gradient(700px 500px at 75% 110%,#245a49,transparent 65%),radial-gradient(600px 400px at 10% -20%,#1d3a55,transparent 60%),#0d1f1b;font-family:Nunito}
    .l{position:absolute;left:70px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:14px;width:470px}
    .brand{display:flex;align-items:center;gap:18px}
    .brand img{width:96px;height:96px;border-radius:22px;box-shadow:0 10px 30px rgba(0,0,0,.45)}
    h1{margin:0;font-family:Fredoka;font-weight:700;font-size:78px;color:#eaf5ee;letter-spacing:-2px;line-height:1}
    h1 span{color:#5ee6a8}
    p{margin:0;font-size:29px;font-weight:800;color:#cfe3d9;line-height:1.25}
    p em{font-style:normal;color:#ffd76a}
    svg{position:absolute;right:30px;top:20px}
  </style>
  <div class="l"><div class="brand"><img src="${icon}"><h1>Word<br><span>Tree</span></h1></div>
    <p>Change <em>one letter.</em><br>Grow the tree. Reach the Crown.</p></div>
  <svg width="460" height="460" viewBox="0 0 460 460">
    <g fill="none" stroke-width="5" stroke-linecap="round">
      <path d="M230 400 C230 360 140 360 140 330" stroke="#5ee6a8"/><path d="M230 400 C230 360 340 360 340 330" stroke="#ff8fab"/>
      <path d="M140 300 C140 260 70 260 70 220" stroke="#7cc8ff"/><path d="M140 300 C140 260 205 260 205 220" stroke="#5ee6a8"/>
      <path d="M340 300 L345 220" stroke="#ff8fab"/><path d="M205 190 C205 150 230 150 230 130" stroke="#ffd76a" stroke-width="7"/>
      <path d="M230 90 L230 60" stroke="#ffd76a" stroke-width="7"/>
    </g>
    <defs><radialGradient id="cg"><stop offset="0" stop-color="#ffd76a" stop-opacity=".35"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient></defs>
    <circle cx="230" cy="40" r="95" fill="url(#cg)"/>
    ${card('HARM', '#c9a27e', 230, 420)}${card('HARD', '#5ee6a8', 140, 315)}${card('FARM', '#ff8fab', 340, 315)}
    ${card('HARE', '#7cc8ff', 70, 205)}${card('HERD', '#5ee6a8', 205, 205)}${card('FIRM', '#ff8fab', 345, 205)}
    ${card('FLEE', '#5ee6a8', 230, 112)}
    <g transform="translate(230 38)"><rect x="-66" y="-26" width="132" height="52" rx="14" fill="#fff3c4" stroke="#ffd76a" stroke-width="5" stroke-dasharray="9 6"/><text y="11" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="28" letter-spacing="7" fill="#2a2018">FREE</text></g>
  </svg>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(IMG, 'featureGraphic.png') });
  await page.close();
  console.log('feature graphic');
}

async function tabletShots(browser) {
  for (const [dir, dpr] of [['sevenInchScreenshots', 1.5], ['tenInchScreenshots', 2]]) {
    const { ctx, page } = await newGamePage(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: dpr });
    await boot(page);
    await heroTree(page);
    await wait(page, 150);
    await page.screenshot({ path: path.join(IMG, dir, '1.png') });
    await D(page, () => { const d = window.__director; d.add('you', 'feed'); });
    await wait(page, 250);
    await page.screenshot({ path: path.join(IMG, dir, '2.png') });
    await D(page, () => { const d = window.__director; d.add(d.P.juno, 'fled', 'feed'); d.add(d.P.juno, 'flee'); });
    await wait(page, 600);
    await D(page, () => { window.__director.noDock(true); window.__director.add('you', 'free', 'flee'); });
    await wait(page, 1100);
    await page.screenshot({ path: path.join(IMG, dir, '3.png') });
    await ctx.close();
    console.log('tablet', dir);
  }
}

(async () => {
  const browser = await chromium.launch();
  const only = process.argv[2];
  if (!only || only === 'phone') {
    const raws = await phoneShots(browser);
    for (let i = 0; i < raws.length; i++) {
      await compose(browser, raws[i], CAPTIONS[i], path.join(IMG, 'phoneScreenshots', `${i + 1}.png`));
    }
    // Social square + story crops from the strongest frames.
    await compose(browser, raws[0], CAPTIONS[0], path.join(SOCIAL, 'post-1080x1350-hero.png'), { w: 1080, h: 1350 });
    await compose(browser, raws[4], CAPTIONS[4], path.join(SOCIAL, 'post-1080x1350-win.png'), { w: 1080, h: 1350 });
  }
  if (!only || only === 'feature') await featureGraphic(browser);
  if (!only || only === 'tablet') await tabletShots(browser);
  await browser.close();
})();
