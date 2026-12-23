"""Recordings of real places, laid quietly under the music."""
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

import numpy as np
from pedalboard.io import AudioFile
from scipy import fft, signal

from .problem import Problem

HOME = Path(__file__).resolve().parent.parent
OWN, BUILT_IN = HOME / "ambience", HOME / "samples" / "ambience"
KINDS = {".wav", ".mp3", ".ogg", ".flac", ".aif", ".aiff", ".m4a"}
HISS = "Tape hiss"
MELT = 5  # seconds over which one pass of a recording becomes the next


def recordings():
    found = {p.stem: p for folder in (BUILT_IN, OWN) if folder.exists()
             for p in sorted(folder.iterdir()) if p.suffix.lower() in KINDS}
    return dict(sorted(found.items(), key=lambda kv: kv[0].lower()))


@lru_cache(2)
def _read(path, changed, seconds, rate):
    with AudioFile(str(path)) as f:
        x, ratio = f.read(min(f.frames, round(seconds * f.samplerate))), Fraction(rate, round(f.samplerate))
    if ratio != 1:  # much quicker than letting the file reader do it
        x = signal.resample_poly(x, ratio.numerator, ratio.denominator, axis=1)
    x = np.repeat(x, 2, axis=0) if len(x) == 1 else x[:2]
    x = signal.sosfilt(signal.butter(2, 70, "high", fs=rate, output="sos"), x.T, axis=0)
    # The middle loudness, so one thunderclap does not make the rain inaudible.
    blocks = x[:len(x) // 4096 * 4096].reshape(-1, 4096, 2)
    if not len(blocks):
        raise Problem("That recording is too short.")
    usual = np.median(np.sqrt(np.mean(blocks ** 2, axis=(1, 2))))
    x = x * 10 ** (-36 / 20) / max(usual, 1e-6)
    return (np.tanh(x * 4) / 4).astype("f4")  # and keep sudden noises from jumping out


def place(name, n, rate, soft):
    """A recording laid around a circle of n samples, with no seam."""
    path = recordings().get(name)
    if not path:
        raise Problem(f"The recording “{name}” is missing.")
    # Read in steps of three minutes, so a small change to the song's length does not mean reading it again.
    x = _read(path, path.stat().st_mtime, 180 * int(np.ceil((n / rate + MELT + 1) / 180)), rate)
    melt = min(MELT * rate, len(x) // 3)
    turns = int(np.ceil(n / (len(x) - melt)))
    edges = np.linspace(0, n, turns + 1).round().astype(int)
    out = np.zeros((n, 2), "f4")
    ramp = np.linspace(0, np.pi / 2, melt, dtype="f4")[:, None]
    for a, b in zip(edges, edges[1:]):
        piece = x[:b - a + melt].copy()
        piece[:melt] *= np.sin(ramp)
        piece[-melt:] *= np.cos(ramp)
        while len(piece):
            part = piece[:n - a % n]
            out[a % n:a % n + len(part)] += part
            piece, a = piece[len(part):], a + len(part)
    # It breathes a little, the way weather does.
    t = np.linspace(0, 2 * np.pi, n // 256 + 2)
    slow = max(1, round(n / rate / 23))
    breath = 1 + .16 * np.sin(slow * t) + .08 * np.sin((2 * slow + 1) * t + 2)
    out *= np.interp(np.arange(n) * (2 * np.pi / n), t, breath).astype("f4")[:, None]
    # Filtered with a little of the other end on each side, so the circle stays closed.
    lead = min(n, rate // 2)
    round_ = np.concatenate([out[n - lead:], out, out[:lead]])
    size = fft.next_fast_len(len(round_), real=True)
    f = fft.rfftfreq(size, 1 / rate).astype("f4")[:, None]
    cutoff = 14000 * (3000 / 14000) ** soft
    return fft.irfft(fft.rfft(round_, size, axis=0, workers=4) / np.sqrt(1 + (f / cutoff) ** 2), size, axis=0, workers=4)[lead:lead + n]


def hiss(n, rate):
    """Tape hiss. Built from whole cycles, so it loops too."""
    rng = np.random.default_rng(1978)
    f = fft.rfftfreq(n, 1 / rate)[:, None]
    shape = f / np.sqrt(f ** 2 + 900 ** 2) / np.sqrt(1 + (f / 6000) ** 2)
    x = fft.irfft(shape * np.exp(2j * np.pi * rng.random((len(f), 2))), n, axis=0, workers=4)
    return (x * 10 ** (-57 / 20) / np.sqrt(np.mean(x ** 2))).astype("f4")
