// Background music: five looping layers of one original piece ("Curious Fox", a playful puzzle-detective
// theme made by scripts/music/make-music.py), started together and mixed live so the music follows the game:
//   menu  → the calm version: harp, soft pizzicato bass, the theme on clarinet
//   game  → upright bass, pizzicato and harp ("bed") with woodblock ticks ("groove"); the flute theme
//           joins as the tree nears the Crown; driving strings, snare and bells ("rush") take over
//           in the last 30 seconds or one letter from the Crown.
// Files are loaded only once the player has tapped something (browsers need a gesture for sound).
import { store } from './storage.js';
import { audioContext } from './audio.js';

const LAYERS = ['menu', 'bed', 'groove', 'melody', 'rush'];
const LOOP = 1628308 / 44100; // seconds (16 bars at 104 BPM) — must match make-music.py
const PRE = 0.5;   // pre-roll in each file
const VOLUME = 0.25; // background: quiet enough to think over
const GAME_VOLUME = 0.85; // a touch quieter again while you're solving
const SCENES = {
  menu: { menu: 1, bed: 0, groove: 0, melody: 0, rush: 0 },
  game: { menu: 0, bed: 1, groove: 1, melody: 0, rush: 0 },
};

let ctx = null, master = null, gains = {}, started = false, loading = null;
let scene = 'menu', drive = { melody: 0, rush: 0 }, ducked = false, dipped = false, dipTimer = 0;

const enabled = () => store.get().music !== false;

function decode(buf) {
  return new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p?.then) p.then(res, rej); });
}

async function boot() {
  ctx = audioContext();
  if (!ctx) return;
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const buffers = await Promise.all(LAYERS.map(async (k) => {
    const r = await fetch(new URL(`../audio/music-${k}.mp3`, import.meta.url));
    if (!r.ok) throw new Error('music ' + r.status);
    return decode(await r.arrayBuffer());
  }));
  const at = ctx.currentTime + 0.1;
  LAYERS.forEach((k, i) => {
    const g = gains[k] = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    const src = ctx.createBufferSource();
    src.buffer = buffers[i];
    src.loop = true;
    src.loopStart = PRE;
    src.loopEnd = Math.min(buffers[i].duration, PRE + LOOP);
    src.connect(g);
    src.start(at, PRE); // all layers start on the same sample, so they stay in lockstep
  });
  started = true;
  apply(2.5);
}

/** Fade every layer toward where the current scene wants it. */
function apply(fade = 1.2) {
  if (!started) return;
  const t = ctx.currentTime;
  const want = SCENES[scene] || SCENES.menu;
  for (const k of LAYERS) {
    const v = scene === 'game' && (k === 'melody' || k === 'rush') ? drive[k] : want[k];
    gains[k].gain.setTargetAtTime(v, t, fade / 3);
  }
  const vol = enabled() ? VOLUME * (scene === 'game' ? GAME_VOLUME : 1) * (ducked ? 0.35 : 1) * (dipped ? 0.3 : 1) : 0;
  master.gain.setTargetAtTime(vol, t, fade / 3);
}

export const music = {
  /** Call on any user gesture: the first one loads and starts the music (if it's switched on). */
  unlock() {
    if (!enabled() || loading) { if (ctx?.state === 'suspended' && !document.hidden) ctx.resume(); return; }
    loading = boot().catch(() => { loading = null; });
  },
  /** 'menu' or 'game'. */
  scene(name) {
    if (scene === name) return;
    scene = name;
    if (name === 'game') drive = { melody: 0, rush: 0 };
    apply(name === 'game' ? 1.5 : 2.5);
  },
  /** In game: how close the tree is (0..1) and whether it's the final stretch. */
  drive({ progress = 0, rush = false }) {
    const melody = progress > 0 ? 0.6 + 0.4 * progress : 0;
    const r = rush ? 0.75 : 0; // the final-stretch layer lifts the energy without shouting
    if (Math.abs(melody - drive.melody) < 0.04 && r === drive.rush) return;
    drive = { melody, rush: r };
    apply(2);
  },
  /** Step back for a few seconds so a celebration (or a loss) sting can be heard. */
  dip(seconds = 2.5) {
    if (!started) return;
    clearTimeout(dipTimer);
    dipped = true; apply(0.25);
    dipTimer = setTimeout(() => { dipped = false; apply(2.5); }, seconds * 1000);
  },
  /** Quieter while paused / a dialog is up. */
  duck(on) { if (ducked !== on) { ducked = on; apply(0.6); } },
  /** Settings switch. */
  setEnabled(on) {
    store.set({ music: on });
    if (on) { this.unlock(); apply(1); } else apply(0.5);
  },
  get enabled() { return enabled(); },
  /** For tests: what's playing. */
  get state() { return { started, scene, drive, dipped, ctx: ctx?.state, gains: Object.fromEntries(LAYERS.map(k => [k, +(gains[k]?.gain.value ?? 0).toFixed(2)])), master: +(master?.gain.value ?? 0).toFixed(2) }; },
};

// Pause with the app / tab.
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend?.(); else if (enabled() || store.get().sound) ctx.resume?.();
});
