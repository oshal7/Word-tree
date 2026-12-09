#!/usr/bin/env python3
"""
Word Tree background music — "Garden Stroll" (original composition, synthesized from scratch).

F major, 100 BPM, light swing, 16 bars (38.4 s), rendered as four layers that loop seamlessly and
play in sync, so the game can mix them live:
  bed     soft pad + kalimba arpeggios        (menus and in game)
  groove  upright bass, soft kick, shaker, snaps (in game)
  melody  marimba tune + glockenspiel sparkle  (menu, and in game as the tree nears the Crown)
  rush    hi-hats + offbeat stabs             (last 30 s, or one letter from the Crown)

Every layer is rendered circularly (tails wrap around, reverb is a circular convolution), so the
signal is exactly periodic. Each file is that loop with 0.5 s of the loop's end before it and 0.5 s
of its start after it; the player loops [0.5 s, 0.5 s + 38.4 s), which stays seamless whatever
delay the MP3 encoder/decoder adds.

Usage: python3 scripts/music/make-music.py [out_dir=audio] [--preview dir]
Needs numpy and ffmpeg.
"""
import os, subprocess, sys, tempfile, wave
import numpy as np

SR = 44100
BPM = 100
BEAT = 60 / BPM
BARS = 16
L = BARS * 4 * BEAT            # loop length in seconds (38.4)
N = int(round(L * SR))
PRE = 0.5                      # pre/post roll in seconds (must match js/music.js)
rng = np.random.default_rng(7)

def midi(m): return 440.0 * 2 ** ((m - 69) / 12)

def swing(b):
    """Light swing: off-beat 8ths and 16ths land a little late."""
    f = b % 1.0
    if abs(f - 0.5) < 1e-6: return b + 0.06
    if abs(f - 0.25) < 1e-6 or abs(f - 0.75) < 1e-6: return b + 0.03
    return b

class Track:
    """A stereo circular buffer: notes that run past the end wrap round to the start."""
    def __init__(self): self.buf = np.zeros((2, N))
    def add(self, beat, mono, pan=0.0, gain=1.0, human=True):
        t = swing(beat) * BEAT + (rng.normal(0, 0.003) if human else 0)
        start = int(round(t * SR)) % N
        th = (pan + 1) * np.pi / 4
        idx = (start + np.arange(len(mono))) % N
        np.add.at(self.buf[0], idx, mono * np.cos(th) * gain)
        np.add.at(self.buf[1], idx, mono * np.sin(th) * gain)

def tt(sec): return np.arange(int(sec * SR)) / SR

def fade_in(y, ms):
    n = min(len(y), int(SR * ms / 1000)); y[:n] *= np.linspace(0, 1, n); return y

def lowpass(y, cutoff):
    """One-pole low-pass (gentle), vectorised via FFT for speed."""
    Y = np.fft.rfft(y); f = np.fft.rfftfreq(len(y), 1 / SR)
    Y *= 1 / np.sqrt(1 + (f / cutoff) ** 2)
    return np.fft.irfft(Y, len(y))

def bandnoise(sec, lo, hi):
    n = int(sec * SR); x = rng.standard_normal(n)
    X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / SR)
    X *= ((f >= lo) & (f <= hi)) * 1.0
    y = np.fft.irfft(X, n); return y / (np.abs(y).max() + 1e-9)

# ---------------------------------------------------------------- instruments
def modal(f, partials, sec, vel, attack_ms=2):
    t = tt(sec); y = np.zeros_like(t)
    for ratio, amp, decay in partials:
        if f * ratio > SR / 2.2: continue
        y += amp * np.sin(2 * np.pi * f * ratio * t + rng.uniform(0, 0.3)) * np.exp(-decay * t)
    return fade_in(y * vel, attack_ms)

def marimba(f, vel=1.0):
    k = (f / 440) ** 0.5
    y = modal(f, [(1, 1.0, 2.6 * k), (3.93, 0.28, 9 * k), (9.24, 0.07, 22 * k)], 1.4, vel)
    click = lowpass(bandnoise(0.012, 800, 5000), 3000) * np.linspace(1, 0, int(0.012 * SR)) * 0.08 * vel
    y[:len(click)] += click
    return y

def kalimba(f, vel=1.0):
    k = (f / 440) ** 0.4
    return modal(f, [(1, 1.0, 2.0 * k), (2.0, 0.1, 5 * k), (5.94, 0.16, 14 * k)], 1.6, vel)

def glock(f, vel=1.0):
    return modal(f, [(1, 1.0, 1.8), (2.76, 0.35, 4.5), (5.40, 0.16, 8), (8.93, 0.06, 12)], 1.8, vel, 1)

