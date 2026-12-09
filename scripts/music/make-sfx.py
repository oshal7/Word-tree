#!/usr/bin/env python3
"""
Word Tree sound effects in the "Curious Fox" palette (pizzicato + harp + woodblock + glockenspiel, D dorian),
so every moment of a round sounds like part of the soundtrack.

  python3 scripts/music/make-sfx.py [OUT_DIR]   → audio/sfx-*.mp3

  place0…place4  a word grows — higher and brighter the closer it gets to the Crown
  other          a rival / teammate placed a word (quiet)
  reject         not a word / not allowed: a gentle woodblock "tok-tok"
  hint, hint2    twinkle; the second press (shows the letter) adds a note
  oneaway        one letter from the Crown: anticipation shimmer
  win            Crown reached: rising run, chord, sparkle cascade
  lose           time's up: a soft falling phrase
  go             round starts: quick harp sweep
  tick           last seconds of the clock
"""
import os, sys, wave, subprocess, tempfile
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from directions import SR, Mix, pizz, harp, glock, woodblock, kick, pad, upright, stereo, mixsum, reverb_ir

SC = [74, 76, 79, 81, 83, 86, 88]          # D dorian pentatonic, the music's key
IR = reverb_ir(1.8, 1.3, 5500)

def voice(n, v):  # the "word grew" pluck: pizzicato + harp
    return mixsum(stereo(pizz(n, v * 0.9, 0.7)), stereo(harp(n, v * 0.5)))

def render(build, sec):
    mx = Mix(sec); build(mx); return mx.render(IR)

def place(level):
    def b(mx):
        n = SC[level]
        mx.add(0.0, voice(n, 0.85), 0.1, send=0.3)
        mx.add(0.07, voice(n + 7 if level < 3 else n + 12, 0.45), -0.15, send=0.35)
        if level >= 2: mx.add(0.14, glock(n + 12, 0.3 + 0.05 * level), 0.3, send=0.45)
    return b

def other(mx): mx.add(0, pizz(62, 0.5), 0.3, send=0.3)
def reject(mx):
    mx.add(0, woodblock(72, 0.75), -0.1, send=0.15); mx.add(0.12, woodblock(67, 0.65), 0.1, send=0.15)
def hint(second):
    def b(mx):
        notes = [SC[2] + 12, SC[4] + 12] + ([SC[5] + 12] if second else [])
        for i, n in enumerate(notes): mx.add(i * 0.08, harp(n, 0.5), -0.3 + i * 0.3, send=0.5)
    return b
def oneaway(mx):
    for i, n in enumerate(SC[2:] + [SC[0] + 12, SC[1] + 12]): mx.add(i * 0.045, glock(n + 12, 0.32), -0.6 + i * 0.25, send=0.55)
def win(mx):
    run = SC[:5] + [x + 12 for x in SC[:4]]
    for i, n in enumerate(run): mx.add(i * 0.055, voice(n, 0.6 + i * 0.03), -0.5 + i * 0.12, send=0.35)
    tc = len(run) * 0.055 + 0.05
    for n in (62, 65, 69, 72, 76): mx.add(tc, voice(n, 0.7), 0, gain=0.8, send=0.4)
    for i, n in enumerate(reversed(run[3:])): mx.add(tc + 0.15 + i * 0.09, glock(n + 12, 0.35), 0.5 - i * 0.2, send=0.6)
    mx.add(tc, pad([50, 57, 62, 65, 69], 1.8, 0.5, 1800, 0.3, 1.4), 0, send=0.5)
    mx.add(tc, upright(38, 1.0, 0.8), 0, send=0.1)
def lose(mx):
    for i, n in enumerate([81, 77, 74, 69]): mx.add(i * 0.16, voice(n, 0.55 - i * 0.05), 0.3 - i * 0.2, send=0.4)
    mx.add(0.64, upright(38, 0.8, 0.6), 0, send=0.1)
def go(mx):
    for i, n in enumerate([62, 65, 69, 74, 77, 81]): mx.add(i * 0.04, harp(n, 0.32 + i * 0.03), -0.5 + i * 0.2, send=0.4)
def tick(mx): mx.add(0, woodblock(91, 0.5), 0.2, send=0.1)

SFX = {f'place{i}': (place(i), 1.6, 0.5) for i in range(5)}
SFX.update({'other': (other, 0.8, 0.2), 'reject': (reject, 0.8, 0.42), 'hint': (hint(False), 1.6, 0.4), 'hint2': (hint(True), 1.6, 0.42),
            'oneaway': (oneaway, 1.8, 0.4), 'win': (win, 3.4, 0.62), 'lose': (lose, 2.4, 0.42), 'go': (go, 1.6, 0.36), 'tick': (tick, 0.4, 0.28)})

def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'audio'
    os.makedirs(out, exist_ok=True); tmp = tempfile.mkdtemp()
    for name, (b, sec, peak) in SFX.items():
        y = render(b, sec)
        y *= peak / (np.abs(y).max() + 1e-9)
        n = y.shape[1]; fade = int(0.25 * SR)
        y[:, n - fade:] *= np.linspace(1, 0, fade) ** 2
        wav = os.path.join(tmp, name + '.wav')
        with wave.open(wav, 'wb') as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1).T * 32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-q:a', '5', os.path.join(out, f'sfx-{name}.mp3')], check=True)
    print('wrote', len(SFX), 'sound effects to', out)

if __name__ == '__main__':
    main()
