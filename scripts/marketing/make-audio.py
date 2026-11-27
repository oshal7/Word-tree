#!/usr/bin/env python3
"""Synthesizes the Word Tree ad soundtrack: an original, upbeat music bed plus sound effects
placed exactly on the gameplay events logged by marketing/tools/director.js.

usage: make-audio.py events.json out.wav duration_seconds
Everything is generated from scratch with numpy (no samples, no licensing concerns).
"""
import json
import sys
import wave

import numpy as np

SR = 44100
BPM = 112
BEAT = 60 / BPM
rng = np.random.default_rng(7)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def env(n, attack=0.005, decay=0.3, sustain=0.0, length=None):
    """Simple attack + exponential decay envelope of n samples."""
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    d = np.exp(-t / max(decay, 1e-4))
    e = a * (sustain + (1 - sustain) * d)
    return e


def tone(freq, dur, kind='sine', decay=0.3, attack=0.005, harmonics=None):
    n = int(dur * SR)
    t = np.arange(n) / SR
    if kind == 'tri':
        w = 2 / np.pi * np.arcsin(np.sin(2 * np.pi * freq * t))
    elif kind == 'saw':
        w = sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, 7)) * 0.6
    else:
        w = np.sin(2 * np.pi * freq * t)
    if harmonics:
        for k, amp in harmonics:
            w = w + amp * np.sin(2 * np.pi * freq * k * t)
    return w * env(n, attack, decay)


def noise(dur, decay=0.05, hp=True):
    n = int(dur * SR)
    x = rng.standard_normal(n)
    if hp:
        x = np.diff(x, prepend=0)
    return x * env(n, 0.001, decay)


def place(buf, sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if i >= buf.shape[0] or i < 0:
        return
    j = min(buf.shape[0], i + len(sig))
    s = sig[: j - i] * gain
    buf[i:j, 0] += s * (1 - max(0, pan))
    buf[i:j, 1] += s * (1 + min(0, pan))


# ---------------------------------------------------------------- music bed
PROG = [  # C - Am - F - G, root midi + chord tones
    (48, [60, 64, 67, 72]),
    (45, [57, 60, 64, 69]),
    (41, [53, 57, 60, 65]),
    (43, [55, 59, 62, 67]),
]


def music(dur, end_at):
    buf = np.zeros((int((dur + 2) * SR), 2))
    bar = 4 * BEAT
    t = 0.0
    bar_i = 0
    stop = end_at if end_at else dur
    while t < stop:
        root, chord = PROG[bar_i % 4]
        # pad: soft sustained chord
        for k, n in enumerate(chord[:3]):
            sig = tone(midi(n), bar + 0.3, 'sine', decay=3.0, attack=0.25, harmonics=[(2, 0.25), (3, 0.08)])
            place(buf, sig, t, 0.045, pan=(k - 1) * 0.4)
        for b in range(8):  # eighth-note pluck arpeggio
            tt = t + b * BEAT / 2
            if tt >= stop:
                break
            n = [0, 1, 2, 3, 2, 1, 0, 2][b]
            sig = tone(midi(chord[n] + 12), 0.35, 'tri', decay=0.16)
            place(buf, sig, tt, 0.06, pan=0.35 if b % 2 else -0.35)
            # hats on eighths, kick on 1 & 3, clap on 2 & 4
            place(buf, noise(0.05, 0.012), tt, 0.035 if b % 2 else 0.02)
        for b in range(4):
            tt = t + b * BEAT
            if tt >= stop:
                break
            if b in (0, 2):
                n = int(0.22 * SR)
                tk = np.arange(n) / SR
                f = 45 + 80 * np.exp(-tk * 30)
                kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tk * 14)
                place(buf, kick, tt, 0.42)
                place(buf, tone(midi(root), 0.5, 'sine', decay=0.35, harmonics=[(2, 0.3)]), tt, 0.16)
            else:
                place(buf, noise(0.15, 0.05), tt, 0.07)
                place(buf, tone(midi(root + 7), 0.3, 'sine', decay=0.2), tt + BEAT / 2, 0.08)
        t += bar
        bar_i += 1
    if end_at:  # resolve on a big C major chord under the end card
        for k, n in enumerate([48, 60, 64, 67, 72, 76]):
            place(buf, tone(midi(n), 3.5, 'sine', decay=1.6, attack=0.01, harmonics=[(2, 0.3), (3, 0.1)]), end_at, 0.07, pan=(k - 2.5) * 0.15)
    return buf


