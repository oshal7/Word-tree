// Small synthesized sound effects (no audio files needed).
import { store } from './storage.js';

let ctx = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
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
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.05);
}

const SCALE = [523.25, 587.33, 698.46, 783.99, 880, 1046.5]; // C D F G A C — F major pentatonic, the music's key
export const sfx = {
  unlock: () => ac(),
  place: (heat = 0) => { const f = SCALE[Math.min(SCALE.length - 1, Math.round(heat * 5))]; tone(f, { type: 'triangle', dur: 0.16, vol: 0.2 }); tone(f * 2, { dur: 0.08, vol: 0.05, delay: 0.02 }); },
  other: () => tone(392, { type: 'sine', dur: 0.09, vol: 0.06 }),
  reject: () => { tone(180, { type: 'square', dur: 0.12, vol: 0.06, slide: 0.7 }); },
  hint: () => { tone(880, { dur: 0.25, vol: 0.1 }); tone(1396.9, { dur: 0.35, vol: 0.07, delay: 0.1 }); },
  power: () => { tone(660, { type: 'triangle', dur: 0.1, vol: 0.12 }); tone(990, { type: 'triangle', dur: 0.14, vol: 0.1, delay: 0.07 }); },
  prune: () => tone(300, { type: 'sawtooth', dur: 0.2, vol: 0.06, slide: 0.5 }),
  tick: () => tone(1200, { dur: 0.03, vol: 0.05 }),
  go: () => tone(784, { type: 'triangle', dur: 0.25, vol: 0.18 }),
  count: () => tone(523, { type: 'triangle', dur: 0.12, vol: 0.12 }),
  combo: (n) => { const f = SCALE[Math.min(SCALE.length - 1, n)] * 2; tone(f, { type: 'triangle', dur: 0.09, vol: 0.08, delay: 0.05 }); },
  bridge: () => { [698.46, 880, 1046.5].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.2, vol: 0.12, delay: i * 0.06 })); },
  fruit: () => { tone(1046.5, { dur: 0.08, vol: 0.12 }); tone(1568, { dur: 0.16, vol: 0.1, delay: 0.07 }); },
  heartbeat: () => { tone(70, { type: 'sine', dur: 0.12, vol: 0.35 }); tone(62, { type: 'sine', dur: 0.14, vol: 0.28, delay: 0.18 }); },
  win: () => [523.25, 698.46, 880, 1046.5, 1396.9].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.35, vol: 0.16, delay: i * 0.09 })),
  lose: () => [587.33, 523.25, 440, 349.23].forEach((f, i) => tone(f, { type: 'sine', dur: 0.3, vol: 0.12, delay: i * 0.12 })),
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
