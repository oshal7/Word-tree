// Records the ad cuts from real gameplay (CDP screencast), synthesizes a synced soundtrack
// and encodes MP4s into marketing/video/.
// Usage: npm start   (serves the game on :8080), then
//        node scripts/marketing/record-ads.cjs [format] [cut]
//        format: vertical | landscape | square (default: all) · cut: 30 | 15 | 6 (default: all)
// Needs Playwright + Chromium, ffmpeg and python3 + numpy.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const BASE = process.env.WT_URL || 'http://localhost:8080/';
const OUT = path.join(ROOT, 'marketing/video');
const TMP = process.env.WT_TMP || path.join(require('os').tmpdir(), 'wordtree-ads');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const FORMATS = {
  vertical:  { vw: 360, vh: 640, dpr: 3, touch: true,  orient: 'v', vars: { '--cap-size': '31px', '--cap-top': '84px', '--cap-space': '96px', '--end-icon': '150px', '--end-title': '52px', '--end-sub': '19px', '--end-pill': '22px', '--end-small': '12px' } },
  landscape: { vw: 960, vh: 540, dpr: 2, touch: false, orient: null, vars: { '--cap-size': '40px', '--cap-top': '74px', '--cap-space': '58px', '--end-icon': '130px', '--end-title': '56px', '--end-sub': '22px', '--end-pill': '22px', '--end-small': '13px' } },
  square:    { vw: 540, vh: 540, dpr: 2, touch: true,  orient: null, vars: { '--cap-size': '32px', '--cap-top': '76px', '--cap-space': '88px', '--end-icon': '120px', '--end-title': '48px', '--end-sub': '18px', '--end-pill': '20px', '--end-small': '11px' } },
};
const CUTS = { 30: 30, 15: 15, 6: 6 };
const FPS = 30;

async function record(browser, fmtName, cut) {
  const f = FORMATS[fmtName];
  const W = f.vw * f.dpr, H = f.vh * f.dpr;
  const ctx = await browser.newContext({ viewport: { width: f.vw, height: f.vh }, deviceScaleFactor: f.dpr, isMobile: f.touch, hasTouch: f.touch });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  page.on('console', (m) => { if (m.type() === 'warning') console.log('console:', m.text()); });
  await page.goto(BASE + '?ad=1');
  await page.evaluate(() => localStorage.setItem('wordtree.v1', JSON.stringify({ name: 'You', sound: false, haptics: false })));
  await page.goto(BASE + '?ad=2');
  await page.addScriptTag({ content: read('marketing/tools/director.js') });
  await page.addScriptTag({ content: read('marketing/tools/cuts.js') });
  await page.evaluate(([v, o]) => { window.__forceOrient = o; window.__director.adMode(v); }, [f.vars, f.orient]);
  await page.waitForTimeout(500);

  // Screencast: frames arrive whenever the page repaints, each with a wall-clock timestamp.
  const client = await ctx.newCDPSession(page);
  const frames = [];
  client.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    frames.push({ data, ts: metadata.timestamp });
    try { await client.send('Page.screencastFrameAck', { sessionId }); } catch { /* closing */ }
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await page.waitForTimeout(300);
  const wall0 = await page.evaluate(async (cut) => {
    const d = window.__director;
    await window.__cuts[cut](d);
    return d.wall0; // set by begin() inside the cut (after any off-camera setup)
  }, String(cut));
  await page.waitForTimeout(200);
  await client.send('Page.stopScreencast');
  const events = await page.evaluate(() => window.__director.events);
  await ctx.close();

  // Frames → constant-rate video via a concat list with per-frame durations.
  const dir = path.join(TMP, `${fmtName}-${cut}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const dur = CUTS[cut];
  const kept = frames.filter((fr) => fr.ts >= wall0 - 0.04).sort((a, b) => a.ts - b.ts);
  let list = '';
  kept.forEach((fr, i) => {
    const file = path.join(dir, `f${String(i).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(fr.data, 'base64'));
    const start = Math.max(0, fr.ts - wall0);
    const next = i + 1 < kept.length ? Math.max(0, kept[i + 1].ts - wall0) : dur;
    if (next <= 0) return; // frame fully before t=0
    const d = Math.min(next, dur) - start;
    if (d <= 0) return;
    list += `file '${file}'\nduration ${d.toFixed(4)}\n`;
  });
  const last = list.trim().split('\n').filter((l) => l.startsWith('file')).pop();
  list += `${last}\n`; // concat demuxer needs the last file repeated
  fs.writeFileSync(path.join(dir, 'list.txt'), list);
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ duration: dur, events }, null, 1));
  const fpsReal = (kept.length / dur).toFixed(1);
  console.log(`${fmtName} ${cut}s: ${kept.length} frames (~${fpsReal} fps captured), ${events.length} events`);

  // Soundtrack synced to the logged events.
  const wav = path.join(dir, 'audio.wav');
  execFileSync('python3', [path.join(__dirname, 'make-audio.py'), path.join(dir, 'events.json'), wav, String(cut)], { stdio: 'inherit' });

  const out = path.join(OUT, `wordtree-${fmtName}-${cut}s.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-i', wav,
    '-vf', `fps=${FPS},scale=${W}:${H}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-profile:v', 'high', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '192k', '-t', String(dur), out]);
  console.log('wrote', path.relative(ROOT, out), (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
}

(async () => {
  const [fmtArg, cutArg] = process.argv.slice(2);
  const fmts = fmtArg && fmtArg !== 'all' ? [fmtArg] : Object.keys(FORMATS);
  const cuts = cutArg ? [cutArg] : Object.keys(CUTS);
  const browser = await chromium.launch({ args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  for (const f of fmts) for (const c of cuts) await record(browser, f, c);
  await browser.close();
})();
