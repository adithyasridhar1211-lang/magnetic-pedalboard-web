"""Placeholder dry-guitar (DI) loops, synthesised with Karplus-Strong plucked strings.
Replace with real DI recordings later (same names, mono, 48 kHz).
Run: python3 tools/make_clips.py  ->  public/audio/*.wav"""
import numpy as np, os, wave

FS = 48000
rng = np.random.default_rng(7)
OPEN = [40, 45, 50, 55, 59, 64]          # E2 A2 D3 G3 B3 E4 (MIDI)


def midi_hz(m): return 440.0 * 2 ** ((m - 69) / 12)


def pluck(freq, dur, vel=1.0, mute=False, bright=0.5, pick_pos=0.18):
    """Karplus-Strong with fractional-delay tuning, pick-position comb and loss filter."""
    n = int(dur * FS)
    period = FS / freq
    N = int(np.floor(period - 0.5)); frac = period - 0.5 - N   # 0.5 sample from the averaging filter
    c = (1 - frac) / (1 + frac)                                  # allpass for fractional delay
    exc = rng.uniform(-1, 1, N)
    # soften the pick (brightness) and add pick-position comb
    a = 0.25 + 0.7 * bright
    for i in range(1, N): exc[i] = a * exc[i] + (1 - a) * exc[i - 1]
    k = max(1, int(pick_pos * N)); exc = exc - np.roll(exc, k)
    buf = exc * vel
    out = np.zeros(n)
    loss = 0.996 if not mute else 0.93
    damp = 0.5 if not mute else 0.35
    idx = 0; ap_x1 = 0.0; ap_y1 = 0.0; prev = 0.0
    for t in range(n):
        x = buf[idx]
        y = loss * ((1 - damp) * x + damp * prev); prev = x
        ap = c * y + ap_x1 - c * ap_y1; ap_x1 = y; ap_y1 = ap
        buf[idx] = ap; out[t] = x
        idx += 1
        if idx >= N: idx = 0
    env = np.ones(n)
    rel = int(0.02 * FS)
    env[-rel:] = np.linspace(1, 0, rel)
    return out * env


def body(sig):
    """Very light 'pickup + body' colour: gentle resonances and a pickup-ish treble roll-off."""
    from scipy.signal import lfilter
    def peak(f0, q, g_db):
        A = 10 ** (g_db / 40); w = 2 * np.pi * f0 / FS; al = np.sin(w) / (2 * q)
        b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
        return np.array(b) / a[0], np.array(a) / a[0]
    for f0, q, g in ((110, 2, 2.5), (240, 1.5, 1.5), (2800, 0.8, 3.0)):
        b, a = peak(f0, q, g); sig = lfilter(b, a, sig)
    # pickup resonance roll-off above ~5 kHz
    w = np.exp(-2 * np.pi * 5200 / FS); sig = lfilter([1 - w], [1, -w], sig)
    return sig


def render(events, length):
    """events: (time_s, midi, dur_s, vel, mute, bright). Tails wrap around so the loop is seamless."""
    out = np.zeros(int(length * FS))
    for t, m, d, v, mute, br in events:
        s = pluck(midi_hz(m), d + 0.05, v, mute, br)
        i0 = int(t * FS)
        for j in range(len(s)):
            out[(i0 + j) % len(out)] += s[j]
    out = body(out)
    out /= np.max(np.abs(out)) + 1e-9
    return out * 0.5    # DI level: peaks around -6 dBFS


def strum(t, frets, dur, vel=0.9, down=True, spread=0.012, mute=False, bright=0.5):
    """frets: 6 entries (low E -> high E), None = not played."""
    strings = [(i, f) for i, f in enumerate(frets) if f is not None]
    if not down: strings = strings[::-1]
    ev = []
    for k, (i, f) in enumerate(strings):
        ev.append((t + k * spread, OPEN[i] + f, dur, vel * (0.85 + 0.15 * rng.random()), mute, bright))
    return ev


