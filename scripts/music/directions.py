#!/usr/bin/env python3
"""
Word Tree — music directions + matching sound effects, rendered as listening demos.

Each demo is ~46 s: music alone for the first 14 s, then the game's moments play over it
(word placed ×2 getting warmer, a mistake, hint, hint again, two more words → one away, Crown reached).

  python3 scripts/music/directions.py OUT_DIR [A B C D]

Needs numpy, scipy and ffmpeg (libmp3lame).
"""
import os, sys, wave, subprocess, tempfile
import numpy as np
from scipy import signal as ss

SR = 44100
DEMO = 46.0
rng = np.random.default_rng(5)

# ------------------------------------------------------------------ helpers
def tt(sec): return np.arange(int(sec * SR)) / SR
def midi(m): return 440.0 * 2 ** ((m - 69) / 12)
def noise(sec): return rng.standard_normal(max(1, int(sec * SR)))
def _w(fc): return min(fc, SR * 0.45) / (SR / 2)
def lp(y, fc, order=2): b, a = ss.butter(order, _w(fc)); return ss.lfilter(b, a, y)
def hp(y, fc, order=2): b, a = ss.butter(order, _w(fc), 'high'); return ss.lfilter(b, a, y)
def bp(y, lo, hi, order=2): b, a = ss.butter(order, [_w(lo), _w(hi)], 'band'); return ss.lfilter(b, a, y)

def attack(y, ms):
    y = y.copy(); n = min(len(y), max(1, int(SR * ms / 1000)))
    y[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    return y

def release(y, dur, rel):
    t = np.arange(len(y)) / SR
    return y * np.where(t < dur, 1.0, np.exp(-(t - dur) / max(rel, 1e-3)))

def stereo(x, pan=0.0):
    if isinstance(x, tuple): return x
    th = (pan + 1) * np.pi / 4
    return (x * np.cos(th) * 1.414, x * np.sin(th) * 1.414)

def mixsum(*parts):
    n = max(len(p[0]) for p in parts)
    L = np.zeros(n); R = np.zeros(n)
    for l, r in parts: L[:len(l)] += l; R[:len(r)] += r
    return (L, R)

def scale(x, g): return (x[0] * g, x[1] * g) if isinstance(x, tuple) else x * g

class Mix:
    def __init__(self, sec=DEMO):
        self.n = int(sec * SR); self.dry = np.zeros((2, self.n)); self.wet = np.zeros((2, self.n))
    def add(self, t, sig, pan=0.0, gain=1.0, send=0.25):
        L, R = stereo(sig, pan)
        s = int(round(t * SR))
        if s >= self.n or s < 0: return
        e = min(self.n, s + len(L)); k = e - s
        self.dry[0, s:e] += L[:k] * gain; self.dry[1, s:e] += R[:k] * gain
        self.wet[0, s:e] += L[:k] * gain * send; self.wet[1, s:e] += R[:k] * gain * send
    def render(self, ir):
        out = self.dry.copy()
        m = 1 << int(np.ceil(np.log2(self.n + len(ir[0]))))
        for ch in range(2):
            out[ch] += np.fft.irfft(np.fft.rfft(self.wet[ch], m) * np.fft.rfft(ir[ch], m), m)[:self.n]
        return out

def reverb_ir(sec, rt, damp=5000, pre=0.02, seed=3):
    r = np.random.default_rng(seed); n = int(sec * SR); t = np.arange(n) / SR
    out = []
    for ch in range(2):
        x = r.standard_normal(n) * np.exp(-6.9 * t / rt)
        x = lp(x, damp); x[:int(pre * SR)] = 0
        out.append(x / np.sqrt(np.sum(x ** 2)) * 1.2)
    return out

def pingpong(sig, delay, fb=0.35, mix=0.3, sec_extra=2.0):
    """Stereo ping-pong echo (for synth plucks)."""
    L, R = stereo(sig)
    n = len(L) + int(sec_extra * SR); d = int(delay * SR)
    oL = np.zeros(n); oR = np.zeros(n); oL[:len(L)] += L; oR[:len(R)] += R
    src = (L + R) / 2; g = mix
    for i in range(1, 7):
        s = i * d
        if s >= n: break
        k = min(len(src), n - s)
        (oL if i % 2 else oR)[s:s + k] += src[:k] * g
        g *= fb
    return (oL, oR)

# ------------------------------------------------------------------ instruments
def modal(f, partials, sec, vel, atk=1.5):
    t = tt(sec); y = np.zeros_like(t)
    for ratio, amp, dec in partials:
        if f * ratio > SR / 2.3: continue
        y += amp * np.sin(2 * np.pi * f * ratio * t + rng.uniform(0, 0.4)) * np.exp(-dec * t)
    return attack(y * vel, atk)

def epiano(m, dur=1.0, vel=0.6):
    """FM electric piano (tine), soft stereo tremolo."""
    f = midi(m); sec = dur + 1.4; t = tt(sec)
    idx = (0.5 + 1.6 * vel) * np.exp(-t * 7) + 0.3 * vel
    y = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * t))
    if f * 13 < 16000: y += 0.14 * vel * np.sin(2 * np.pi * f * 13 * t) * np.exp(-t * 40)
    y *= np.exp(-t * (0.55 + f / 1400))
    y = release(attack(y, 2), dur, 0.18) * vel * 0.55
    trem = 0.12 * np.sin(2 * np.pi * 4.3 * t)
    return (y * (1 + trem), y * (1 - trem))

