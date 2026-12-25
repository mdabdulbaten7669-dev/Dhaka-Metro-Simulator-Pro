import math
import os
import random
import struct
import wave

OUT_DIR = "public/audio/sfx"
os.makedirs(OUT_DIR, exist_ok=True)
SR = 44100


def write_stereo_wav(filename, left, right):
    path = os.path.join(OUT_DIR, filename)
    n = min(len(left), len(right))
    with wave.open(path, "w") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        buf = bytearray()
        for i in range(n):
            lv = max(-1.0, min(1.0, left[i]))
            rv = max(-1.0, min(1.0, right[i]))
            buf += struct.pack("<hh", int(lv * 32767), int(rv * 32767))
        wf.writeframes(buf)
    size_kb = os.path.getsize(path) / 1024.0
    print(f"Wrote {filename} ({n/SR:.2f}s, {size_kb:.0f} KB)")


def crossfade_loop(samples, fade_s=0.45):
    fade = min(int(fade_s * SR), len(samples) // 4)
    out = samples[:]
    for i in range(fade):
        t = i / fade
        a = math.sin(t * math.pi * 0.5)
        b = math.cos(t * math.pi * 0.5)
        out[i] = samples[i] * a + samples[-fade + i] * b
    return out[:-fade]


def make_cwr_glide():
    """Smooth Continuous Welded Rail stereo rolling glide ambience (ZERO knocking!)."""
    dur = 8.5
    n = int(dur * SR)
    rng = random.Random(42)
    l_out = [0.0] * n
    r_out = [0.0] * n
    b0l = b1l = b2l = 0.0
    b0r = b1r = b2r = 0.0
    for i in range(n):
        wl = rng.uniform(-1, 1)
        wr = rng.uniform(-1, 1) * 0.65 + wl * 0.35
        b0l = 0.996 * b0l + wl * 0.04
        b1l = 0.972 * b1l + wl * 0.09
        b2l = 0.89 * b2l + wl * 0.08
        b0r = 0.996 * b0r + wr * 0.04
        b1r = 0.972 * b1r + wr * 0.09
        b2r = 0.89 * b2r + wr * 0.08
        swell = 0.92 + 0.08 * math.sin(2 * math.pi * i / (SR * 4.0))
        l_out[i] = (b0l * 0.65 + b1l * 0.35 + b2l * 0.09) * swell
        r_out[i] = (b0r * 0.65 + b1r * 0.35 + b2r * 0.09) * swell
    write_stereo_wav("cwr_glide.wav", crossfade_loop(l_out), crossfade_loop(r_out))


def make_monsoon_rain():
    """Lush stereo tropical monsoon rain softly pattering on metro car roof & glass."""
    dur = 8.5
    n = int(dur * SR)
    rng = random.Random(101)
    l_out = [0.0] * n
    r_out = [0.0] * n
    bl = br = 0.0
    # Pre-seed gentle droplet taps
    drops_l = [0.0] * n
    drops_r = [0.0] * n
    for _ in range(420):
        pos = rng.randint(0, n - 900)
        amp = rng.uniform(0.05, 0.16)
        freq = rng.uniform(1400, 3600)
        decay = rng.uniform(0.008, 0.02)
        pan = rng.uniform(0.2, 0.8)
        for k in range(int(decay * SR)):
            e = math.exp(-k / (decay * SR * 0.3)) * amp
            s = math.sin(2 * math.pi * freq * k / SR) * e
            drops_l[pos + k] += s * (1 - pan)
            drops_r[pos + k] += s * pan
    for i in range(n):
        wl = rng.uniform(-1, 1)
        wr = rng.uniform(-1, 1)
        bl = 0.94 * bl + wl * 0.09
        br = 0.94 * br + wr * 0.09
        l_out[i] = bl * 0.45 + (wl - bl) * 0.14 + drops_l[i]
        r_out[i] = br * 0.45 + (wr - br) * 0.14 + drops_r[i]
    write_stereo_wav("monsoon_rain.wav", crossfade_loop(l_out), crossfade_loop(r_out))


def make_chime(filename, notes, note_gap=0.16, tail=1.2):
    """Warm acoustic metro station chime with stereo hall reverb."""
    total_s = len(notes) * note_gap + tail
    n = int(total_s * SR)
    dry = [0.0] * n
    for idx, freq in enumerate(notes):
        start = int(idx * note_gap * SR)
        for i in range(start, n):
            t = (i - start) / SR
            env = (1.0 - math.exp(-t * 140.0)) * math.exp(-t * 3.4)
            tone = (
                math.sin(2 * math.pi * freq * t) * 0.68
                + math.sin(2 * math.pi * freq * 2.0 * t) * 0.22 * math.exp(-t * 5.0)
                + math.sin(2 * math.pi * freq * 3.0 * t) * 0.08 * math.exp(-t * 7.5)
            )
            dry[i] += tone * env * 0.42
    # Stereo early reflections
    l_out = dry[:]
    r_out = dry[:]
    taps = [(0.027, 0.28), (0.059, 0.20), (0.112, 0.14), (0.185, 0.09)]
    for d_s, g in taps:
        d = int(d_s * SR)
        for i in range(d, n):
            l_out[i] += dry[i - d] * g
            r_out[i] += dry[i - int(d * 1.07)] * g * 0.92 if i >= int(d * 1.07) else 0
    write_stereo_wav(filename, l_out, r_out)


def make_brake_hiss():
    """Realistic pneumatic air-brake pressure release hiss."""
    dur = 1.6
    n = int(dur * SR)
    rng = random.Random(77)
    l_out = [0.0] * n
    r_out = [0.0] * n
    prev_l = prev_r = 0.0
    for i in range(n):
        t = i / SR
        env = math.sin(min(1.0, t / 0.04) * math.pi * 0.5) * math.exp(-t * 2.4)
        wl = rng.uniform(-1, 1)
        wr = rng.uniform(-1, 1)
        hpl = wl - prev_l * 0.86
        hpr = wr - prev_r * 0.86
        prev_l = wl
        prev_r = wr
        l_out[i] = hpl * env * 0.22
        r_out[i] = hpr * env * 0.22
    write_stereo_wav("brake_hiss.wav", l_out, r_out)


def make_dhaka_ambient():
    """Soft distant elevated-height Dhaka urban air ambience for menu & stations."""
    dur = 8.0
    n = int(dur * SR)
    rng = random.Random(303)
    l_out = [0.0] * n
    r_out = [0.0] * n
    al = ar = 0.0
    for i in range(n):
        wl = rng.uniform(-1, 1)
        wr = rng.uniform(-1, 1)
        al = 0.992 * al + wl * 0.03
        ar = 0.992 * ar + wr * 0.03
        l_out[i] = al * 0.55
        r_out[i] = ar * 0.55
    write_stereo_wav("dhaka_ambient.wav", crossfade_loop(l_out), crossfade_loop(r_out))


def make_mrt_horn():
    """Warm dual-tone MRT Line-6 air horn (Eb4 + G4 brass harmonics, loopable)."""
    dur = 2.0
    n = int(dur * SR)
    l_out = [0.0] * n
    r_out = [0.0] * n
    for i in range(n):
        t = i / SR
        s1 = (
            math.sin(2 * math.pi * 311.13 * t) * 0.55
            + math.sin(2 * math.pi * 622.26 * t) * 0.26
            + math.sin(2 * math.pi * 933.39 * t) * 0.12
        )
        s2 = (
            math.sin(2 * math.pi * 392.0 * t) * 0.55
            + math.sin(2 * math.pi * 784.0 * t) * 0.25
            + math.sin(2 * math.pi * 1176.0 * t) * 0.10
        )
        l_out[i] = (s1 * 0.58 + s2 * 0.42) * 0.36
        r_out[i] = (s1 * 0.42 + s2 * 0.58) * 0.36
    write_stereo_wav("mrt_horn.wav", crossfade_loop(l_out, 0.15), crossfade_loop(r_out, 0.15))


if __name__ == "__main__":
    make_cwr_glide()
    make_monsoon_rain()
    make_dhaka_ambient()
    make_chime("pa_chime.wav", [523.25, 659.25, 783.99, 1046.5], 0.15, 1.35)
    make_chime("door_open_chime.wav", [523.25, 659.25, 783.99], 0.16, 1.0)
    make_chime("door_close_chime.wav", [783.99, 659.25, 523.25, 523.25], 0.16, 0.9)
    make_brake_hiss()
    make_mrt_horn()
