// Renders the app icon + splash PNGs in assets/ (used by @capacitor/assets for the Android build)
// from the logo masters in marketing/brand/logo/final/ (built by scripts/brand/build-logo.py).
// Run: npm run build:icons   (needs Playwright + Chromium)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const FINAL = path.join(ROOT, 'marketing/brand/logo/final');
const out = path.join(ROOT, 'assets');
fs.mkdirSync(out, { recursive: true });
const svg = (f) => fs.readFileSync(path.join(FINAL, f), 'utf8').replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%"');

// Splash: the brand sunrise with the stacked lockup (cream variant on the night-green game background
// would clash with the warm icon, so the splash continues the icon's sunrise into the app).
const splash = `<div style="width:100%;height:100%;background:linear-gradient(#FFB25B,#FF6F5B);display:grid;place-items:center">
  <div style="width:34%;aspect-ratio:1">${svg('wordtree-symbol.svg')}</div></div>`;

const jobs = {
  'icon-only.png': [1024, svg('wordtree-icon.svg')],
  'icon-foreground.png': [1024, svg('wordtree-icon-foreground.svg')],
  'icon-background.png': [1024, svg('wordtree-icon-background.svg')],
  'splash.png': [2732, splash],
  'splash-dark.png': [2732, splash],
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, [size, html]] of Object.entries(jobs)) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;width:${size}px;height:${size}px;background:transparent}</style>${html}`);
    await page.screenshot({ path: path.join(out, file), omitBackground: true });
    console.log('wrote assets/' + file);
  }
  await browser.close();
})();