def bass(f, dur, vel=1.0):
    sec = dur + 0.12; t = tt(sec)
    glide = 1 + 0.015 * np.exp(-t / 0.03)
    ph = 2 * np.pi * np.cumsum(f * glide) / SR
    y = np.sin(ph) + 0.32 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph)
    env = np.exp(-t * 2.6) * 0.75 + 0.25
    rel = np.clip((sec - t) / 0.12, 0, 1)
    y = lowpass(y * env * rel, 900)
    thump = bandnoise(0.02, 60, 400) * np.linspace(1, 0, int(0.02 * SR)) * 0.25
    y[:len(thump)] += thump
    return fade_in(y * vel, 4)

def pad(f, dur, vel=1.0):
    """Warm two-oscillator pad (one per side), soft attack and release."""
    sec = dur + 0.9; t = tt(sec)
    env = np.minimum(1, t / 0.45) * np.clip((sec - t) / 0.9, 0, 1)
    vib = 1 + 0.0025 * np.sin(2 * np.pi * 4.8 * t)
    out = []
    for cents in (-5, 5):
        fd = f * 2 ** (cents / 1200)
        ph = 2 * np.pi * np.cumsum(fd * vib) / SR
        y = sum(np.sin(k * ph) / k ** 1.7 for k in range(1, 8))
        out.append(lowpass(y * env * vel, 1800))
    return out  # left, right

def kick(vel=1.0):
    t = tt(0.35); f = 48 + 70 * np.exp(-t / 0.03)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 11)
    return fade_in(y * vel, 1)

def shaker(vel=1.0):
    n = bandnoise(0.07, 5000, 12000); t = tt(0.07)
    return fade_in(n * np.exp(-t * 55) * vel, 6)

def snap(vel=1.0):
    t = tt(0.12)
    y = bandnoise(0.12, 1200, 4200) * np.exp(-t * 48) + 0.4 * np.sin(2 * np.pi * 1850 * t) * np.exp(-t * 70)
    return fade_in(y * vel, 1)

def hat(vel=1.0, open_=False):
    sec = 0.18 if open_ else 0.045; t = tt(sec)
    return fade_in(bandnoise(sec, 7000, 16000) * np.exp(-t * (18 if open_ else 80)) * vel, 1)

# ---------------------------------------------------------------- the song
# One chord per bar (bar 16 splits Gm7 | C7). Pad voicings around middle C; bass roots below.
CHORDS = [
    ('Fmaj7', [57, 60, 64, 65], 41), ('Dm9', [57, 60, 64, 65], 38), ('Bbmaj7', [58, 62, 65, 69], 46), ('C7sus', [58, 60, 65, 67], 48),
    ('Am7', [57, 60, 64, 67], 45), ('Dm7', [57, 60, 62, 65], 38), ('Gm7', [55, 58, 62, 65], 43), ('C7', [55, 58, 60, 64], 48),
    ('Bbmaj7', [58, 62, 65, 69], 46), ('Am7', [57, 60, 64, 67], 45), ('Gm7', [55, 58, 62, 65], 43), ('F/A', [57, 60, 64, 65], 45),
    ('Bbmaj7', [58, 62, 65, 69], 46), ('Bbm6', [58, 61, 65, 67], 46), ('F/C', [57, 60, 64, 65], 48), ('Gm7', [55, 58, 62, 65], 43),
]
C7_HALF = [55, 58, 60, 64]  # second half of bar 4 and bar 16