def felt(m, dur=1.0, vel=0.5):
    """Soft felt piano: slightly inharmonic partials, two detuned strings, dark when played softly."""
    f = midi(m); sec = dur + 2.2; t = tt(sec); y = np.zeros_like(t); B = 0.00035
    for k in range(1, 13):
        fk = k * f * np.sqrt(1 + B * k * k)
        if fk > 15000: break
        a = k ** -1.3 * np.exp(-(k - 1) * (0.6 - 0.35 * vel))
        d = (0.35 + 0.3 * k) * (f / 262) ** 0.45
        for det in (-0.7, 0.7):
            y += 0.5 * a * np.sin(2 * np.pi * fk * 2 ** (det / 1200) * t + rng.uniform(0, 1)) * np.exp(-d * t)
    y = lp(y, 1500 + 2600 * vel)
    th = lp(noise(0.04), 380) * np.exp(-tt(0.04) * 110) * 0.2
    y[:len(th)] += th
    return release(attack(y, 4), dur, 0.3) * vel * 0.5

def celesta(m, vel=0.6):
    f = midi(m)
    y = modal(f, [(1, 1, 2.4), (2, 0.2, 4.5), (3, 0.06, 8), (4.07, 0.1, 12)], 2.2, vel)
    c = bp(noise(0.01), 3000, 7000) * np.exp(-tt(0.01) * 400) * 0.06 * vel
    y[:len(c)] += c
    return y * 0.5

def musicbox(m, vel=0.6):
    f = midi(m)
    a = modal(f, [(1, 1, 1.5), (4.95, 0.2, 6), (10.9, 0.06, 15)], 2.6, vel)
    b = modal(f * 1.0025, [(1, 1, 1.6), (4.95, 0.18, 6.5)], 2.6, vel)
    return (a * 0.42, b * 0.42)

def glock(m, vel=0.6):
    return modal(midi(m), [(1, 1, 1.8), (2.76, 0.32, 4.5), (5.40, 0.14, 8), (8.93, 0.05, 12)], 2.0, vel, 1) * 0.45

def ks(f, sec, damp=0.996, bright=0.6):
    """Karplus–Strong plucked string, computed a period at a time (vectorised)."""
    n = int(sec * SR); N = max(2, int(round(SR / f - 0.5)))
    exc = lp(rng.standard_normal(N), 700 + bright * 9000); exc -= exc.mean()
    y = np.zeros(n + N + 1); y[1:N + 1] = exc
    for s in range(N + 1, len(y), N):
        e = min(len(y), s + N)
        y[s:e] = damp * 0.5 * (y[s - N:e - N] + y[s - N - 1:e - N - 1])
    y = y[1:n + 1]
    return y / (np.abs(y).max() + 1e-9)

