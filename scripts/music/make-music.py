#!/usr/bin/env python3
"""
Word Tree soundtrack — "Curious Fox": a playful puzzle-detective theme (pizzicato strings, upright bass,
harp, a sneaky flute, woodblock ticks) in D dorian at 104 BPM, 16 bars (A: the theme, B: a lyrical answer).

Rendered as five loop-perfect layers that js/music.js starts together and mixes live:
  menu    — the calm version for menus: harp, soft pizzicato bass, the theme on clarinet (no drums)
  bed     — the in-game base: upright bass, pizzicato off-beat chords, harp runs
  groove  — woodblock ticks, shaker, soft kick
  melody  — the flute theme (joins as the tree gets closer to the Crown)
  rush    — the final stretch: driving pizzicato eighths, snare, glockenspiel doubling the tune

Each file is rendered circularly (notes that ring past the end wrap to the start, reverb included),
so every loop is seamless; 0.5 s of pre/post roll lets the player loop from PRE to PRE + LOOP.

  python3 scripts/music/make-music.py [OUT_DIR] [--preview DIR]

Needs numpy, scipy, ffmpeg.
"""
import os, sys, wave, subprocess, tempfile
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from directions import (SR, midi, upright, pizz, harp, flute, woodblock, shaker, kick, glock, stereo, lp, reverb_ir, rng)
from fox_family import clarinet, snare

BPM = 104
BEAT = 60 / BPM
BARS = 16
N = int(round(BARS * 4 * BEAT * SR))
L = N / SR                     # loop length in seconds (must match js/music.js)
PRE = 0.5                      # pre/post roll (must match js/music.js)

# One chord per bar: (bass root, voicing for pizzicato/harp)
CH = [(38, [62, 65, 69, 72]), (43, [59, 62, 65, 67]), (38, [62, 65, 69, 72]), (43, [59, 62, 65, 69]),
      (46, [58, 62, 65, 69]), (45, [62, 64, 67, 69]), (38, [60, 62, 65, 69]), (45, [61, 64, 67, 69]),
      (46, [58, 62, 65, 69]), (48, [58, 60, 64, 67]), (45, [57, 60, 64, 67]), (38, [60, 62, 65, 69]),
      (43, [58, 62, 65, 67]), (48, [58, 60, 64, 67]), (41, [57, 60, 64, 65]), (45, [61, 64, 67, 69])]
BASS = [[(0, 0), (2, 7), (3.5, 5)], [(0, 0), (2, 7), (3, 5)], [(0, 0), (1.5, 0), (2, 7), (3.5, 3)], [(0, 0), (2, 4), (3, 7)],
        [(0, 0), (2, 7), (3.5, -1)], [(0, 0), (2, 7), (3, 5)], [(0, 0), (2, 7), (3.5, 5)], [(0, 0), (2, 4), (3, 7), (3.5, 6)],
        [(0, 0), (2, 7), (3.5, 2)], [(0, 0), (2, 7), (3, 4)], [(0, 0), (2, 7), (3.5, 5)], [(0, 0), (1.5, 0), (2, 7), (3.5, 5)],
        [(0, 0), (2, 7), (3.5, 5)], [(0, 0), (2, 4), (3, 7)], [(0, 0), (2, 7), (3.5, 2)], [(0, 0), (2, 4), (3, 7), (3.5, 6)]]
