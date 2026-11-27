// Renders the banner / social collateral set into marketing/graphics/banners/ from the brand masters
// (marketing/brand/logo/final) and a real gameplay capture (marketing/graphics/raw/phone-1-hero.png).
// Run: node scripts/marketing/make-banners.cjs   (needs Playwright + Chromium)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'marketing/graphics/banners');
fs.mkdirSync(OUT, { recursive: true });
const b64 = (f) => 'data:' + (f.endsWith('.svg') ? 'image/svg+xml' : 'image/png') + ';base64,' + fs.readFileSync(path.join(ROOT, f)).toString('base64');
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(ROOT, 'css/fonts', f)).toString('base64');
const FONTS = `@font-face{font-family:Fredoka;src:url(${font('fredoka-latin.woff2')});font-weight:300 700}@font-face{font-family:Nunito;src:url(${font('nunito-latin.woff2')});font-weight:200 1000}`;
const ICON = b64('assets/icon-only.png');
const LOCKUP = b64('marketing/brand/logo/final/wordtree-lockup-horizontal-ink.svg');
const STACKED = b64('marketing/brand/logo/final/wordtree-lockup-stacked-ink.svg');
const WORDMARK = b64('marketing/brand/logo/final/wordtree-wordmark-ink.svg');
const SHOT = b64('marketing/graphics/raw/phone-1-hero.png');

const HEAD = 'Change <em>one letter.</em>';
const SUB = 'Grow the tree. Reach the Crown.';

// [file, width, height, layout, options]
const SET = [
  // Google display / App campaigns
  ['display-300x250', 300, 250, 'box'], ['display-336x280', 336, 280, 'box'],
  ['display-728x90', 728, 90, 'strip'], ['display-320x50', 320, 50, 'tiny'], ['display-320x100', 320, 100, 'strip'],
  ['display-160x600', 160, 600, 'tower'], ['display-300x600', 300, 600, 'tall'],
  ['display-1200x628', 1200, 628, 'wide'], ['display-1200x1200', 1200, 1200, 'square'],
  // Social
  ['social-x-header-1500x500', 1500, 500, 'wide', { cta: false }],
  ['social-youtube-banner-2560x1440', 2560, 1440, 'youtube'],
  ['social-facebook-cover-1640x624', 1640, 624, 'wide', { cta: false }],
  ['social-instagram-post-1080x1080', 1080, 1080, 'square'],
  ['social-instagram-story-1080x1920', 1080, 1920, 'tall'],
  ['social-avatar-800x800', 800, 800, 'avatar'],
];

const phone = (h, tilt = 6) => `<div class="phone" style="height:${h}px;width:${h * 0.555}px;transform:rotate(${tilt}deg)"><img src="${SHOT}"></div>`;
const cta = (fs) => `<div class="cta" style="font-size:${fs}px">Play free</div>`;

