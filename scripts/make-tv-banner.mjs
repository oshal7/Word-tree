// Renders the Android TV home-screen banner from the brand SVGs (run locally, outputs are committed):
//   resources/tv/banner.png                          320×180 — app banner (res/drawable-xhdpi/tv_banner.png)
//   fastlane/metadata/android/en-US/images/tvBanner.png  1280×720 — Play Store TV banner
// Usage: node scripts/make-tv-banner.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync } from 'node:fs';

const svg = (f) => 'data:image/svg+xml;base64,' + readFileSync(new URL(`../icons/${f}`, import.meta.url)).toString('base64');
const html = `<!doctype html><html><body style="margin:0">
<div id="b" style="width:320px;height:180px;background:#FF8F5B;display:flex;align-items:center;justify-content:center;gap:4px;overflow:hidden">
  <img src="${svg('wordtree-symbol.svg')}" style="width:104px;height:104px;margin-left:-8px">
  <img src="${svg('wordtree-wordmark-ink.svg')}" style="width:174px">
</div></body></html>`;

const browser = await chromium.launch();
for (const [scale, out] of [[1, 'resources/tv/banner.png'], [4, 'fastlane/metadata/android/en-US/images/tvBanner.png']]) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale });
  await page.setContent(html);
  await page.locator('#b').screenshot({ path: new URL(`../${out}`, import.meta.url).pathname });
  console.log('wrote', out);
}
await browser.close();