MEL = {0: [(0.5, 74, .4), (1.0, 77, .4), (1.5, 81, .9), (2.5, 79, .4), (3.0, 77, .4), (3.5, 76, .4)],
       1: [(0, 74, 1.5), (2, 71, .4), (2.5, 74, .4), (3, 77, .9)],
       2: [(0.5, 81, .4), (1.0, 84, .4), (1.5, 83, 1.0), (2.5, 81, .4), (3.0, 79, .4), (3.5, 77, .4)],
       3: [(0, 79, 2.0), (3, 76, .4), (3.5, 77, .4)],
       4: [(0, 81, 1.5), (1.5, 77, .4), (2, 74, 1.0), (3, 77, .9)],
       5: [(0, 79, 2.0), (2.5, 81, .4), (3, 79, .4), (3.5, 76, .4)],
       6: [(0, 77, 1.0), (1, 74, 2.0)],
       7: [(1.5, 73, .4), (2, 76, .4), (2.5, 79, .4), (3, 81, .9)],
       8: [(0, 81, 1.5), (1.5, 79, .4), (2, 77, .4), (2.5, 74, 1.4)],
       9: [(0, 76, 1.0), (1, 79, .4), (1.5, 82, .9), (2.5, 81, .4), (3, 79, .9)],
       10: [(0, 76, 1.5), (2, 72, .4), (2.5, 76, .4), (3, 79, .9)],
       11: [(0, 77, 2.0), (2.5, 74, .4), (3, 77, .4), (3.5, 81, .4)],
       12: [(0, 82, 1.0), (1, 81, .4), (1.5, 79, .4), (2, 77, 1.5)],
       13: [(0, 76, .4), (0.5, 77, .4), (1, 79, .4), (1.5, 82, .4), (2, 84, 1.5)],
       14: [(0, 81, 1.0), (1, 77, .4), (1.5, 76, .4), (2, 72, 1.5)],
       15: [(0, 73, .4), (0.5, 76, .4), (1, 79, .4), (1.5, 81, .4), (2, 85, 1.0), (3, 81, .9)]}

class Track:
    """Stereo circular buffer with a reverb send; notes that run past the end wrap to the start."""
    def __init__(self): self.dry = np.zeros((2, N)); self.wet = np.zeros((2, N))
    def add(self, beat, sig, pan=0.0, gain=1.0, send=0.25, human=0.004):
        l, r = stereo(sig, pan)
        start = int(round((beat * BEAT + rng.normal(0, human)) * SR)) % N
        idx = (start + np.arange(len(l))) % N
        for ch, x in ((0, l), (1, r)):
            np.add.at(self.dry[ch], idx, x * gain)
            np.add.at(self.wet[ch], idx, x * gain * send)
    def render(self, ir):
        out = self.dry.copy()
        for ch in range(2):  # circular convolution: the reverb tail of the last bar rings into the first
            out[ch] += np.fft.irfft(np.fft.rfft(self.wet[ch]) * np.fft.rfft(ir[ch], N), N)
        return out

def build():
    bed, groove, melody, rush, menu = (Track() for _ in range(5))
    for i in range(BARS):
        b0 = i * 4; root, v = CH[i]
        # bed — upright bass, off-beat pizzicato chords, harp runs every other bar
        for beat, iv in BASS[i]: bed.add(b0 + beat, upright(root + iv, 0.7 * BEAT, 0.75), -0.05, send=0.12)
        for beat in (1.5, 3.5):
            for j, n in enumerate(v[1:]): bed.add(b0 + beat + j * 0.01, pizz(n, 0.42), -0.35 + 0.3 * j, send=0.25, human=0.002)
        if i % 2 == 0:
            for j, n in enumerate(v + [v[0] + 12]): bed.add(b0 + j * 0.155, harp(n + 12, 0.3), 0.45, send=0.35, human=0.002)
        # groove — ticking woodblock, shaker, soft kick
        for beat in (1, 3): groove.add(b0 + beat, woodblock(84, 0.2), 0.5, send=0.1)
        for k in range(8): groove.add(b0 + k * 0.5 + (0.06 if k % 2 else 0), shaker(0.3 if k % 2 == 0 else 0.2), -0.4, send=0.05)
        groove.add(b0, kick(0.34), send=0.02); groove.add(b0 + 2, kick(0.24), send=0.02)
        # melody — the flute
        for beat, m, d in MEL[i]: melody.add(b0 + beat, flute(m, d * BEAT, 0.42), 0.1, send=0.35)
        # rush — the final stretch
        seq = [v[0], v[2], v[1] + 12, v[2], v[0] + 12, v[2], v[1] + 12, v[3]]
        for j, n in enumerate(seq): rush.add(b0 + j * 0.5, pizz(n, 0.36 if j % 2 == 0 else 0.27), -0.25 if j % 2 else 0.25, send=0.18)
        for beat in (1, 3): rush.add(b0 + beat, snare(0.5), 0.1, send=0.18)
        rush.add(b0 + 3.75, snare(0.18), 0.1, send=0.1)
        for k in range(16): rush.add(b0 + k * 0.25, shaker(0.14 if k % 2 else 0.2), 0.45, send=0.04)
        for beat, m, d in MEL[i]: rush.add(b0 + beat, glock(m + 12, 0.18), -0.35, send=0.35)
        # menu — calm: harp arpeggio, soft pizzicato bass, the theme on clarinet
        menu.add(b0, pizz(root + 12, 0.5, 0.9), -0.1, send=0.25)
        menu.add(b0 + 2, pizz(root + 19, 0.38, 0.8), -0.1, send=0.25)
        arp = [v[0], v[1], v[2], v[3], v[2] + 12 if i % 2 else v[0] + 12, v[3], v[2], v[1]]
        for j, n in enumerate(arp): menu.add(b0 + j * 0.5, harp(n + 12, 0.24 if j % 2 else 0.3), 0.35, send=0.4, human=0.003)
        for beat, m, d in MEL[i]: menu.add(b0 + beat, clarinet(m - 12 if m > 80 else m, d * BEAT, 0.5), -0.05, send=0.4)
    return {'menu': menu, 'bed': bed, 'groove': groove, 'melody': melody, 'rush': rush}