def harp(m, vel=0.6):
    y = ks(midi(m), 2.6, 0.9975, 0.5); y = lp(y, 5200)
    return attack(y, 1) * vel * 0.5

def pizz(m, vel=0.6, sec=0.55):
    y = ks(midi(m), sec, 0.99, 0.45) * np.exp(-tt(sec) * 5.5)
    return attack(lp(y, 3200), 2) * vel * 0.6

def upright(m, dur=0.8, vel=0.7):
    f = midi(m); sec = dur + 0.4; t = tt(sec)
    y = ks(f, sec, 0.994, 0.28) * 0.7 + 0.5 * np.sin(2 * np.pi * f * t) * np.exp(-t * 2.5)
    return release(attack(lp(y, 900), 3), dur, 0.08) * vel * 0.8

def flute(m, dur=0.5, vel=0.6):
    f = midi(m); sec = dur + 0.25; t = tt(sec)
    vib = 1 + 0.005 * np.sin(2 * np.pi * 5.3 * t) * np.clip((t - 0.25) / 0.3, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * vib) / SR
    y = np.sin(ph) + 0.2 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    y += bp(noise(sec), f * 0.9, min(f * 3.5, 16000)) * 0.1 + bp(noise(sec), 2000, 6000) * 0.015
    env = np.clip(t / 0.05, 0, 1) ** 1.5 * (0.85 + 0.15 * np.exp(-t * 6))
    return release(y * env, dur, 0.09) * vel * 0.4

def synthpluck(m, vel=0.6, decay=4.0, bright=1.0, sec=1.2):
    f = midi(m); t = tt(sec); out = []
    for det in (-6, 6):
        fd = f * 2 ** (det / 1200); y = np.zeros_like(t)
        for k in range(1, 26):
            if fd * k > 15000: break
            y += np.sin(2 * np.pi * fd * k * t) / k * np.exp(-t * (decay + k * 1.1 / bright))
        out.append(attack(y, 2) * vel * 0.35)
    return (out[0], out[1])

def pad(ms, dur, vel=0.5, cutoff=1400, atk=1.2, rel=1.8):
    """Detuned saw pad, one voice set per side, low-passed; slow swell."""
    sec = dur + rel * 1.5; t = tt(sec)
    env = np.clip(t / atk, 0, 1) ** 2
    out = []
    for side, dets in ((0, (-9, 4)), (1, (-4, 9))):
        y = np.zeros_like(t)
        for m in ms:
            for d in dets:
                fd = midi(m) * 2 ** (d / 1200)
                ph = 2 * np.pi * fd * t + rng.uniform(0, 6)
                for k in range(1, 14):
                    if fd * k > 9000: break
                    y += np.sin(k * ph) / k
        y = lp(y, cutoff, 2)
        out.append(release(y * env, dur, rel) * vel * 0.03)
    return (out[0], out[1])

def sub(m, dur, vel=0.6):
    f = midi(m); sec = dur + 0.15; t = tt(sec)
    y = np.sin(2 * np.pi * f * t) + 0.14 * np.sin(4 * np.pi * f * t)
    return release(attack(y * (0.8 + 0.2 * np.exp(-t * 3)), 12), dur, 0.07) * vel * 0.55

def kick(vel=0.6):
    t = tt(0.45); f = 44 + 58 * np.exp(-t / 0.024)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 8.5)
    y[:int(0.004 * SR)] += lp(noise(0.004), 3000) * 0.15
    return attack(lp(y, 1800), 1) * vel

def brush(vel=0.5):
    t = tt(0.25)
    y = bp(noise(0.25), 2200, 9000) * (np.clip(t / 0.012, 0, 1) * np.exp(-t * 20))
    return y * vel * 0.35

def rim(vel=0.5):
    t = tt(0.12)
    y = 0.6 * np.sin(2 * np.pi * 1650 * t) * np.exp(-t * 90) + bp(noise(0.12), 1800, 5500) * np.exp(-t * 110) * 0.6
    return y * vel * 0.5

def hat(vel=0.3):
    t = tt(0.07); return bp(noise(0.07), 6500, 15000) * np.exp(-t * 75) * vel * 0.5