# Melody: (bar, beat, length in beats, midi note)
MEL = [
    (0, 0, .5, 72), (0, .5, .5, 69), (0, 1, .5, 72), (0, 1.5, .5, 74), (0, 2, 1, 72), (0, 3.5, .5, 69),
    (1, 0, 1, 77), (1, 1, .5, 76), (1, 1.5, .5, 74), (1, 2, 1.5, 72), (1, 3.5, .5, 74),
    (2, 0, .5, 74), (2, .5, .5, 77), (2, 1, 1, 81), (2, 2, .5, 79), (2, 2.5, .5, 77), (2, 3, 1, 74),
    (3, 0, 1, 77), (3, 1, 1, 79), (3, 2, 1, 76), (3, 3, .5, 79),
    (4, 0, .5, 76), (4, .5, .5, 79), (4, 1, 1, 81), (4, 2, .5, 79), (4, 2.5, .5, 76), (4, 3, 1, 72),
    (5, 0, 1, 77), (5, 1, .5, 76), (5, 1.5, .5, 77), (5, 2, 1.5, 81), (5, 3.5, .5, 79),
    (6, 0, .5, 77), (6, .5, .5, 74), (6, 1, 1, 70), (6, 2, .5, 74), (6, 2.5, .5, 77), (6, 3, 1, 76),
    (7, 0, .5, 76), (7, .5, .5, 74), (7, 1, .5, 72), (7, 1.5, .5, 70), (7, 2, 1, 67), (7, 3.5, .5, 72),
    (8, 0, .5, 74), (8, .5, .5, 77), (8, 1, 1, 81), (8, 2, .5, 77), (8, 2.5, .5, 81), (8, 3, 1, 84),
    (9, 0, 1, 81), (9, 1, .5, 79), (9, 1.5, .5, 76), (9, 2, 1, 72), (9, 3, .5, 76), (9, 3.5, .5, 79),
    (10, 0, 1, 77), (10, 1, .5, 74), (10, 1.5, .5, 77), (10, 2, .5, 79), (10, 2.5, .5, 81), (10, 3, 1, 82),
    (11, 0, 1.5, 81), (11, 1.5, .5, 79), (11, 2, 1, 77), (11, 3, .5, 72), (11, 3.5, .5, 74),
    (12, 0, .5, 77), (12, .5, .5, 74), (12, 1, .5, 77), (12, 1.5, 1, 81), (12, 2.5, .5, 79), (12, 3, 1, 77),
    (13, 0, 1, 77), (13, 1, .5, 73), (13, 1.5, .5, 77), (13, 2, 1.5, 79), (13, 3.5, .5, 77),
    (14, 0, 1, 76), (14, 1, .5, 72), (14, 1.5, .5, 69), (14, 2, 2, 72),
    (15, 0, .5, 70), (15, .5, .5, 74), (15, 1, .5, 77), (15, 1.5, .5, 76), (15, 2, .5, 76), (15, 2.5, .5, 74), (15, 3, 1, 67),
]

def voicing(bar, beat):
    name, v, _ = CHORDS[bar]
    if (bar in (3, 15)) and beat >= 2: return C7_HALF
    return v

def build():
    bed, groove, melody, rush = Track(), Track(), Track(), Track()
    # ---- bed: pad + kalimba arpeggios
    ARP = [0, 2, 1, 3, 2, 1, 3, 2]
    for bar, (name, v, root) in enumerate(CHORDS):
        b0 = bar * 4
        halves = [(0, 2, v), (2, 2, C7_HALF)] if bar in (3, 15) else [(0, 4, v)]
        for start, length, notes in halves:
            for m in notes:
                l, r = pad(midi(m), length * BEAT, 0.105)
                bed.add(b0 + start, l, pan=-0.7, human=False); bed.add(b0 + start, r, pan=0.7, human=False)
        for i, k in enumerate(ARP):
            beat = i * 0.5
            notes = voicing(bar, beat)
            vel = (0.9 if i % 2 == 0 else 0.55) * (1.0 if i != 0 else 1.15) * rng.uniform(0.9, 1.05)
            bed.add(b0 + beat, kalimba(midi(notes[k] + 12), vel * 0.3), pan=0.35)
    # ---- groove: bass, kick, shaker, snaps
    for bar, (name, v, root) in enumerate(CHORDS):
        b0 = bar * 4
        nxt = CHORDS[(bar + 1) % BARS][2]
        r2 = 48 if bar in (3, 15) else root  # C7 in the second half
        fifth = root + 7 if root + 7 <= 52 else root - 5
        approach = nxt - 1 if (bar % 2 == 1 or (nxt + 2) % 12 == 11) else nxt + 2  # chromatic from below / step from above (never a B natural)
        bass_notes = [(0, 1.5, root, 1.0), (1.5, .5, fifth, .7), (2, 1.5, r2, .9), (3.5, .5, approach, .65)]
        for beat, dur, m, vel in bass_notes:
            groove.add(b0 + beat, bass(midi(m), dur * BEAT * 0.92, vel * 0.55), pan=0)
        for beat in (0, 2):
            groove.add(b0 + beat, kick(0.5), human=False)
        if bar % 2 == 1: groove.add(b0 + 3.5, kick(0.28))
        for beat in (1, 3):
            groove.add(b0 + beat, snap(0.16), pan=-0.25)
        for s16 in range(16):
            beat = s16 * 0.25
            acc = 1.0 if s16 % 4 == 2 else 0.7 if s16 % 2 == 0 else 0.45
            groove.add(b0 + beat, shaker(0.09 * acc * rng.uniform(0.85, 1.1)), pan=0.45)
    # ---- melody: marimba, with glockenspiel sparkle in the second half
    for bar, beat, length, m in MEL:
        vel = 0.85 if beat % 1 == 0 else 0.7
        melody.add(bar * 4 + beat, marimba(midi(m), vel), pan=-0.12)
        if bar >= 8:
            melody.add(bar * 4 + beat, glock(midi(m + 12), vel * 0.16), pan=0.2)
    # ---- rush: hats + offbeat stabs
    for bar in range(BARS):
        b0 = bar * 4
        for s16 in range(16):
            beat = s16 * 0.25
            if s16 % 4 == 2: rush.add(b0 + beat, hat(0.26, open_=True), pan=0.3)
            else: rush.add(b0 + beat, hat(0.14 if s16 % 2 else 0.2), pan=0.3)
        for beat in (0.5, 1.5, 2.5, 3.5):
            for m in voicing(bar, beat)[1:]:
                rush.add(b0 + beat, marimba(midi(m + 12), 0.22) * np.exp(-tt(1.4) * 6), pan=-0.3)
        rush.add(b0, kick(0.2), human=False)
    return {'bed': bed, 'groove': groove, 'melody': melody, 'rush': rush}

