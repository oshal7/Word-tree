#!/usr/bin/env python3
"""
Word Tree — the "Curious Fox" family: more playful puzzle-detective tracks in the same world
(plucked strings, woodwinds, woodblock ticks), each with its own matching sound effects.
Rendered as the same 46 s listening demos as directions.py.

  python3 scripts/music/fox_family.py OUT_DIR [C2 C3 C4 C5]
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import directions as D
from directions import (SR, DEMO, Mix, Sfx, midi, tt, noise, lp, hp, bp, attack, release, stereo, mixsum, scale,
                        modal, ks, harp, pizz, upright, flute, celesta, glock, kick, brush, rim, hat, shaker,
                        woodblock, pad, sub, reverb_ir, rng)

# ------------------------------------------------------------------ extra instruments
def clarinet(m, dur=0.5, vel=0.6):
    """Odd harmonics (closed pipe) + a little breath: the sneaky detective voice."""
    f = midi(m); sec = dur + 0.2; t = tt(sec)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.0 * t) * np.clip((t - 0.3) / 0.3, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * vib) / SR
    y = np.sin(ph) + 0.38 * np.sin(3 * ph) + 0.16 * np.sin(5 * ph) + 0.07 * np.sin(7 * ph) + 0.05 * np.sin(2 * ph)
    y += bp(noise(sec), 1500, 5000) * 0.02
    env = np.clip(t / 0.035, 0, 1) ** 1.5
    return release(lp(y * env, 3800), dur, 0.07) * vel * 0.33

def bassoon(m, dur=0.35, vel=0.7):
    """Reedy low woodwind for cheeky staccato bass lines."""
    f = midi(m); sec = dur + 0.15; t = tt(sec); y = np.zeros_like(t)
    for k in range(1, 12):
        if f * k > 6000: break
        a = k ** -0.7 * (1 + 1.6 * np.exp(-((f * k - 480) / 320) ** 2))
        y += a * np.sin(2 * np.pi * f * k * t + rng.uniform(0, 1))
    y += bp(noise(sec), 300, 2500) * 0.04
    env = np.clip(t / 0.022, 0, 1)
    return release(lp(y * env, 2200), dur, 0.05) * vel * 0.16

def vibes(m, vel=0.5, dur=1.2):
    """Vibraphone with motor tremolo (stereo)."""
    f = midi(m); sec = dur + 1.5; t = tt(sec)
    y = modal(f, [(1, 1, 0.9), (4.0, 0.22, 4.5), (10.0, 0.04, 11)], sec, vel, 1)
    y = release(y, dur, 0.35) * 0.45
    tr = 0.28 * np.sin(2 * np.pi * 5.4 * t)
    return (y * (1 + tr), y * (1 - tr))

def harpsichord(m, vel=0.5):
    f = midi(m)
    y = ks(f, 1.4, 0.996, 0.95) + 0.35 * ks(f * 2, 1.4, 0.993, 0.95)
    return attack(lp(hp(y, 180), 8000), 1) * vel * 0.32

def snare(vel=0.4):
    t = tt(0.25)
    y = bp(noise(0.25), 1500, 8000) * np.exp(-t * 26) + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30)
    return attack(y, 1) * vel * 0.4

def triangle(vel=0.3):
    return modal(4186, [(1, 1, 2.2), (2.9, 0.4, 3.5), (5.1, 0.2, 5)], 2.0, vel, 1) * 0.25

def swing8(beat, amt=0.16):
    """Swing: off-beat eighths land a triplet-ish late."""
    return beat + (amt if abs(beat % 1 - 0.5) < 1e-6 else 0)

# ------------------------------------------------------------------ C2 · Fox on the Case (cool swing detective)
def dir_C2():
    bpm = 116; b = 60 / bpm; bar = 4 * b
    WALK = [[43, 46, 50, 52], [43, 46, 50, 47], [48, 51, 55, 54], [41, 45, 48, 47],
            [46, 50, 53, 52], [39, 43, 46, 44], [45, 48, 51, 49], [38, 42, 45, 44]]
    VIB = [[55, 58, 62, 64], [55, 58, 62, 64], [58, 60, 63, 67], [57, 60, 63, 67],
           [57, 62, 65, 69], [55, 58, 61, 65], [55, 57, 60, 63], [54, 57, 60, 63]]
    MEL = {0: [(1.5, 67, .4), (2, 70, .4), (2.5, 72, .4), (3, 73, .4), (3.5, 74, .9)],
           1: [(1, 77, .4), (1.5, 74, .4), (2, 70, 1.5)],
           2: [(0.5, 72, .4), (1, 75, .4), (1.5, 79, .9), (2.5, 77, .4), (3, 75, .4), (3.5, 74, .4)],
           3: [(0, 72, 1.5), (2, 69, .4), (2.5, 72, .4), (3, 75, .9)],
           4: [(0, 74, 1.0), (1.5, 70, .4), (2, 74, .4), (2.5, 77, 1.4)],
           5: [(0, 79, 1.0), (1, 77, .4), (1.5, 75, .4), (2, 73, 1.5)],
           6: [(0.5, 72, .4), (1, 69, .4), (1.5, 72, .4), (2, 75, 1.5)],
           7: [(0, 74, .5), (0.5, 73, .5), (1, 74, .4), (1.5, 78, .4), (2, 81, 1.0), (3, 78, .4)]}
    mx = Mix()
    for i in range(int(DEMO / bar) + 1):
        t0 = i * bar; k = i % 8
        for j, m in enumerate(WALK[k]): mx.add(t0 + j * b, upright(m, 0.85 * b, 0.8 if j == 0 else 0.65), -0.05, send=0.1)
        for beat, dur in ((0, 1.2), (1.5, 0.45)):          # Charleston comp on vibes
            for j, n in enumerate(VIB[k]): mx.add(t0 + swing8(beat) * b + j * 0.004, vibes(n, 0.32, dur * b), 0.3, send=0.35)
        if i >= 1:
            for beat in range(4): mx.add(t0 + beat * b, brush(0.45), 0.2, send=0.15)
            for beat in (1, 3): mx.add(t0 + beat * b, rim(0.45), -0.3, send=0.15)
            for beat in (0, 1, 1.5, 2, 3, 3.5): mx.add(t0 + swing8(beat) * b, hat(0.3 if beat % 1 == 0 else 0.18), 0.45, send=0.05)
        if i >= 2:
            for beat, m, d in MEL[k]: mx.add(t0 + swing8(beat) * b, clarinet(m, d * b, 0.6), 0.05, send=0.3)
        if i >= 10 and k in (1, 5):                         # second chorus: pizzicato answers
            for j, n in enumerate([79, 77, 74, 70]): mx.add(t0 + (2.5 + j * 0.5) * b, pizz(n, 0.35), -0.4, send=0.25)
    ir = reverb_ir(2.0, 1.4, 5200)
    def err(mx, t):
        mx.add(t, upright(43, 0.18, 0.9), 0, send=0.1); mx.add(t + 0.15, upright(42, 0.3, 0.85), 0, send=0.1)
        mx.add(t, rim(0.4), 0.2, send=0.1)
    sfx = Sfx(voice=lambda n, v: mixsum(vibes(n, v * 0.9, 0.4), stereo(pizz(n, v * 0.5))), sparkle=lambda n, v: celesta(n, v),
              scale_=[67, 70, 72, 74, 77, 79], low=55, chord=[55, 58, 62, 64, 69], error=err,
              swell=lambda: pad([43, 50, 55, 58, 64], 1.8, 0.5, 1600, 0.3, 1.4))
    return mx, sfx, ir

# ------------------------------------------------------------------ C3 · Tiptoe Tea Party (whimsical, cheeky)
def dir_C3():
    bpm = 108; b = 60 / bpm; bar = 4 * b
    CH = [(46, [62, 65, 70]), (46, [63, 67, 70]), (46, [62, 65, 70]), (41, [63, 65, 69]),
          (43, [62, 67, 70]), (48, [63, 67, 70]), (41, [63, 65, 69]), (46, [62, 65, 70])]
    MEL = {0: [(0, 77, .3), (0.5, 74, .3), (1, 77, .3), (1.5, 82, .9), (3, 81, .3), (3.5, 79, .3)],
           1: [(0, 79, .3), (0.5, 75, .3), (1, 79, .3), (1.5, 82, .9), (3, 81, .3), (3.5, 79, .3)],
           2: [(0, 77, .3), (0.5, 74, .3), (1, 70, .3), (1.5, 74, .3), (2, 77, 1.4)],
           3: [(0, 75, .3), (0.5, 74, .3), (1, 72, .3), (1.5, 69, .3), (2, 72, 1.4)],
           4: [(0, 74, .3), (0.5, 79, .3), (1, 82, .9), (2, 81, .3), (2.5, 79, .3), (3, 77, .9)],
           5: [(0, 75, .3), (0.5, 79, .3), (1, 84, .9), (2, 82, .3), (2.5, 79, .3), (3, 75, .9)],
           6: [(0, 77, .3), (0.5, 81, .3), (1, 84, .3), (1.5, 81, .3), (2, 77, .3), (2.5, 75, .3), (3, 72, .4), (3.5, 69, .4)],
           7: [(0, 70, 1.5), (2, 77, .3), (2.5, 82, .9)]}
    mx = Mix()
    for i in range(int(DEMO / bar) + 1):
        t0 = i * bar; k = i % 8; root, v = CH[k]
        mx.add(t0, bassoon(root, 0.35 * b, 0.8), -0.1, send=0.15)            # oom
        mx.add(t0 + 2 * b, bassoon(root + 7 if root < 46 else root - 5, 0.35 * b, 0.7), -0.1, send=0.15)
        for beat in (1, 3):                                                   # pah (pizzicato)
            for j, n in enumerate(v): mx.add(t0 + beat * b + j * 0.005, pizz(n, 0.38), -0.3 + 0.3 * j, send=0.2)
        arp = v + [v[0] + 12, v[1] + 12, v[0] + 12, v[2]]
        for j in range(8): mx.add(t0 + j * 0.5 * b, harpsichord(arp[j % len(arp)] + 12, 0.22 if j % 2 else 0.3), 0.45, send=0.2)
        if i >= 1:
            for beat in (0.5, 1.5, 2.5, 3.5): mx.add(t0 + beat * b, woodblock(86 if beat in (0.5, 2.5) else 81, 0.16), 0.55, send=0.1)
            if k % 4 == 0: mx.add(t0, triangle(0.35), -0.5, send=0.3)
        if i >= 2:
            inst = clarinet if (i // 8) % 2 == 0 else flute
            for beat, m, d in MEL[k]: mx.add(t0 + beat * b, inst(m, d * b, 0.62), 0.1, send=0.3)
    ir = reverb_ir(2.0, 1.5, 5500)
    def err(mx, t):
        mx.add(t, bassoon(46, 0.12, 0.9), 0, send=0.1); mx.add(t + 0.14, bassoon(45, 0.25, 0.85), 0, send=0.1)
    sfx = Sfx(voice=lambda n, v: mixsum(stereo(harpsichord(n, v)), stereo(pizz(n, v * 0.6))), sparkle=lambda n, v: celesta(n, v),
              scale_=[70, 72, 74, 77, 79, 82], low=58, chord=[58, 62, 65, 70, 74], error=err,
              swell=lambda: pad([46, 53, 58, 62, 65], 1.8, 0.5, 1800, 0.3, 1.4))
    return mx, sfx, ir

# ------------------------------------------------------------------ C4 · Clockwork Clues (mysterious ticking, 6/8)
def dir_C4():
    e = 60 / 190; bar = 6 * e   # 6/8: e = one eighth note
    CH = [(38, [62, 69, 65, 69, 74, 69]), (34, [62, 65, 70, 65, 74, 70]), (43, [62, 67, 70, 67, 74, 70]), (45, [61, 64, 67, 64, 69, 67])]
    MEL = {0: [(0, 81, 3), (3, 82, 1), (4, 81, 1), (5, 79, 1)], 1: [(0, 77, 3), (3, 76, 3)],
           2: [(0, 77, 3), (3, 79, 1), (4, 77, 1), (5, 74, 1)], 3: [(0, 74, 6)],
           4: [(0, 79, 3), (3, 82, 3)], 5: [(0, 81, 2), (2, 79, 1), (3, 77, 3)],
           6: [(0, 76, 3), (3, 73, 3)], 7: [(0, 76, 2), (2, 79, 1), (3, 81, 3)]}
    mx = Mix()
    for i in range(int(DEMO / bar) + 1):
        t0 = i * bar; root, ost = CH[(i // 2) % 4]
        if i % 2 == 0:
            mx.add(t0, upright(root, 5.5 * e, 0.75), -0.05, send=0.15)
            mx.add(t0, pad([root + 24, root + 31], 2 * bar, 0.35, 900, 1.2, 1.5), send=0.4)
            if i >= 4:
                for j, n in enumerate(sorted(set(ost))[:4] + [ost[0] + 12, ost[1] + 12]): mx.add(t0 - 0.3 + j * 0.05, harp(n + 12, 0.22), 0.5, send=0.45)
        for j, n in enumerate(ost): mx.add(t0 + j * e, pizz(n, 0.42 if j in (0, 3) else 0.3), -0.25 if j % 2 else 0.15, send=0.25)
        for j in (0, 3): mx.add(t0 + j * e, woodblock(91 if j == 0 else 86, 0.22), 0.6, send=0.12)   # tick… tock
        if i >= 2:
            mx.add(t0, kick(0.3), send=0.02)
            for j in range(6): mx.add(t0 + j * e, shaker(0.18 if j % 3 else 0.26), -0.5, send=0.05)
        if i >= 4:
            for beat, m, d in MEL[(i - 4) % 8]:
                mx.add(t0 + beat * e, flute(m, d * e, 0.55), 0.1, send=0.35)
                if i >= 12: mx.add(t0 + beat * e, glock(m + 12, 0.22), -0.3, send=0.45)
    ir = reverb_ir(2.8, 2.1, 4600)
    sfx = Sfx(voice=lambda n, v: mixsum(stereo(pizz(n, v * 0.8, 0.7)), stereo(glock(n, v * 0.45))), sparkle=lambda n, v: glock(n, v),
              scale_=[74, 77, 79, 81, 84, 86], low=62, chord=[62, 65, 69, 74, 76], error='wood',
              swell=lambda: pad([50, 57, 62, 65, 69], 2.0, 0.5, 1500, 0.4, 1.6))
    return mx, sfx, ir

# ------------------------------------------------------------------ C5 · Fox Trot Finale (driving, excited — races & final stretch)
def dir_C5():
    bpm = 128; b = 60 / bpm; bar = 4 * b
    CH = [(47, [59, 62, 66]), (43, [59, 62, 67]), (50, [62, 66, 69]), (45, [61, 64, 69]),
          (40, [59, 64, 67]), (43, [62, 67, 71]), (45, [61, 64, 69]), (45, [61, 64, 67])]
    MEL = {0: [(0, 78, .4), (0.5, 78, .4), (1, 81, .4), (1.5, 78, .4), (2, 76, .4), (2.5, 74, .4), (3, 76, .9)],
           1: [(0, 74, .4), (0.5, 71, .4), (1, 74, .4), (1.5, 76, .4), (2, 78, 1.4), (3.5, 81, .4)],
           2: [(0, 83, .4), (0.5, 81, .4), (1, 78, .4), (1.5, 81, .4), (2, 83, 1.4), (3.5, 81, .4)],
           3: [(0, 78, 1.5), (2, 76, .4), (2.5, 73, .4), (3, 76, .9)],
           4: [(0, 79, .4), (0.5, 79, .4), (1, 83, .4), (1.5, 79, .4), (2, 76, .4), (2.5, 74, .4), (3, 76, .9)],
           5: [(0, 74, .4), (0.5, 79, .4), (1, 83, .4), (1.5, 86, .9), (2.5, 83, .4), (3, 81, .9)],
           6: [(0, 81, .4), (0.5, 78, .4), (1, 76, .4), (1.5, 73, .4), (2, 76, .4), (2.5, 78, .4), (3, 81, .4), (3.5, 85, .4)],
           7: [(0, 86, 1.0), (1, 85, .4), (1.5, 83, .4), (2, 81, 1.5)]}
    mx = Mix()
    for i in range(int(DEMO / bar) + 1):
        t0 = i * bar; k = i % 8; root, v = CH[k]
        for beat, iv in ((0, 0), (1.5, 0), (2, 7), (3.5, 12 if k % 2 else -2)): mx.add(t0 + beat * b, upright(root + iv, 0.45 * b, 0.8), -0.05, send=0.1)
        seq = [v[0], v[2], v[1] + 12, v[2], v[0] + 12, v[2], v[1] + 12, v[2]]
        for j, n in enumerate(seq): mx.add(t0 + j * 0.5 * b, pizz(n, 0.42 if j % 2 == 0 else 0.32), -0.3 if j % 2 else 0.25, send=0.2)
        if i >= 1:
            mx.add(t0, kick(0.5), send=0.02); mx.add(t0 + 2 * b, kick(0.45), send=0.02)
            for beat in (1, 3): mx.add(t0 + beat * b, snare(0.55), 0.1, send=0.18)
            mx.add(t0 + 3.75 * b, snare(0.2), 0.1, send=0.1)
            for j in range(16): mx.add(t0 + j * 0.25 * b, shaker(0.22 if j % 2 == 0 else 0.13), -0.45, send=0.04)
        if i >= 2:
            for beat, m, d in MEL[k]:
                mx.add(t0 + beat * b, flute(m, d * b, 0.62), 0.05, send=0.28)
                if i >= 10: mx.add(t0 + beat * b, glock(m + 12, 0.2), -0.35, send=0.35)
        if k == 7 and i >= 2:
            for j, n in enumerate([62, 66, 69, 74, 78, 81, 86]): mx.add(t0 + 3 * b + j * 0.05, harp(n, 0.3), 0.5, send=0.4)
    ir = reverb_ir(1.9, 1.3, 5500)
    sfx = Sfx(voice=lambda n, v: mixsum(stereo(pizz(n, v * 0.85, 0.7)), stereo(glock(n, v * 0.4))), sparkle=lambda n, v: glock(n, v),
              scale_=[71, 74, 76, 78, 81, 83], low=59, chord=[59, 62, 66, 69, 73], error='wood',
              swell=lambda: pad([47, 54, 59, 62, 66], 1.6, 0.5, 2000, 0.25, 1.2))
    return mx, sfx, ir

D.DIRS.update({'C2': ('fox-on-the-case', dir_C2), 'C3': ('tiptoe-tea-party', dir_C3),
               'C4': ('clockwork-clues', dir_C4), 'C5': ('fox-trot-finale', dir_C5)})

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    for k in (sys.argv[2:] or ['C2', 'C3', 'C4', 'C5']): D.render(k, out)
