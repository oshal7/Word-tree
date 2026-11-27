// Renders the app icon + splash PNGs in assets/ (used by @capacitor/assets for the Android build).
// Run: node scripts/make-icons.cjs   (needs Playwright + Chromium, dev-only)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });

// The tree mark: Root → two branches → golden Crown.
const mark = (s) => `
  <g transform="translate(${s / 2} ${s / 2}) scale(${s / 1024})">
    <g fill="none" stroke-linecap="round" stroke-width="34">
      <path d="M0 250 C0 150 -170 150 -170 40" stroke="#5ee6a8"/>
      <path d="M0 250 C0 150 170 150 170 40" stroke="#ff8fab"/>
      <path d="M-170 -10 C-170 -120 0 -110 0 -200" stroke="#ffd76a"/>
    </g>
    <rect x="-120" y="215" width="240" height="110" rx="34" fill="#f6efe2" stroke="#c9a27e" stroke-width="16"/>
    <circle cx="-170" cy="20" r="72" fill="#5ee6a8"/>
    <circle cx="170" cy="20" r="72" fill="#ff8fab"/>
    <circle cx="0" cy="-250" r="96" fill="#ffd76a"/>
    <path d="M-52 -222 L-60 -292 L-26 -258 L0 -304 L26 -258 L60 -292 L52 -222 Z" fill="#8a5a00" opacity=".6" stroke-linejoin="round"/>
    <circle cx="-60" cy="-296" r="9" fill="#8a5a00" opacity=".6"/><circle cx="0" cy="-308" r="9" fill="#8a5a00" opacity=".6"/><circle cx="60" cy="-296" r="9" fill="#8a5a00" opacity=".6"/>
  </g>`;

const bg = (s) => `<radialGradient id="g" cx="50%" cy="60%" r="70%"><stop offset="0" stop-color="#1d4a3c"/><stop offset="1" stop-color="#0d1f1b"/></radialGradient>
  <rect width="${s}" height="${s}" fill="url(#g)"/>`;

const svgs = {
  'icon-only.png': [1024, `${bg(1024)}${mark(1024)}`],
  // Adaptive icon: foreground must sit inside the central safe zone (~66%).
  'icon-foreground.png': [1024, `<g transform="translate(512 512) scale(.62) translate(-512 -512)">${mark(1024)}</g>`],
  'icon-background.png': [1024, `<rect width="1024" height="1024" fill="#0f2621"/>`],
  'splash.png': [2732, `<rect width="2732" height="2732" fill="#0d1f1b"/><g transform="translate(1366 1250) scale(.55) translate(-1366 -1366)">${mark(2732)}</g>
     <text x="1366" y="1900" text-anchor="middle" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="190" fill="#eaf5ee">Word <tspan fill="#5ee6a8">Tree</tspan></text>`],
};
svgs['splash-dark.png'] = svgs['splash.png'];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(__dirname, '..', 'css', 'fonts', f)).toString('base64');
  for (const [file, [size, body]] of Object.entries(svgs)) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>@font-face{font-family:Fredoka;src:url(${font('fredoka-latin.woff2')});font-weight:300 700}
      html,body{margin:0;background:transparent}</style>
      <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs></defs>${body}</svg>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, file), omitBackground: true });
    console.log('wrote assets/' + file);
  }
  await browser.close();
})();