def chords_clip():
    bpm = 92; beat = 60 / bpm; bar = 4 * beat
    prog = [[0, 2, 2, 0, 0, 0],            # Em
            [None, 3, 2, 0, 1, 0],         # C
            [3, 2, 0, 0, 0, 3],            # G
            [None, None, 0, 2, 3, 2]]      # D
    ev = []
    pattern = [(0, True, 1.0), (1, True, 0.6), (1.5, False, 0.55), (2.5, False, 0.6), (3, True, 0.75), (3.5, False, 0.55)]
    for b, ch in enumerate(prog):
        for pos, down, v in pattern:
            ev += strum(b * bar + pos * beat, ch, beat * 1.6, v, down)
    return render(ev, 4 * bar)


def riff_clip():
    bpm = 100; e = 60 / bpm / 2   # eighths, A minor pentatonic lick
    notes = [(0, 57), (1, 60), (2, 62), (3, 64), (4, 62), (5, 60), (6, 57), (7, 55),
             (8, 57), (10, 60), (11, 62), (12, 64), (13, 67), (14, 64), (15, 62),
             (16, 64), (17, 62), (18, 60), (19, 57), (20, 60), (22, 57), (24, 55), (26, 57)]
    ev = [(i * e, m, e * 1.8 if i in (8, 24, 26) else e * 1.1, 0.9, False, 0.6) for i, m in notes]
    return render(ev, 32 * e)


def arp_clip():
    bpm = 84; s = 60 / bpm / 2
    shapes = {'Am': [None, 0, 2, 2, 1, 0], 'F': [1, 3, 3, 2, 1, 1], 'C': [None, 3, 2, 0, 1, 0], 'G': [3, 2, 0, 0, 0, 3]}
    order = [1, 2, 3, 4, 5, 4, 3, 2]
    ev = []
    for b, name in enumerate(['Am', 'F', 'C', 'G']):
        fr = shapes[name]; strings = [i for i, f in enumerate(fr) if f is not None]
        seq = [strings[min(k, len(strings) - 1)] if k < len(strings) else strings[-1] for k in range(6)]
        pick = [strings[0], strings[2 % len(strings)], strings[3 % len(strings)], strings[-1], strings[-2], strings[3 % len(strings)], strings[2 % len(strings)], strings[1]]
        for k, st in enumerate(pick):
            ev.append(((b * 8 + k) * s, OPEN[st] + fr[st], s * 3.5, 0.75, False, 0.45))
    return render(ev, 32 * s)


def power_clip():
    bpm = 120; e = 60 / bpm / 2
    pat = [('E5', 0, True), ('E5', 1, True), ('E5', 2, True), ('G5', 3, False), ('E5', 4, True), ('E5', 5, True),
           ('A5', 6, False), ('G5', 7, False)]
    shapes = {'E5': [0, 2, 2, None, None, None], 'G5': [3, 5, 5, None, None, None], 'A5': [None, 0, 2, 2, None, None],
              'D5': [None, None, 0, 2, 3, None]}
    ev = []
    for bar in range(4):
        for name, pos, mute in pat:
            nm = 'D5' if (bar == 3 and pos >= 6) else name
            ev += strum((bar * 8 + pos) * e, shapes[nm], e * (0.8 if mute else 1.8), 0.95, True, 0.006, mute, 0.55)
    return render(ev, 32 * e)


def funk_clip():
    bpm = 104; sx = 60 / bpm / 4
    e9 = [None, 7, 6, 7, 7, None]     # E9 shape on the A string
    hits = [0, 3, 6, 8, 10, 11, 14]
    ev = []
    for bar in range(2):
        for h in range(16):
            t = (bar * 16 + h) * sx
            if h in hits:
                ev += strum(t, e9, sx * 1.6, 0.85, h % 2 == 0, 0.004, False, 0.7)
            else:
                ev += strum(t, e9, sx * 0.4, 0.35, h % 2 == 0, 0.004, True, 0.5)   # ghost chucks
    return render(ev, 32 * sx)


def write_wav(path, x):
    x = np.clip(x, -1, 1); pcm = (x * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(FS); w.writeframes(pcm.tobytes())


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(__file__), '..', 'public', 'audio'); os.makedirs(out, exist_ok=True)
    for name, fn in (('chords', chords_clip), ('riff', riff_clip), ('arpeggio', arp_clip),
                     ('power-chords', power_clip), ('funk', funk_clip)):
        x = fn(); write_wav(os.path.join(out, name + '.wav'), x)
        print(name, round(len(x) / FS, 2), 's')