def shaker(vel=0.3):
    t = tt(0.09); return bp(noise(0.09), 4000, 11000) * np.clip(t / 0.015, 0, 1) * np.exp(-t * 45) * vel * 0.45

def woodblock(m=79, vel=0.6):
    return modal(midi(m), [(1, 1, 42), (2.57, 0.45, 70), (4.1, 0.15, 90)], 0.3, vel, 0.5) * 0.7

def vinyl(sec):
    y = lp(hp(noise(sec), 900), 7000) * 0.0035
    for _ in range(int(sec * 7)):
        p = rng.integers(0, len(y) - 200)
        y[p:p + 120] += bp(rng.standard_normal(120), 1200, 9000) * np.exp(-np.arange(120) / 25) * rng.uniform(0.01, 0.06)
    return y

def crickets(sec, rate=1.4):
    L = np.zeros(int(sec * SR)); R = np.zeros_like(L)
    for f0, pan in ((4650, -0.6), (5120, 0.55)):
        tcur = rng.uniform(0, 1)
        while tcur < sec - 0.5:
            for i in range(3):
                n = int(0.016 * SR); tt_ = np.arange(n) / SR
                ch = np.sin(2 * np.pi * f0 * tt_) * np.sin(np.pi * tt_ / 0.016) ** 2 * 0.012
                s = int((tcur + i * 0.032) * SR)
                th = (pan + 1) * np.pi / 4
                L[s:s + n] += ch * np.cos(th); R[s:s + n] += ch * np.sin(th)
            tcur += rate * rng.uniform(0.7, 1.5)
    return (L, R)

# ------------------------------------------------------------------ sound effects (shared shape, each direction's voice)
class Sfx:
    """The game's moments, in the direction's own instruments and key."""
    def __init__(self, voice, sparkle, scale_, low, chord, error='tone', swell=None):
        self.voice, self.sparkle, self.sc, self.low, self.chord, self.err, self.swell = voice, sparkle, scale_, low, chord, error, swell
    def place(self, mx, t, level):           # a word grows: higher and brighter as it gets warmer (level 0–3)
        n = self.sc[min(level + 1, len(self.sc) - 1)]
        mx.add(t, self.voice(n, 0.85), 0.1, send=0.3)
        mx.add(t + 0.07, self.voice(n + 7 if level < 3 else n + 12, 0.45), -0.15, send=0.35)
        if level >= 2: mx.add(t + 0.14, self.sparkle(n + 12, 0.35), 0.3, send=0.45)
    def error(self, mx, t):                   # gentle "uh-uh": two soft low notes stepping down
        if callable(self.err): self.err(mx, t); return
        if self.err == 'wood':
            mx.add(t, woodblock(72, 0.7), -0.1, send=0.15); mx.add(t + 0.12, woodblock(67, 0.6), 0.1, send=0.15)
        else:
            mx.add(t, scale(self.voice(self.low, 0.6), 0.9), 0, send=0.15)
            mx.add(t + 0.13, scale(self.voice(self.low - 1, 0.55), 0.9), 0, send=0.15)
        mx.add(t, kick(0.22), 0, send=0.0)
    def hint(self, mx, t, second=False):     # a little twinkle; the second press adds a third note
        notes = [self.sc[2] + 12, self.sc[4] + 12] + ([self.sc[5] + 12] if second else [])
        for i, n in enumerate(notes): mx.add(t + i * 0.08, self.sparkle(n, 0.45), -0.3 + i * 0.3, send=0.5)
    def one_away(self, mx, t):               # anticipation shimmer
        for i, n in enumerate(self.sc[2:] + [self.sc[0] + 12, self.sc[1] + 12]):
            mx.add(t + i * 0.045, self.sparkle(n + 12, 0.3), -0.6 + i * 0.25, send=0.55)
    def win(self, mx, t):                    # the Crown: rising run, chord, sparkle cascade, warm swell
        run = self.sc[:5] + [x + 12 for x in self.sc[:4]]
        for i, n in enumerate(run): mx.add(t + i * 0.055, self.voice(n, 0.6 + i * 0.03), -0.5 + i * 0.12, send=0.35)
        tc = t + len(run) * 0.055 + 0.05
        for n in self.chord: mx.add(tc, self.voice(n, 0.7), 0, gain=0.8, send=0.4)
        for i, n in enumerate(reversed(run[3:])): mx.add(tc + 0.15 + i * 0.09, self.sparkle(n + 12, 0.35), 0.5 - i * 0.2, send=0.6)
        if self.swell: mx.add(tc, self.swell(), 0, gain=1.0, send=0.5)

