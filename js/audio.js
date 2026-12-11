// Sound effects: short samples in the soundtrack's own instruments and key (scripts/music/make-sfx.py),
// loaded after the first tap; tiny synthesized tones stand in until they're ready (or if loading fails).
import { store } from './storage.js';

let ctx = null;
// Every effect goes through one quiet bus: present, but never louder than your own thinking.
const SFX_VOLUME = 0.6;
let out = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    out = ctx.createGain(); out.gain.value = SFX_VOLUME; out.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** The shared AudioContext (sound effects and music), created on first use. */
export const audioContext = () => ac();

function tone(freq, { dur = 0.12, type = 'sine', vol = 0.18, delay = 0, slide = 0 } = {}) {
  if (!store.get().sound) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}

// ---------- samples ----------
const SAMPLES = ['place0', 'place1', 'place2', 'place3', 'place4', 'other', 'reject', 'hint', 'hint2', 'oneaway', 'win', 'lose', 'go', 'tick'];
const buffers = {};
let loadingSamples = null;
function decode(a, buf) {
  return new Promise((res, rej) => { const p = a.decodeAudioData(buf, res, rej); if (p?.then) p.then(res, rej); });
}
function loadSamples() {
  const a = ac(); if (!a || loadingSamples) return;
  loadingSamples = Promise.all(SAMPLES.map(async (k) => {
    try {
      const r = await fetch(new URL(`../audio/sfx-${k}.mp3`, import.meta.url));
      if (r.ok) buffers[k] = await decode(a, await r.arrayBuffer());
    } catch { /* keep the synth fallback */ }
  }));
}
/** Play a sample; false if it isn't loaded yet (the caller then uses its synth fallback). */
function sample(name, vol = 1) {
  if (!store.get().sound) return true;
  const a = ac(), b = buffers[name];
  if (!a || !b) return false;
  const src = a.createBufferSource(), g = a.createGain();
  src.buffer = b; g.gain.value = vol;
  src.connect(g).connect(out);
  src.start();
  return true;
}

const SCALE = [587.33, 659.25, 783.99, 880, 987.77, 1174.66]; // D E G A B D — D dorian pentatonic, the music's key
export const sfx = {
  unlock: () => { ac(); loadSamples(); },
  /** A word grew; heat 0..1 = how close it is to the Crown (higher = brighter, higher pitch). */
  place: (heat = 0) => { if (sample('place' + Math.round(Math.max(0, Math.min(1, heat)) * 4))) return; const f = SCALE[Math.min(SCALE.length - 1, Math.round(heat * 5))]; tone(f, { type: 'triangle', dur: 0.16, vol: 0.2 }); tone(f * 2, { dur: 0.08, vol: 0.05, delay: 0.02 }); },
  other: () => sample('other') || tone(392, { type: 'sine', dur: 0.09, vol: 0.06 }),
  reject: () => { if (!sample('reject')) tone(330, { type: 'triangle', dur: 0.1, vol: 0.08, slide: 0.85 }); },
  hint: (second = false) => { if (sample(second ? 'hint2' : 'hint')) return; tone(880, { dur: 0.25, vol: 0.1 }); tone(1396.9, { dur: 0.35, vol: 0.07, delay: 0.1 }); },
  power: () => { tone(660, { type: 'triangle', dur: 0.1, vol: 0.12 }); tone(990, { type: 'triangle', dur: 0.14, vol: 0.1, delay: 0.07 }); },
  prune: () => tone(300, { type: 'sawtooth', dur: 0.2, vol: 0.06, slide: 0.5 }),
  tick: () => sample('tick') || tone(1200, { dur: 0.03, vol: 0.05 }),
  go: () => sample('go') || tone(784, { type: 'triangle', dur: 0.25, vol: 0.18 }),
  count: () => tone(523, { type: 'triangle', dur: 0.12, vol: 0.12 }),
  combo: (n) => { const f = SCALE[Math.min(SCALE.length - 1, n)] * 2; tone(f, { type: 'triangle', dur: 0.09, vol: 0.08, delay: 0.05 }); },
  bridge: () => { [698.46, 880, 1046.5].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.2, vol: 0.12, delay: i * 0.06 })); },
  fruit: () => { tone(1046.5, { dur: 0.08, vol: 0.12 }); tone(1568, { dur: 0.16, vol: 0.1, delay: 0.07 }); },
  heartbeat: () => { tone(70, { type: 'sine', dur: 0.12, vol: 0.35 }); tone(62, { type: 'sine', dur: 0.14, vol: 0.28, delay: 0.18 }); },
  /** One letter from the Crown. */
  oneAway: () => sample('oneaway') || [1174.66, 1318.5, 1568].forEach((f, i) => tone(f, { dur: 0.2, vol: 0.06, delay: i * 0.05 })),
  win: () => sample('win') || [523.25, 698.46, 880, 1046.5, 1396.9].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.35, vol: 0.16, delay: i * 0.09 })),
  lose: () => sample('lose') || [587.33, 523.25, 440, 349.23].forEach((f, i) => tone(f, { type: 'sine', dur: 0.3, vol: 0.12, delay: i * 0.12 })),
};

// Haptics: Capacitor plugin in the Android app, Vibration API on the web, silent elsewhere.
const H = () => window.Capacitor?.Plugins?.Haptics;
export function haptic(kind = 'light') {
  if (store.get().haptics === false) return;
  try {
    const h = H();
    if (h) {
      const done = kind === 'success' ? h.notification({ type: 'SUCCESS' })
        : kind === 'warn' ? h.notification({ type: 'WARNING' })
        : h.impact({ style: kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT' });
      done?.catch?.(() => {}); // TVs and some tablets have no vibration motor
      return;
    }
    const ms = { light: 12, medium: 25, heavy: 45, success: [30, 60, 30], warn: [20, 40, 20, 40, 20] }[kind] || 12;
    navigator.vibrate?.(ms);
  } catch { /* no haptics available */ }
}