function layout(kind, w, h, opt = {}) {
  const u = Math.min(w, h);
  switch (kind) {
    case 'tiny': return `<div class="row" style="gap:10px;padding:0 10px"><img src="${ICON}" style="height:36px;border-radius:8px"><img src="${WORDMARK}" style="height:22px"><span style="flex:1"></span>${cta(14)}</div>`;
    case 'strip': {
      const narrow = w < 500;
      return `<div class="row" style="gap:${narrow ? 10 : h * .18}px;padding:0 ${narrow ? 12 : h * .22}px"><img src="${ICON}" style="height:${h * (narrow ? .6 : .74)}px;border-radius:${h * .16}px">
        <div style="min-width:0"><img src="${WORDMARK}" style="height:${h * (narrow ? .24 : .34)}px;display:block">
        <p style="font-size:${narrow ? h * .16 : h * .19}px;margin-top:${h * .05}px;white-space:nowrap">${HEAD}${narrow ? '' : ' ' + SUB}</p></div>
        <span style="flex:1"></span>${cta(narrow ? h * .13 : h * .19)}</div>`;
    }
    case 'box': return `<div class="col" style="gap:${h * .05}px"><img src="${LOCKUP}" style="width:${w * .78}px"><p style="font-size:${h * .085}px;text-align:center">${HEAD}<br>${SUB}</p>${cta(h * .075)}</div>`;
    case 'tower': return `<div class="col" style="gap:18px;padding:18px 0"><img src="${ICON}" style="width:96px;border-radius:22px"><img src="${WORDMARK}" style="width:130px"><p style="font-size:17px;text-align:center">${HEAD}</p>${phone(250, 0)}${cta(16)}</div>`;
    case 'tall': return `<div class="col" style="gap:${h * .025}px"><img src="${LOCKUP}" style="width:${w * .8}px"><p style="font-size:${w * .062}px;text-align:center">${HEAD}<br>${SUB}</p>${phone(h * .5, 4)}${cta(w * .06)}</div>`;
    case 'square': return `<div class="row" style="padding:0 ${w * .07}px;gap:${w * .04}px"><div class="col" style="align-items:flex-start;flex:1;gap:${h * .035}px"><img src="${ICON}" style="width:${w * .2}px;border-radius:22%"><img src="${WORDMARK}" style="width:${w * .44}px"><p style="font-size:${w * .045}px">${HEAD}<br>${SUB}</p>${cta(w * .04)}</div>${phone(h * .78, 6)}</div>`;
    case 'wide': return `<div class="row" style="padding:0 ${w * .06}px;gap:${w * .03}px"><div class="col" style="align-items:flex-start;flex:1;gap:${h * .05}px"><img src="${LOCKUP}" style="width:${Math.min(w * .42, h * 1.2)}px"><p style="font-size:${h * .075}px">${HEAD} ${SUB}</p>${opt.cta === false ? '<div class="tags"><span>Free</span><span>Offline</span><span>No ads</span></div>' : cta(h * .065)}</div>${phone(h * .86, 6)}</div>`;
    case 'youtube': // keep everything inside the 1546×423 safe area (centre)
      return `<div class="row" style="justify-content:center;gap:60px"><img src="${ICON}" style="height:300px;border-radius:66px"><div class="col" style="align-items:flex-start;gap:22px"><img src="${WORDMARK}" style="height:120px"><p style="font-size:46px">${HEAD} ${SUB}</p></div></div>`;
    case 'avatar': return `<div class="col"><img src="${ICON}" style="width:${u}px;height:${u}px"></div>`;
  }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, w, h, kind, opt] of SET) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<style>${FONTS}
      html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
      body{background:radial-gradient(${w * .5}px ${h * .6}px at 28% 40%,rgba(255,255,255,.24),transparent 70%),linear-gradient(135deg,#FFB25B,#FF6F5B);font-family:Nunito,sans-serif;color:#4A2412}
      .row{display:flex;align-items:center;width:100%;height:100%;box-sizing:border-box}
      .col{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;box-sizing:border-box}
      .row .col{width:auto;height:auto}
      p{margin:0;font-weight:800;line-height:1.25} p em{font-style:normal;color:#1B6B47}
      .cta{font-family:Fredoka;font-weight:700;color:#fff;background:linear-gradient(#2FA65A,#1B6B47);padding:.5em 1.3em;border-radius:999px;box-shadow:0 .25em 0 #124B32;white-space:nowrap}
      .phone{border-radius:9%/5%;padding:1.6%;background:#0b1512;box-shadow:0 20px 50px rgba(90,30,5,.35);flex:none;box-sizing:border-box}
      .phone img{width:100%;height:100%;object-fit:cover;object-position:top;border-radius:8%/4.5%}
      .tags{display:flex;gap:10px}.tags span{background:rgba(255,255,255,.32);font-weight:800;font-size:${Math.round(h * .05)}px;padding:.35em .9em;border-radius:99px}
    </style>${layout(kind, w, h, opt)}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(80);
    await page.screenshot({ path: path.join(OUT, file + '.png') });
    console.log('banner', file);
  }
  await browser.close();
})();