# ---------------------------------------------------------------- sound effects
PENTA = [84, 86, 88, 91, 93, 96]  # C6 pentatonic


def sfx(buf, events):
    places = 0
    for e in events:
        t, kind = e['t'], e['type']
        if kind == 'place':
            places += 1
            n = [72, 74, 76, 79][places % 4]
            place(buf, tone(midi(n), 0.12, 'sine', decay=0.05), t, 0.10, pan=(-0.4 if places % 2 else 0.4))
        elif kind == 'place-you':
            w = e.get('warm', 0.5)
            n = PENTA[min(len(PENTA) - 1, int(round(w * 5)))]
            place(buf, tone(midi(n), 0.3, 'tri', decay=0.12), t, 0.22)
            place(buf, tone(midi(n + 12), 0.15, 'sine', decay=0.05), t + 0.015, 0.06)
        elif kind == 'score' and e.get('you'):
            c = e.get('combo', 1)
            if c > 1:
                place(buf, tone(midi(88 + 2 * c), 0.2, 'sine', decay=0.08), t + 0.05, 0.10)
            if e.get('bridge'):
                for k, n in enumerate([88, 95, 100]):
                    place(buf, tone(midi(n), 0.4, 'tri', decay=0.18), t + 0.06 + k * 0.06, 0.13)
        elif kind == 'tap':
            place(buf, noise(0.02, 0.004) * 0.8 + tone(2400, 0.02, 'sine', decay=0.006), t, 0.18)
        elif kind == 'caption':
            n = int(0.35 * SR)
            x = rng.standard_normal(n)
            k = np.convolve(x, np.ones(24) / 24, mode='same')  # soft low-passed whoosh
            place(buf, k * np.sin(np.linspace(0, np.pi, n)) ** 2, t - 0.05, 0.10)
        elif kind == 'tension':
            for k in (0, 0.2):
                place(buf, tone(65, 0.18, 'sine', decay=0.07), t + k, 0.55)
        elif kind == 'win':
            for k, n in enumerate([72, 76, 79, 84, 88]):
                place(buf, tone(midi(n), 0.6, 'tri', decay=0.3), t + k * 0.08, 0.17)
            place(buf, noise(1.4, 0.5), t, 0.05)
        elif kind == 'endcard':
            for n in [84, 88, 91, 96]:
                place(buf, tone(midi(n), 2.0, 'sine', decay=0.9, harmonics=[(2.01, 0.2)]), t, 0.09)


def main():
    data = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    dur = float(sys.argv[3]) if len(sys.argv) > 3 else data['duration']
    events = data['events']
    end_at = next((e['t'] for e in events if e['type'] == 'endcard'), None)
    buf = music(dur, end_at) * 0.9
    sfx(buf, events)
    buf = buf[: int(dur * SR)]
    # fades + gentle limiter + normalize to -1 dBFS
    n = buf.shape[0]
    fade_in = min(n, int(0.03 * SR))
    buf[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
    fade = min(n, int(0.6 * SR))
    buf[-fade:] *= np.linspace(1, 0, fade)[:, None]
    buf = np.tanh(buf * 1.4) / np.tanh(1.4)
    buf *= 0.89 / max(1e-6, np.abs(buf).max())
    pcm = (buf * 32767).astype('<i2')
    with wave.open(out, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


if __name__ == '__main__':
    main()