TIMELINE = [  # (seconds, moment)
    (14.0, ('place', 0)), (16.8, ('place', 1)), (19.8, ('error',)), (22.6, ('hint',)), (24.0, ('hint2',)),
    (25.6, ('place', 2)), (28.2, ('place', 3)), (28.6, ('one_away',)), (31.6, ('win',)),
]
WIN_T = 31.6

def play_sfx(sfx, mx):
    for t, ev in TIMELINE:
        k = ev[0]
        if k == 'place': sfx.place(mx, t, ev[1])
        elif k == 'error': sfx.error(mx, t)
        elif k == 'hint': sfx.hint(mx, t)
        elif k == 'hint2': sfx.hint(mx, t, True)
        elif k == 'one_away': sfx.one_away(mx, t)
        elif k == 'win': sfx.win(mx, t)

# ------------------------------------------------------------------ A · Moonlit Greenhouse (lo-fi, cozy focus)
def dir_A():
    bpm = 72; b = 60 / bpm; bar = 4 * b
    CH = [(44, [60, 63, 67, 70]), (43, [58, 62, 65, 69]), (41, [56, 60, 63, 67]), (46, [56, 60, 63, 65]),
          (39, [55, 58, 62, 65]), (36, [58, 62, 63, 67]), (41, [56, 60, 63, 67]), (46, [56, 62, 65, 67])]
    MEL = {2: [(0.5, 79, .5), (1.0, 77, .5), (1.5, 75, 1.5), (3.0, 72, 1)], 3: [(0.5, 75, .5), (1.0, 77, 2.5)],
           4: [(1.5, 82, .5), (2.0, 79, .5), (2.5, 77, 1.5)], 5: [(0.5, 75, .5), (1.0, 74, 1), (2.5, 70, 1.5)],
           6: [(0.5, 72, .5), (1.0, 75, .5), (1.5, 79, 2)], 7: [(1.0, 77, .5), (1.5, 75, .5), (2.0, 74, 2)]}
    sw = lambda x: x + (0.07 if abs(x % 1 - 0.5) < 1e-6 else 0)  # lazy swing on off-beats
    mx = Mix()
    mx.add(0, scale(stereo(vinyl(DEMO)), 1.0), send=0)
    nb = int(DEMO / bar) + 1
    for i in range(nb):
        t0 = i * bar; bass, v = CH[i % 8]
        for beat, dur, vel, top in ((0, 1.4, .55, False), (1.5, 0.4, .32, True), (2.5, 1.3, .45, False)):
            notes = v[-2:] if top else v
            for j, n in enumerate(notes): mx.add(t0 + sw(beat) * b + j * 0.012, epiano(n, dur * b, vel), send=0.3)
        for beat, dur, m in ((0, 1.4, bass), (2.5, 0.45, bass + 7), (3.0, 0.9, bass)):
            mx.add(t0 + beat * b, sub(m, dur * b, 0.7), send=0.02)
        if i >= 1:
            for beat in (0, 1.75, 2.5): mx.add(t0 + beat * b, kick(0.55 if beat != 1.75 else 0.3), send=0.03)
            for beat in (1, 3): mx.add(t0 + beat * b, rim(0.5), send=0.15); mx.add(t0 + beat * b, brush(0.6), send=0.2)
            for k in range(8): mx.add(t0 + sw(k * 0.5) * b, hat(0.32 if k % 2 == 0 else 0.18), 0.25, send=0.05)
        for beat, m, dur in MEL.get(i % 8, []):
            if i >= 2: mx.add(t0 + sw(beat) * b, felt(m, dur * b, 0.5), 0.15, send=0.35)
    ir = reverb_ir(2.6, 1.9, 4200)
    sfx = Sfx(voice=lambda n, v: epiano(n, 0.35, v), sparkle=lambda n, v: celesta(n, v),
              scale_=[75, 77, 79, 82, 84, 87], low=58, chord=[63, 67, 70, 74, 77],
              swell=lambda: pad([51, 58, 62, 67], 2.0, 0.6, 1600, 0.4, 1.5))
    return mx, sfx, ir