# ---------------------------------------------------------------- space
def reverb_ir(sec=1.9, rt=1.5, seed=3):
    r = np.random.default_rng(seed); n = int(sec * SR); t = np.arange(n) / SR
    out = []
    for ch in range(2):
        x = r.standard_normal(n) * np.exp(-6.9 * t / rt)
        x = lowpass(x, 5200)
        x[:int(0.018 * SR)] = 0  # pre-delay
        out.append(x / np.sqrt(np.sum(x ** 2)))
    return out

def circular_reverb(buf, wet):
    if wet <= 0: return buf
    ir = reverb_ir()
    out = buf.copy()
    for ch in range(2):
        H = np.fft.rfft(ir[ch], N)
        out[ch] += wet * np.fft.irfft(np.fft.rfft(buf[ch]) * H, N)
    return out

WET = {'bed': 0.32, 'groove': 0.08, 'melody': 0.3, 'rush': 0.12}

def write_wav(path, stereo):
    y = np.clip(stereo, -1, 1)
    data = (y.T * 32767).astype('<i2').tobytes()
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data)

def encode(wav, out, kbps):
    args = ['ffmpeg', '-y', '-loglevel', 'error', '-i', wav]
    if out.endswith('.m4a'): args += ['-c:a', 'aac', '-b:a', f'{kbps}k', '-movflags', '+faststart']
    else: args += ['-c:a', 'libmp3lame', '-q:a', str(kbps)]
    subprocess.run(args + [out], check=True)

def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'audio'
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    os.makedirs(out_dir, exist_ok=True)
    tracks = build()
    stems = {k: circular_reverb(t.buf, WET[k]) for k, t in tracks.items()}
    # Balance: one common gain so the loudest combination (everything) peaks at -2 dBFS.
    full = sum(stems.values())
    g = 0.79 / np.abs(full).max()
    pre = int(PRE * SR)
    tmp = tempfile.mkdtemp()
    for k, s in stems.items():
        s = s * g
        rolled = np.concatenate([s[:, -pre:], s, s[:, :pre]], axis=1)
        wav = os.path.join(tmp, k + '.wav'); write_wav(wav, rolled)
        encode(wav, os.path.join(out_dir, f'music-{k}.mp3'), 7 if k == 'rush' else 5)  # LAME VBR: tiny codec error, loops cleanly
        rms = np.sqrt(np.mean(s ** 2)); print(f'{k:7s} rms {20*np.log10(rms+1e-9):6.1f} dBFS  peak {20*np.log10(np.abs(s).max()):5.1f} dBFS')
    if preview:
        os.makedirs(preview, exist_ok=True)
        S = {k: v * g for k, v in stems.items()}
        menu = S['bed'] + S['melody'] * 0.8
        # In-game story: groove alone → melody joins → rush for the final stretch.
        game = np.concatenate([S['bed'] + S['groove'], S['bed'] + S['groove'] + S['melody'], S['bed'] + S['groove'] + S['melody'] + S['rush']], axis=1)
        for name, y in (('menu', menu), ('game', game)):
            wav = os.path.join(tmp, name + '.wav'); write_wav(wav, y / max(1, np.abs(y).max() / 0.89))
            encode(wav, os.path.join(preview, f'word-tree-music-{name}.mp3'), 2)
    print('loop', L, 's')

if __name__ == '__main__':
    main()