def write_wav(path, stereo_):
    data = (np.clip(stereo_, -1, 1).T * 32767).astype('<i2').tobytes()
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data)

def encode(wav, out, q):
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-q:a', str(q), out], check=True)

def main():
    args = sys.argv[1:]
    preview = args[args.index('--preview') + 1] if '--preview' in args else None
    out_dir = args[0] if args and not args[0].startswith('--') else 'audio'
    os.makedirs(out_dir, exist_ok=True)
    ir = reverb_ir(2.2, 1.6, 5000)
    S = {k: t.render(ir) for k, t in build().items()}
    # One gain for the in-game layers so everything together peaks at -2 dBFS; menu matched to the game's loudness.
    game = S['bed'] + S['groove'] + S['melody'] + S['rush']
    g = 0.79 / np.abs(game).max()
    for k in ('bed', 'groove', 'melody', 'rush'): S[k] = S[k] * g
    rms = lambda x: np.sqrt(np.mean(x ** 2))
    S['menu'] *= rms(S['bed'] + S['groove'] + S['melody'] * 0.7) / rms(S['menu'])
    S['menu'] *= min(1, 0.79 / np.abs(S['menu']).max())
    pre = int(PRE * SR); tmp = tempfile.mkdtemp()
    for k, s in S.items():
        rolled = np.concatenate([s[:, -pre:], s, s[:, :pre]], axis=1)
        wav = os.path.join(tmp, k + '.wav'); write_wav(wav, rolled)
        encode(wav, os.path.join(out_dir, f'music-{k}.mp3'), 6 if k in ('rush', 'groove') else 5)
        print(f'{k:7s} rms {20 * np.log10(rms(s) + 1e-9):6.1f} dBFS  peak {20 * np.log10(np.abs(s).max()):5.1f} dBFS')
    if preview:
        os.makedirs(preview, exist_ok=True)
        story = np.concatenate([S['menu'], S['bed'] + S['groove'], S['bed'] + S['groove'] + S['melody'],
                                S['bed'] + S['groove'] + S['melody'] + S['rush']], axis=1)
        wav = os.path.join(tmp, 'story.wav'); write_wav(wav, story / max(1, np.abs(story).max() / 0.89))
        encode(wav, os.path.join(preview, 'word-tree-soundtrack.mp3'), 2)
    print(f'loop {L:.6f} s ({N} samples)')

if __name__ == '__main__':
    main()