# ------------------------------------------------------------------ B · Firefly Lullaby (ambient night garden, no drums)
def dir_B():
    bpm = 63; b = 60 / bpm; bar = 3 * b  # 3/4
    CH = [(38, [57, 62, 64, 66, 69], [50, 57, 62, 64, 66, 69]), (43, [59, 62, 66, 69, 73], [43, 50, 59, 62, 66, 73]),
          (47, [57, 61, 62, 66], [47, 54, 57, 61, 62, 66]), (45, [57, 59, 61, 64, 66], [45, 52, 57, 59, 61, 64]),
          (43, [59, 62, 66, 69], [43, 50, 55, 59, 62, 66]), (42, [57, 61, 64, 69], [42, 49, 54, 57, 61, 64]),
          (40, [55, 59, 62, 66], [40, 47, 55, 59, 62, 66]), (45, [55, 57, 61, 64], [45, 52, 57, 59, 61, 64])]
    MEL = {4: [(0, 90), (1, 88), (2, 86)], 5: [(0, 83)], 6: [(1, 81), (2, 83)], 7: [(0, 86), (1.5, 88)],
           8: [(0, 90), (1, 93)], 9: [(0, 90), (2, 88)], 10: [(0, 86)], 11: [(1, 83), (2, 81)],
           12: [(0, 83), (1, 86)], 13: [(0, 88)]}
    mx = Mix()
    mx.add(0, crickets(DEMO), send=0.15)
    nb = int(DEMO / bar) + 1
    for i in range(nb):
        t0 = i * bar; bass, pv, arp = CH[(i // 2) % 8]
        if i % 2 == 0:
            mx.add(t0, pad(pv, 2 * bar, 0.55, 1300, 1.6, 2.2), gain=1.0, send=0.5)
            mx.add(t0, sub(bass, 2 * bar - 0.2, 0.35), send=0.1)
        pat = [0, 3, 4, 5, 4, 3] if i % 2 == 0 else [1, 3, 4, 5, 3, 2]
        for k, ix in enumerate(pat):
            vel = 0.42 if k == 0 else 0.28 + 0.04 * (k == 3)
            mx.add(t0 + k * 0.5 * b + rng.normal(0, 0.006), felt(arp[ix], 1.6 * b, vel), -0.2 + 0.08 * k, send=0.45)
        for beat, m in MEL.get(i % 16, []):
            mx.add(t0 + beat * b, musicbox(m, 0.5), 0.25, send=0.6)
    ir = reverb_ir(4.2, 3.4, 3800, 0.03)
    sfx = Sfx(voice=lambda n, v: mixsum(stereo(celesta(n, v * 0.9)), stereo(harp(n - 12, v * 0.55))),
              sparkle=lambda n, v: musicbox(n, v), scale_=[74, 76, 78, 81, 83, 86], low=62, chord=[62, 66, 69, 73, 76],
              swell=lambda: pad([50, 57, 62, 66, 69], 2.4, 0.7, 1500, 0.5, 2.0))
    return mx, sfx, ir

# ------------------------------------------------------------------ C · Curious Fox (playful pizzicato puzzle)
def dir_C():
    bpm = 104; b = 60 / bpm; bar = 4 * b
    CH = [(38, [62, 65, 69, 72]), (43, [59, 62, 65, 67]), (38, [62, 65, 69, 72]), (43, [59, 62, 65, 69]),
          (46, [58, 62, 65, 69]), (45, [62, 64, 67, 69]), (38, [60, 62, 65, 69]), (45, [61, 64, 67, 69])]
    BASS = [[(0, 0), (2, 7), (3.5, 5)], [(0, 0), (2, 7), (3, 5)], [(0, 0), (1.5, 0), (2, 7), (3.5, 3)], [(0, 0), (2, 4), (3, 7)],
            [(0, 0), (2, 7), (3.5, -1)], [(0, 0), (2, 7), (3, 5)], [(0, 0), (2, 7), (3.5, 5)], [(0, 0), (2, 4), (3, 7), (3.5, 6)]]
    MEL = {0: [(0.5, 74, .4), (1.0, 77, .4), (1.5, 81, .9), (2.5, 79, .4), (3.0, 77, .4), (3.5, 76, .4)],
           1: [(0, 74, 1.5), (2, 71, .4), (2.5, 74, .4), (3, 77, .9)],
           2: [(0.5, 81, .4), (1.0, 84, .4), (1.5, 83, 1.0), (2.5, 81, .4), (3.0, 79, .4), (3.5, 77, .4)],
           3: [(0, 79, 2.0), (3, 76, .4), (3.5, 77, .4)],
           4: [(0, 81, 1.5), (1.5, 77, .4), (2, 74, 1.0), (3, 77, .9)],
           5: [(0, 79, 2.0), (2.5, 81, .4), (3, 79, .4), (3.5, 76, .4)],
           6: [(0, 77, 1.0), (1, 74, 2.0)],
           7: [(1.5, 73, .4), (2, 76, .4), (2.5, 79, .4), (3, 81, .9)]}
    mx = Mix()
    nb = int(DEMO / bar) + 1
    for i in range(nb):
        t0 = i * bar; root, v = CH[i % 8]
        for beat, iv in BASS[i % 8]: mx.add(t0 + beat * b, upright(root + iv, 0.7 * b, 0.75), -0.05, send=0.12)
        for beat in (1.5, 3.5):
            for j, n in enumerate(v[1:]): mx.add(t0 + beat * b + j * 0.006, pizz(n, 0.42), -0.35 + 0.3 * j, send=0.25)
        if i % 2 == 0:
            for j, n in enumerate(v + [v[0] + 12]): mx.add(t0 + j * 0.09, harp(n + 12, 0.32), 0.45, send=0.35)
        if i >= 1:
            for beat in (1, 3): mx.add(t0 + beat * b, woodblock(84, 0.18), 0.5, send=0.1)
            for k in range(8): mx.add(t0 + k * 0.5 * b + (0.035 if k % 2 else 0), shaker(0.3 if k % 2 == 0 else 0.2), -0.4, send=0.05)
            mx.add(t0, kick(0.32), send=0.02); mx.add(t0 + 2 * b, kick(0.22), send=0.02)
        if i >= 2:
            for beat, m, d in MEL[i % 8]: mx.add(t0 + beat * b, flute(m, d * b, 0.55), 0.1, send=0.35)
    ir = reverb_ir(2.2, 1.6, 5000)
    sfx = Sfx(voice=lambda n, v: mixsum(stereo(pizz(n, v * 0.9, 0.7)), stereo(harp(n, v * 0.5))),
              sparkle=lambda n, v: harp(n, v), scale_=[74, 76, 79, 81, 83, 86], low=62, chord=[62, 65, 69, 72, 76],
              error='wood', swell=lambda: pad([50, 57, 62, 65, 69], 1.8, 0.5, 1800, 0.3, 1.4))
    return mx, sfx, ir

# ------------------------------------------------------------------ D · Glow & Grow (soft synth pulse)
def dir_D():
    bpm = 100; b = 60 / bpm; bar = 4 * b
    CH = [(38, [61, 64, 66, 69], [62, 66, 69, 73, 76]), (37, [61, 64, 68, 71], [61, 64, 69, 71, 76]),
          (35, [61, 62, 66, 69], [59, 62, 66, 69, 73]), (40, [59, 64, 66, 69], [59, 64, 66, 69, 71])]
    MEL = {4: [(0, 85, 2), (2, 83, 1), (3, 81, 1)], 5: [(0, 88, 3)], 6: [(0, 90, 1), (1, 88, 1), (2, 85, 2)], 7: [(0, 83, 4)]}
    mx = Mix()
    nb = int(DEMO / bar) + 1
    for i in range(nb):
        t0 = i * bar; bass, pv, arp = CH[(i // 2) % 4]
        if i % 2 == 0:
            mx.add(t0, pad(pv, 2 * bar, 0.5, 1100, 1.0, 1.6), send=0.4)
        mx.add(t0, sub(bass, 1.8 * b, 0.6), send=0.0); mx.add(t0 + 2.5 * b, sub(bass, 1.3 * b, 0.45), send=0.0)
        seq = [0, 1, 2, 3, 4, 3, 2, 1]
        bright = 0.5 + 0.8 * min(1, i / 14)
        for k, ix in enumerate(seq):
            mx.add(t0 + k * 0.5 * b, pingpong(synthpluck(arp[ix], 0.5 if k % 4 == 0 else 0.36, 5.0, bright, 0.8), 0.75 * b, 0.35, 0.28), send=0.25)
        if i >= 2:
            mx.add(t0, kick(0.45), send=0.02); mx.add(t0 + 2 * b, kick(0.38), send=0.02)
            for k in range(8): mx.add(t0 + k * 0.5 * b, shaker(0.28 if k % 2 else 0.16), 0.3, send=0.05)
        if i >= 4:
            for beat in (1, 3): mx.add(t0 + beat * b, rim(0.25), -0.2, send=0.3)
        for beat, m, d in MEL.get(i % 8, []) if i >= 4 else []:
            mx.add(t0 + beat * b, glock(m, 0.5), 0.2, send=0.5)
    ir = reverb_ir(3.0, 2.3, 4500)
    sfx = Sfx(voice=lambda n, v: synthpluck(n, v, 4.0, 1.2, 1.0), sparkle=lambda n, v: glock(n, v),
              scale_=[73, 76, 78, 81, 83, 85], low=57, chord=[61, 64, 69, 71, 76],
              swell=lambda: pad([45, 52, 57, 61, 64], 2.0, 0.6, 1700, 0.3, 1.6))
    return mx, sfx, ir

DIRS = {'A': ('moonlit-greenhouse', dir_A), 'B': ('firefly-lullaby', dir_B), 'C': ('curious-fox', dir_C), 'D': ('glow-and-grow', dir_D)}

# ------------------------------------------------------------------ render
def write_wav(path, y):
    data = (np.clip(y, -1, 1).T * 32767).astype('<i2').tobytes()
    with wave.open(path, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data)

def render(key, out_dir):
    name, fn = DIRS[key]
    mx, sfx, ir = fn()
    music = mx.render(ir)
    fx = Mix(); play_sfx(sfx, fx); fx = fx.render(ir)
    rms = np.sqrt(np.mean(music[:, int(2 * SR):int(13 * SR)] ** 2))
    music *= 0.09 / (rms + 1e-9)                           # music around -21 dBFS RMS: a bed, not the star
    # The moments sit clearly on top: word-placed sounds ~6 dB above the music around them.
    win = lambda x, t0: x[:, int(t0 * SR):int((t0 + 0.35) * SR)]
    places = [t0 for t0, ev in TIMELINE if ev[0] == 'place']
    f_rms = np.sqrt(np.mean(np.concatenate([win(fx, t0) for t0 in places], axis=1) ** 2))
    fx *= 10 ** (6 / 20) * 0.09 / (f_rms + 1e-9)
    t = np.arange(music.shape[1]) / SR
    duck = 1 - 0.55 * np.clip(np.minimum((t - (WIN_T - 0.1)) / 0.15, (WIN_T + 3.0 - t) / 1.2), 0, 1)  # Crown: music dips
    y = music * duck + fx
    y[:, :int(0.4 * SR)] *= np.linspace(0, 1, int(0.4 * SR))
    y[:, -int(3 * SR):] *= np.linspace(1, 0, int(3 * SR))
    y = np.tanh(y * 1.1) / 1.1
    y *= 0.93 / np.abs(y).max()
    tmp = tempfile.mkdtemp(); wav = os.path.join(tmp, name + '.wav'); write_wav(wav, y)
    out = os.path.join(out_dir, f'{key}-{name}.mp3')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-q:a', '2', out], check=True)
    print('wrote', out)

if __name__ == '__main__':
    out_dir = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out_dir, exist_ok=True)
    for k in (sys.argv[2:] or list(DIRS)): render(k, out_dir)
