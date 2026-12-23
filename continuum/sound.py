"""Turns a song into sound.

A looping song is rendered in a circle: anything still ringing at the end carries
on at the start, so there is no seam to hide. It is exactly as long as its beats."""
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from functools import lru_cache
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import threading

import numpy as np
from pedalboard.io import AudioFile
from scipy import fft, signal
from scipy.io import wavfile

from . import ambience, effects, instruments, muse, polish, tempo, vst
from .problem import Problem

FS = 44100
SAMPLES = Path(__file__).resolve().parent.parent / "samples"
SEMITONE = {"C": 0, "D": 2, "E": 4, "F": 5, "F#": 6, "G": 7, "A": 9, "B": 11}
ENDING = 9  # seconds of ring-out after a song that does not loop

LEVEL = {False: .085, True: .019}  # plucked and held notes, balanced against each other


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x, dtype=np.float64))))


# ---- recordings

def _cents_off(x, midi):
    y = x[round(.15 * FS):round(2.65 * FS)].mean(axis=1)
    n = 1 << 19
    spec = np.abs(np.fft.rfft(y * np.hanning(len(y)), n))
    lo, hi = (int(hz(midi + d) * n / FS) for d in (-.7, .7))
    return 1200 * np.log2((lo + int(np.argmax(spec[lo:hi]))) * FS / n / hz(midi))


@lru_cache(None)
def kawai():
    found = {}
    for path in (SAMPLES / "kawai").glob("*.wav"):
        name, octave, loud = re.fullmatch(r"([A-G]#?)(\d)(_v2)?", path.stem).groups()
        midi = 12 * (int(octave) + 2) + SEMITONE[name]  # the files are named an octave low
        x = wavfile.read(path)[1] / 32768
        level = np.abs(x).max(axis=1)
        x = x[max(0, int(np.argmax(level > level.max() * .03)) - 200):]
        # Clear the room rumble under the string; on soft high notes it is the louder of the two.
        x = signal.sosfilt(signal.butter(4, hz(midi) * .6, "high", fs=FS, output="sos"), x, axis=0)
        found.setdefault(midi, {})[bool(loud)] = x
    # The quiet recordings carry some 25 dB more room noise than the loud ones, so a quiet note is a loud one played
    # darker (see piano_key). Only the top keys have nothing else, and those are cleaned.
    top = max(m for m, t in found.items() if True in t)

    def ready(midi):
        takes = found[midi]
        x = _unknocked(_before_release(takes[True] if True in takes else takes[False]), midi)
        if True not in takes:
            x = _partials(x, midi)
        return (x / rms(x[:FS // 2])).astype("f4"), _cents_off(x, midi)

    wanted = [m for m, t in found.items() if True in t or m > top]
    with ThreadPoolExecutor(4) as pool:
        return dict(zip(wanted, pool.map(ready, wanted)))


def _before_release(x):
    """Some recordings go on until the key is let go, with a clack nearly as loud as the note. They end before it."""
    y = signal.sosfilt(signal.butter(4, 2500, "high", fs=FS, output="sos"), x.mean(axis=1))
    hop = FS // 200
    e = 10 * np.log10(np.add.reduceat(y ** 2, np.arange(0, len(y), hop)) / hop + 1e-12)
    for i in range(200, len(e) - 1):  # from one second on
        if np.median(e[i:i + 3]) > np.median(e[i - 60:i - 4]) + 8 and e[i] > e[:60].max() - 45:
            end = (i - 6) * hop
            return x[:end] * np.minimum(1, np.arange(end, 0, -1) / (.6 * FS))[:, None]
    return x


def _unknocked(x, midi):
    """The key hitting its bed is in these recordings, and it is the same knock every time. A third of it is left, which
    is enough to hear that a hammer was there. What is kept whole is near the string's own tones, so its start stays sharp."""
    n = fft.next_fast_len(len(x) + FS, real=True)
    f = fft.rfftfreq(n, 1 / FS)
    mask, f0 = np.zeros(len(f)), hz(midi)
    for h in range(1, int(16000 / f0) + 1):
        mask += np.exp(-((f - h * f0 * (1 + .0006 * h * h)) / (40 + .06 * f0 + 14 * h)) ** 2)
    return fft.irfft(fft.rfft(x, n, axis=0) * (.3 + .7 * np.minimum(mask, 1))[:, None], n, axis=0)[:len(x)]


def _partials(x, midi):
    """The hammer, and then only the strings. These recordings are so quiet that the hiss of the room is close behind them;
    left in, it follows the pitch and sounds like someone whistling along. Each tone of the string is a thin line, so a
    thin band is kept around it, and only for as long as it stands out from the hiss right beside it."""
    n, f0 = fft.next_fast_len(len(x) + FS, real=False), hz(midi)
    whole, f = fft.fft(x, n, axis=0, workers=4), fft.fftfreq(n, 1 / FS)
    look = x[round(.05 * FS):round(1.5 * FS)].mean(axis=1)
    lines, step = np.abs(fft.rfft(look * np.hanning(len(look)), 1 << 19)), FS / (1 << 19)
    slow = signal.butter(2, 6, fs=FS, output="sos")
    y = np.zeros_like(x)
    for h in range(1, int(9000 / f0) + 1):
        guess, room_ = h * f0 * (1 + .0006 * h * h), 12 + 7 * h
        lo = round((guess - room_) / step)
        at, wide = (lo + int(np.argmax(lines[lo:round((guess + room_) / step)]))) * step, 6 + 2 * h
        band = lambda q: fft.ifft(whole * (2 * np.exp(-((f - q) / wide) ** 2))[:, None], axis=0, workers=4)[:len(x)]
        power = lambda z: (np.abs(z) ** 2).sum(axis=1)
        tone, beside = band(at), [power(band(at + d * wide * 5))[round(.6 * FS):] for d in (-1, 1)]
        floor = min(float(p.mean()) for p in beside)
        there = signal.sosfiltfilt(slow, power(tone))
        y += tone.real * np.clip(1 - 3 * floor / np.maximum(there, 1e-20), 0, 1)[:, None]
    hammer = np.clip((.13 - np.arange(len(x)) / FS) / .1, 0, 1)[:, None]
    return x * hammer + y * (1 - hammer)


@lru_cache(None)
def zones(folder):
    return json.loads((SAMPLES / folder / "zones.json").read_text())


@lru_cache(None)
def ogg(folder, name):
    with AudioFile(str(SAMPLES / folder / name)) as f:
        return f.read(f.frames)[0], f.samplerate


def _resample(x, ratio):
    r = Fraction(ratio).limit_denominator(600)
    return signal.resample_poly(x, r.numerator, r.denominator, axis=0).astype("f4")


@lru_cache(300)
def piano_key(midi, loud):
    """loud: 0 to 8. A string struck gently has fewer high tones."""
    rec = kawai()
    source = min(rec, key=lambda m: abs(m - midi))
    x, cents = rec[source]
    x = _resample(x, 2 ** ((source - midi + cents / 100) / 12))
    x = signal.sosfilt(signal.butter(1, min(16000, max(900 * 2 ** (loud * .52), hz(midi) * 1.5)), fs=FS, output="sos"), x, axis=0)
    return (x / rms(x[:FS // 2])).astype("f4")


def _looped(x, loop, size):
    """Lengthens a recording by going round its loop. Done before retuning, so the
    loop keeps its exact length and a held note stays in tune."""
    if not loop or not 0 <= loop[0] < loop[1] <= len(x) or size <= loop[1]:
        return x[:size]
    turns = int(np.ceil((size - loop[0]) / (loop[1] - loop[0])))
    return np.concatenate([x[:loop[0]]] + [x[loop[0]:loop[1]]] * turns)[:size]


@lru_cache(300)
def section_key(source, midi, seconds):
    folder, _, section = source.partition(":")
    if folder == "organ":
        section = "church"
    elif not section:
        section = "basses" if midi < 40 else "celli" if midi < 55 else "violas" if midi < 67 else "violins"
    sides, all_ = {}, [z for z in zones(folder) if z["section"] == section]
    # Past either end of an instrument's range, stretch its nearest recording.
    nearest = min(max(midi, min(z["low"] for z in all_)), max(z["high"] for z in all_))
    for z in all_:
        if z["low"] <= nearest <= z["high"]:
            sides.setdefault(z["side"], z)
    first = next(iter(sides.values()))
    ratio = 2 ** ((first["root"] - midi - first["cents"] / 100) / 12)
    out = []
    for side in "LR":
        z = sides.get(side, first)
        x, rate = ogg(folder, z["file"])
        out.append(_looped(x, z["loop"], int(seconds * rate / ratio) + 9))
    size = min(map(len, out))
    return _resample(np.stack([x[:size] for x in out], axis=1), FS / rate * ratio)


@lru_cache(300)
def font_key(source, midi, seconds):
    folder = f"font/{source}"
    n = round(seconds * FS)
    out = np.zeros((n, 2), "f4")
    all_ = zones(folder)
    # Past either end of an instrument's range, stretch its nearest recording.
    nearest = min(max(midi, min(z["low"] for z in all_)), max(z["high"] for z in all_))
    for z in all_:
        if not z["low"] <= nearest <= z["high"]:
            continue
        x, rate = ogg(folder, z["file"])
        ratio = 2 ** ((z["root"] - midi - z["cents"] / 100) / 12)
        x = _resample(_looped(x, z["loop"], int(seconds * rate / ratio) + 9), FS / rate * ratio)[:n]
        if z["filter"] < 13000:
            cut = min(8.176 * 2 ** (z["filter"] / 1200), FS * .45)
            x = signal.sosfilt(signal.butter(2, cut, fs=FS, output="sos"), x)
        t = np.arange(len(x)) / FS
        falling = np.maximum(0, t - z["attack"] - z["hold"]) * 100 / max(z["decay"], .001)
        env = np.clip(t / max(z["attack"], .001), 0, 1) * 10 ** (-(np.minimum(falling, z["sustain"]) + z["quiet"]) / 20)
        angle = (z["pan"] + 1) * np.pi / 4
        out[:len(x)] += (x * env)[:, None] * np.array([np.cos(angle), np.sin(angle)], "f4") * np.float32(2 ** .5)
    return out


@lru_cache(None)
def trim(inst):
    """Evens out loudness, so changing instrument never makes the music jump."""
    levels = []
    for midi in (48, 60, 72):
        x = _raw(inst, midi, .6, 3)
        levels.append(rms(x[FS:2 * FS] if inst.held else x[:FS // 2]))
    return 1 / max(np.median(levels), 1e-5)


def _raw(inst, midi, loud, seconds):
    if inst.engine == "kawai":
        return piano_key(midi, round(loud * (4 if inst.soft_only else 8)))[:round(seconds * FS)]
    long = float(np.ceil(seconds / 4) * 4)  # few distinct lengths, so they can be reused
    make = section_key if inst.engine == "section" else font_key
    return make(inst.source, midi, long)[:round(seconds * FS)]


# ---- tools

def fades(n, attack, release):
    e = np.ones(n, "f4")
    a, r = min(n, round(attack * FS)), min(n, round(release * FS))
    e[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    e[n - r:] *= np.cos(np.linspace(0, np.pi / 2, r)) ** 2
    return e[:, None]


def add(circle, x, at):
    n = len(circle)
    at %= n
    while len(x):
        part = x[:n - at]
        circle[at:at + len(part)] += part
        x, at = x[len(part):], 0


def hall_length(space):
    return round((2.5 + 7 * space) * 1.2 * FS)


@lru_cache(12)
def room(n, space):
    """Spectrum of a long dark hall. Highs die faster than lows, as in a real one."""
    seconds = 2.5 + 7 * space
    m = hall_length(space)
    t = np.arange(m)[:, None] / FS
    white = np.random.default_rng(418).standard_normal((m, 2))
    x = np.zeros((m, 2))
    for lo, hi, life in ((90, 400, 1), (400, 1500, .8), (1500, 5000, .42)):
        band = signal.butter(2, (lo, hi), "band", fs=FS, output="sos")
        x += signal.sosfilt(band, white, axis=0) * 10 ** (-3 * t / (seconds * life))
    x *= np.clip((t - .025) / .09, 0, 1)
    x /= np.sqrt(np.sum(x ** 2) / 2)
    circle = np.zeros((n, 2), "f4")
    add(circle, x.astype("f4"), 0)
    return fft.rfft(circle, axis=0, workers=4)


LEAN = FS  # filters reach this far back, at most


def spectrum(x, tail=0):
    """x with room after it for what still rings: (spectrum, frequencies, size). Undone by unroll."""
    size = fft.next_fast_len(len(x) + tail + 2 * LEAN, real=True)
    return fft.rfft(x, size, axis=0, workers=4), fft.rfftfreq(size, 1 / FS).astype("f4")[:, None], size


def unroll(spec, size, n, loop):
    """Back to n samples. What rings past the end of a loop is heard at its start."""
    y = fft.irfft(spec, size, axis=0, workers=4)
    out = y[:n].copy()
    if loop:
        after, before = y[n:size - LEAN], y[size - LEAN:]
        add(out, after, 0)
        add(out, before, -LEAN)
    return out


def tape(x, cents):
    """Slow pitch drift, in whole cycles so it also meets itself at the seam."""
    n = len(x)
    i = np.arange(n)
    shift = np.zeros(n)
    for every, share in ((9.0, .7), (2.3, .3)):
        w = 2 * np.pi * max(1, round(n / FS / every)) / n
        shift += share * (2 ** (cents / 1200) - 1) / w * np.sin(w * i)
    base = np.floor(shift).astype(np.int64)
    u = (shift - base).astype("f4")[:, None]
    a, b, c, d = (x[(i + base + k) % n] for k in (-1, 0, 1, 2))
    return b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))


def swell_curve(n, amount):
    """One long rise and fall across the song, highest about two thirds in."""
    t = np.linspace(0, 1, n, endpoint=False)
    peak = .65
    phase = np.where(t < peak, t / peak * .5, .5 + (t - peak) / (1 - peak) * .5)
    rise = .5 - .5 * np.cos(2 * np.pi * phase)
    return (1 - amount + amount * 1.7 * rise ** 1.4).astype("f4")[:, None]


# ---- songs

def section(song):
    """The song as it is to be heard: all of it, or only the part between two beats. The part starts at 0 again and
    `first` says where it was. A held note that began before the part joins in; a plucked one has faded by then."""
    if not song.get("clip"):
        return song
    a, b = song["clip"]
    return {**song, **tempo.section(song, a, b), "clip": None, "first": a, "beats": b - a, "whole": song["beats"]}


def seconds(song):
    return tempo.clock(song)(song["beats"])


def frames(song):
    return round((seconds(song) + (0 if song["loop"] else ENDING)) * FS)


def known(track):
    """The instrument that plays a track. One that is not on this computer is stood in for, and never forgotten."""
    return instruments.find(track["instrument"]) or instruments.stand_in(track["instrument"])


def missing(song):
    """{track id: what stands in for its sound}, for the person to know."""
    out = {}
    for t in song["tracks"]:
        if t["kind"] == "notes" and not t["plugin"] and not instruments.find(t["instrument"]):
            out[t["id"]] = f"{t['name']}: its instrument is not on this computer, so {known(t).name} plays it for now. The track keeps its own choice."
    return out


def heard(track, song):
    """notes_of, for the part of the song that is to be heard."""
    if "first" not in song:
        return notes_of(track, song["beats"])
    a, held, out = song["first"], bool(track["plugin"]) or known(track).held, []
    for b, l, p, v in notes_of(track, song["whole"]):
        start, end = max(b, a), min(b + l, a + song["beats"])
        if end - start > .01 and (b >= a - 1e-6 or held):
            out.append([round(start - a, 5), round(end - start, 5), p, v])
    return sorted(out)


def notes_of(track, beats):
    """A track's regions written out as one list of notes, repeats included. A pedal holds notes until it lifts."""
    out = []
    for r in track["regions"]:
        end = min(beats, r["start"] + r["span"])
        start = r["start"]
        notes, pedal = r["notes"], r.get("pedal") or []
        if pedal:
            notes = [[b, max([l, *(up - b for down, up in pedal if down <= b + l < up)]), p, v] for b, l, p, v in notes]
        while start < end - 1e-6:
            stop = min(end, start + r["length"])
            for b, l, p, v in notes:
                if -1e-6 <= b < r["length"] and start + b < stop - 1e-6:
                    out.append([round(start + b, 5), round(min(l, stop - start - b), 5), p, v])
            start += r["length"]
    return sorted(out)


def pedals(track, beats):
    """When a track's pedal is down, repeats included."""
    out = []
    for r in track["regions"]:
        start, end = r["start"], min(beats, r["start"] + r["span"])
        while r.get("pedal") and start < end - 1e-6:
            stop = min(end, start + r["length"])
            out += [[max(start, start + a), min(stop, start + b)] for a, b in r["pedal"] if b > 0 and start + a < stop]
            start += r["length"]
    return sorted(out)


def eq_curve(bands, f):
    """The curves of ui/eq.js, which chooses the bands."""
    g = np.ones_like(f)
    for kind, at, db, wide in bands:
        r = np.maximum(f, 1e-3) / at
        if kind == "low":
            g *= r ** 2 / np.sqrt(1 + r ** 4)
        elif kind == "high":
            g *= 10 ** (db / 20 / (1 + r ** -2.0))
        else:
            g *= 10 ** (db / 20 * np.exp(-(np.log2(r) / wide) ** 2))
    return g.astype("f4")


def _strength(loud, held):
    return loud ** 1.2 * 1.6 if held else loud ** 1.5 * 2


def _even(x, played, marks, held):
    """Makes the notes of a finished recording as loud as a built-in instrument's would be. MuseScore plays each dynamic
    mark with its own tone, which is wanted, and its own loudness, which is ours to decide."""
    found = {}
    for (at, long, _, _), mark in list(zip(played, marks))[:: max(1, len(played) // 150)]:
        a, b = (.25, min(2, max(.9, long))) if held else (0, .5)
        i, j = round((at + a) * FS), round((at + b) * FS)
        if i >= 0 and j < len(x) and (real := rms(x[i:j])) > 1e-6:
            want = sum(_strength(w, held) ** 2 for s, l, _, w in played if s < at + b and s + l > at + a) ** .5
            found.setdefault(mark, []).append(want / real)
    if not found:
        return
    gain = {mark: float(np.median(v)) for mark, v in found.items()}
    usual = gain[max(found, key=lambda m: len(found[m]))]
    # MuseScore knows six strengths. The velocities in between are ours as well.
    middle = {mark: float(np.median([_strength(w, held) for (_, _, _, w), m in zip(played, marks) if m == mark])) for mark in set(marks)}
    steps = {}
    for (at, _, _, w), mark in zip(played, marks):
        here = gain.get(mark, usual) * _strength(w, held) / max(1e-6, middle[mark])
        steps[round(at, 2)] = max(here, steps.get(round(at, 2), 0))
    if len({round(g, 6) for g in steps.values()}) == 1:
        x *= np.float32(next(iter(steps.values())))
        return
    t, v, last = [], [], None
    for at, g in sorted(steps.items()):
        t += [at - .02, at]
        v += [g if last is None else last, g]
        last = g
    x *= np.interp(np.arange(len(x)) / FS, np.maximum.accumulate(t), v).astype("f4")[:, None]


def _follow(x, loudness, darker):
    """The drawn curve. Half way down is a quarter of the power, close to how the ear judges half as loud."""
    v = loudness[:, None]
    if darker and loudness.min() < .95:  # strings lose their edge as they get softer
        dull = signal.sosfilt(signal.butter(1, 900, fs=FS, output="sos"), x, axis=0).astype("f4")
        open_ = np.clip(v, 0, 1)
        x = x * open_ + dull * (1 - open_)
    return x * v ** 2


@lru_cache(200)
def _muse_key(number, midi, step, held):
    """A kept key of a Muse sound at strength 1, or None where the instrument has no sound."""
    x, off, there = muse.key(number, midi, step)
    if not np.abs(x).max():
        return None
    return _tuned(x, off, held)


def _tuned(x, off, held):
    if off:
        x = np.stack([np.interp(np.arange(0, len(x) - 1, 2 ** (off / 12)), np.arange(len(x)), c) for c in x.T], 1).astype("f4")
    body = x[round(.25 * FS):round(.9 * FS)] if held else x[:FS // 2]  # as in _even
    return x * np.float32(1 / max(1e-4, rms(body)))


def _longer(x, seconds):
    """A bowed or blown key held for longer, by going over its steady middle again."""
    a, b, fade = round(.45 * FS), round(1.1 * FS), round(.25 * FS)
    if len(x) < b or seconds < 1.1:
        return x
    up = np.sin(np.linspace(0, np.pi / 2, fade, dtype="f4"))[:, None]
    middle, tail = x[a:b], x[b:]
    turns = int(np.ceil((seconds * FS - b) / (len(middle) - fade)))
    out = np.zeros((b + turns * (len(middle) - fade) + len(tail), 2), "f4")
    out[:b] = x[:b]
    end = b
    for _ in range(turns):
        out[end - fade:end] = out[end - fade:end] * up[::-1] + middle[:fade] * up
        out[end:end + len(middle) - fade] = middle[fade:]
        end += len(middle) - fade
    out[end:end + len(tail)] = tail
    return out


KNOCKING = ("Muse Piano", "Muse Soft Piano", "Muse Upright Piano")


def _soften_knocks(x, notes):
    """Felt and upright pianos are recorded so closely that every key also gives a loud wooden knock. It lies below the
    notes, so whatever is lower than all that sounds is turned down for the moment a key is struck. No tone is touched."""
    starts = []
    for at, held, p, _ in sorted(notes):
        if starts and at - starts[-1][0] < .03:
            starts[-1][1].append(p)
        else:
            starts.append((at, [p]))
    for i, (at, struck) in enumerate(starts):
        low = min(struck + [p for a, held, p, _ in notes if a < at and a + held > at - 1])  # and what still rings
        a = round((at - .06) * FS)
        b = min(len(x), round((at + .3) * FS), round((starts[i + 1][0] - .02) * FS) if i + 1 < len(starts) else len(x))
        if a < 0 or b - a < FS // 20:
            a = max(0, a)
            if b - a < FS // 20:
                continue
        n = 1 << 15
        f = fft.rfftfreq(n, 1 / FS)
        under = 1 / (1 + (f / (hz(low) * .72)) ** 24)
        part = np.pad(x[a:b], ((4096, n - 4096 - (b - a)), (0, 0)), mode="edge")
        knock = fft.irfft(fft.rfft(part, axis=0) * under[:, None], n, axis=0)[4096:4096 + b - a]
        k = np.arange(b - a) / FS + a / FS - at
        window = np.clip((k + .05) / .02, 0, 1) * np.clip(((b - a) / FS + a / FS - at - k) / .1, 0, 1)
        x[a:b] -= (knock * (.82 * window)[:, None]).astype("f4")


def _quick(dry, inst, notes):
    """Notes that MuseScore has not played yet, from single keys it played before, or else from the closest built-in
    instrument. This is only for listening while you write; an export never has it."""
    step, known_keys = 1 if inst.kind == "Drums and percussion" else 4, muse.knows(inst.source)
    like = None if known_keys else instruments.ALL[inst.like]
    for at, held, p, loud in notes:
        if known_keys:
            x = _muse_key(inst.source, p, step, inst.held)
            if x is None:
                continue
            x, at = (_longer(x, held) if inst.held else x), at - .02
            end = held + (.35 if inst.held else 1.5)
        else:
            end = held + like.release * (.8 if like.held else 1)
            x = _raw(like, p, loud, end) * np.float32(trim(like))
        x = x[:round(end * FS)]
        add(dry, x * fades(len(x), .004 if known_keys else min(like.attack, held * .5), min(.35, len(x) / FS / 2)) * np.float32(_strength(loud, inst.held)), round(at * FS))


def _stem(track, notes, song, n, key=None, draft=None):
    """key: one kept key of a Muse sound, for a preview. draft: a list; then nothing waits for MuseScore, and the list is
    not empty afterwards if something was played the quick way."""
    time = tempo.clock(song)
    knobs = track["knobs"]
    soft, space, swell = knobs["soft"], knobs["space"], knobs["swell"]
    dry = np.zeros((n, 2), "f4")
    loudness = effects.level(song, track["dyn"], n)

    def tone(beat, loud):  # played softer where the curve is low, not only turned down
        return min(1, loud * max(.12, effects.along(track["dyn"], beat + song.get("first", 0)))) if track["dyn"] else loud

    if track["plugin"]:
        inst = instruments.Instrument("", "", "vst", held=True, bright=16000, dark=2500, wet=.7)
        level = .12
        x = vst.play(track["plugin"], [(time(b), time(b + l) - time(b), p, tone(b, v)) for b, l, p, v in notes],
                     n / FS + (4 if song["loop"] else 0), FS)
        add(dry, x[:2 * n], 0)
    else:
        inst = known(track)
        slower, longer = 2.5 * knobs["attack"] ** 2, 16 ** (knobs["release"] - .5)  # what the two knobs do
        level = LEVEL[inst.held] * inst.gain * (1 if inst.engine == "muse" else trim(inst))
        early = .06 if inst.engine == "muse" else min(.25, inst.attack * .2)
        if inst.held:  # bowed and blown sounds take a moment to speak, so they set off a little early
            played = [(time(b) - early * (b > 0 or song["loop"]), time(b + l) - time(b), p, v) for b, l, p, v in notes]
        else:
            played = polish.touch(notes, time, song["bar"])
        tones = [tone(n[0], n[3] if inst.engine == "muse" else w[3]) for n, w in zip(notes, played)]
        if key is not None:
            add(dry, key * np.float32(_strength(tones[0], inst.held)), 0)
        elif inst.engine == "muse" and draft is not None:
            done, missing = muse.ready(inst.source, [(*w[:3], v) for w, v in zip(played, tones)])
            for at, x, _ in done:
                skip = 0 if song["loop"] else max(0, -round(at * FS))
                add(dry, x[skip:], round(at * FS) + skip)
            if done:
                there = sorted(q for *_, p in done for q in p)
                _even(dry, there, [muse.mark(q[3]) for q in there], inst.held)
            if missing:
                draft.append(len(missing))
                _quick(dry, inst, missing)
        elif inst.engine == "muse":
            for at, x in muse.play(inst.source, [(*w[:3], v) for w, v in zip(played, tones)]):
                skip = 0 if song["loop"] else max(0, -round(at * FS))
                add(dry, x[skip:], round(at * FS) + skip)
            _even(dry, played, [muse.mark(v) for v in tones], inst.held)
        else:
            for (at, held, p, loud), v in zip(played, tones):
                release = inst.release * longer
                x = _raw(inst, p, v, held + release * (.8 if inst.held else 1))
                attack = min(inst.attack + slower, held * .5) if inst.held else inst.attack + min(slower, held * .8)
                add(dry, x * fades(len(x), attack, min(release, len(x) / FS / 2)) * np.float32(_strength(loud, inst.held)), round(at * FS))

    if not track["plugin"] and inst.name in KNOCKING:
        _soften_knocks(dry, played)
    if track["effect"]:
        dry = vst.treat(track["effect"], dry * np.float32(level), FS, song["loop"]) / np.float32(level)
    wobble = inst.drift + 14 * knobs["tape"]
    if wobble:
        dry = tape(dry, wobble)
    if knobs["warmth"]:
        dry = effects.warmth(dry, knobs["warmth"])
    if knobs["chorus"]:
        dry = effects.chorus(dry, knobs["chorus"])
    if loudness is not None:
        dry = _follow(dry, loudness, inst.held and inst.engine != "muse")

    loop, auto = song["loop"], track["auto"]
    softs = effects.level(song, auto["soft"], n, soft)
    spaces = effects.level(song, auto["space"], n, space)
    most = space if spaces is None else float(spaces.max())
    wait = 7 * effects.gap(song) * FS if knobs["echo"] else 0
    spec, f, size = spectrum(dry, round(hall_length(most) + wait))
    if spaces is None:
        send = spec
    else:  # the hall is fed more or less, so what already rings in it goes on ringing
        send = fft.rfft(dry * (spaces / max(most, 1e-6))[:, None], size, axis=0, workers=4)
    deep = f ** 2 / (f ** 2 + 35 ** 2)
    if knobs["echo"]:
        spec, send = (effects.echo(q, f, song, knobs["echo"]) for q in (spec, send))
    hall = room(size, most) * (f ** 2 / (f ** 2 + 180 ** 2))  # it gets no bass, which is what usually clouds one
    spec = (spec * inst.dry + send * (inst.wet * 1.6 * most) * hall) * deep

    def dulled(amount):
        cutoff = inst.bright * (inst.dark / inst.bright) ** amount
        return unroll(spec / (1 + (f / cutoff) ** 2), size, n, loop) * np.float32(level)

    if softs is None:
        out = dulled(soft)
    else:  # between three fixed settings, which is closer than the ear can tell
        marks = np.linspace(softs.min(), softs.max() + 1e-6, 3)
        out = sum(dulled(m) * np.interp(softs, marks, np.eye(3)[i]).astype("f4")[:, None] for i, m in enumerate(marks))
    if swell:
        curve = swell_curve(n, swell)
        veiled = unroll(spec / (1 + (f / 600) ** 2), size, n, loop) * np.float32(level)
        openness = np.clip(curve, 0, 1)
        out = (out * openness + veiled * (1 - openness)) * curve
    return _panned(out, song, auto["pan"]).astype("f4")


def _panned(x, song, points):
    """A drawn pan is part of the sound itself; a still one is left to the mixer."""
    p = effects.level(song, points, len(x), 0)
    if p is None:
        return x
    angle = np.where(p < 0, p + 1, p) * np.pi / 2
    left, right = np.cos(angle), np.sin(angle)
    a, b = x[:, 0], x[:, 1]
    return np.stack([np.where(p < 0, a + b * left, a * left), np.where(p < 0, b * right, b + a * right)], axis=1)


def _place(track, song, n):
    if track["file"] == ambience.HISS:
        x = ambience.hiss(n, FS)
    else:
        x = ambience.place(track["file"], n, FS, track["knobs"]["soft"])
    # Outside a loop, the place fades in before the music and out after it.
    x = x if song["loop"] else x * fades(n, 3, 6)
    loudness = effects.level(song, track["dyn"], n)
    return _panned(x if loudness is None else x * loudness[:, None] ** 2, song, track["auto"]["pan"]).astype("f4")


_stems, _jobs = {}, {}
_lock = threading.Lock()


def plan(song):
    """{track id: key} for every track that makes a sound. A key changes only when the sound would."""
    song = section(song)
    n, keys = frames(song), {}
    part = [song.get("first"), song["loop"], n, song["fade"] if not song["loop"] else None]
    for t in song["tracks"]:
        notes = None
        if t["kind"] == "ambience":
            if not t["file"]:
                continue
            what = [t["file"], t["knobs"]["soft"], t["auto"]["pan"], (t["dyn"] or t["auto"]["pan"]) and [t["dyn"], song["bpm"], tempo.points(song)]]
        else:
            notes = heard(t, song)
            if not notes:
                continue
            what = [t["instrument"], known(t).name, notes, t["knobs"], t["plugin"], t["effect"], song["bpm"], tempo.points(song), song["bar"], song["sig"], t["dyn"], t["auto"]]
        key = hashlib.sha1(json.dumps([what, part]).encode()).hexdigest()
        keys[t["id"]] = key
        with _lock:
            _jobs.pop(key, None)
            _jobs[key] = (t, notes, song, n)
            while len(_jobs) > 400:
                _jobs.pop(next(iter(_jobs)))
    return keys


def quick(key):
    """(a track's sound without waiting for MuseScore, whether some of it is only for the time being)."""
    with _lock:
        job = None if key in _stems else _jobs.get(key)
    if job and job[1] is not None and not job[0]["plugin"] and known(job[0]).engine == "muse":
        waits = []
        x = _stem(*job[:2], *job[2:], draft=waits)
        if waits:
            return x, True
    return stem(key), False


def stem(key):
    with _lock:
        if key in _stems:
            _stems[key] = _stems.pop(key)
            return _stems[key]
        job = _jobs.get(key)
    if not job:
        raise Problem("That sound is out of date. Press Play again.")
    t, notes, song, n = job
    x = _place(t, song, n) if notes is None else _stem(t, notes, song, n)
    if notes is not None and not t["plugin"] and (inst := known(t)).engine == "muse" and not muse.knows(inst.source):  # for the next note
        threading.Thread(target=_learn, args=(inst.source, 1 if inst.kind == "Drums and percussion" else 4), daemon=True).start()
    with _lock:
        _stems[key] = x
        while len(_stems) > 1 and sum(s.nbytes for s in _stems.values()) > 700e6:
            _stems.pop(next(iter(_stems)))
    return x


def pan(x, p):
    """The same law the browser uses, so an export matches what was heard."""
    if not p:
        return x
    angle = (p + 1 if p < 0 else p) * np.pi / 2
    left, right = np.float32(np.cos(angle)), np.float32(np.sin(angle))
    a, b = x[:, 0], x[:, 1]
    return np.stack([a + b * left, b * right] if p < 0 else [a * left, b + a * right], axis=1)


def _shaped(t, key, loop):
    """A track with its EQ, before volume and pan."""
    try:
        x = stem(key)
    except Problem as error:
        raise Problem(f"{t['name']}: {error}") from None
    if not t["bands"]:
        return x
    spec, f, size = spectrum(x)
    return unroll(spec * eq_curve(t["bands"], f), size, len(x), loop)


UNDER = {"lead": 0, "support": -5, "bass": -6, "chords": -7}  # dB against the main melody, track by track
ROOM = -1                                                     # and all of the others together


def balance(song, roles):
    """Volumes that let the main melody be heard over the rest, by how loud every track really is. Ambience and muted
    tracks stay as they are."""
    keys = plan(song)
    tracks = [t for t in song["tracks"] if t["id"] in keys and not t["mute"] and roles.get(t["id"]) in UNDER]
    with ThreadPoolExecutor(3) as pool:
        power = list(pool.map(lambda t: effects.powers(_shaped(t, keys[t["id"]], song["loop"])), tracks))
    found = [(t, p, effects.gated(p)) for t, p in zip(tracks, power)]
    found = [f for f in found if f[2] > -69]
    leads = [p for t, p, _ in found if roles[t["id"]] == "lead"]
    if not leads or len(found) < 2:
        raise Problem("Balance needs a main melody and at least one other track with notes. Choose Main melody under a track's name first.")
    gain = {t["id"]: 10 ** ((UNDER[roles[t["id"]]] - level) / 20) for t, _, level in found}
    total = lambda lead: sum(p * gain[t["id"]] ** 2 for t, p, _ in found if (roles[t["id"]] == "lead") == lead)
    melody, rest = total(True), total(False)
    singing = (melody > np.mean(melody[melody > 0]) / 10) & (rest > 0)
    over = float(np.median(10 * np.log10(rest[singing] / melody[singing]))) - ROOM if singing.any() else 0
    if over > 0:
        gain = {t["id"]: gain[t["id"]] * (1 if roles[t["id"]] == "lead" else 10 ** (-over / 20)) for t, _, _ in found}
    before = effects.gated(sum(p * t["volume"] ** 2 for t, p, _ in found))
    after = effects.gated(sum(p * gain[t["id"]] ** 2 for t, p, _ in found))
    whole = min(2 / max(gain.values()), 10 ** ((max(before, -60) - after) / 20))  # as loud as it was, if the faders reach that far
    return {k: round(max(.01, g * whole), 2) for k, g in gain.items()}


def layers(song, step=lambda name: None):
    """Every audible track by name. They add up to the mix. step is told which track is next, and may stop everything."""
    keys = plan(song)
    alone = any(t["solo"] for t in song["tracks"])
    heard = [t for t in song["tracks"] if t["id"] in keys and t["volume"] > 0 and not t["mute"] and (t["solo"] or not alone)]
    def shaped(t):
        step(t["name"])
        return _shaped(t, keys[t["id"]], song["loop"])

    with ThreadPoolExecutor(3) as pool:
        stems = list(pool.map(shaped, heard))
    out = {}
    for t, x in zip(heard, stems):
        name, k = t["name"], 2
        while name in out:
            name, k = f"{t['name']} {k}", k + 1
        out[name] = pan(x, 0 if t["auto"]["pan"] else t["pan"]) * np.float32(t["volume"])
    if not out:
        return {"Silence": np.zeros((frames(section(song)), 2), "f4")}
    peak = np.abs(sum(out.values())).max()
    if peak > .84:
        out = {k: x * np.float32(.84 / peak) for k, x in out.items()}
    return out


def master(song, parts):
    """The finished song: the parts added up, with the song's own effects and loudness."""
    x, f = sum(parts.values()), song["finish"]
    if f["glue"] or f["warmth"] or f["width"] or f["level"]:
        x = effects.finish(x, f, song["loop"])
    return effects.to_loudness(x, f["loud"]) if f["loud"] and np.abs(x).max() > 1e-4 else x


def at_rate(x, rate, loop):
    """The same music at another sample rate, exactly as long."""
    if rate == FS:
        return x
    r, want = Fraction(rate, FS), round(len(x) * rate / FS)
    lead = 32 * r.denominator  # a loop is resampled with its own other end beside it
    if loop:
        x = np.concatenate([x[-lead:], x, x[:lead]])
        y = signal.resample_poly(x, r.numerator, r.denominator, axis=0)[32 * r.numerator:]
    else:
        y = signal.resample_poly(x, r.numerator, r.denominator, axis=0)
    return y[:want].astype("f4")


def settled(x):
    """Without the silence after the last sound has died away."""
    loud = np.flatnonzero(np.abs(x).max(axis=1) > 10 ** (-84 / 20))
    if not len(loud):
        return x
    n = min(len(x), int(loud[-1]) + FS // 2)
    return x[:n] * fades(n, 0, .4)


def wav(x, rate=FS, bits=16, loop=False):
    """bits: 16 or 24, with dither, or 32 for floating point. A loop carries its own loop points for game engines."""
    x = np.asarray(x, "f8")
    if bits == 32:
        body = x.astype("<f4").tobytes()
    else:
        top = 2 ** (bits - 1) - 1
        noise = np.random.default_rng(0).triangular(-1, 0, 1, x.shape)
        whole = np.clip(np.round(x * top + noise), -top - 1, top).astype("<i4")
        body = whole.astype("<i2").tobytes() if bits == 16 else whole.reshape(-1, 1).view("u1")[:, :3].tobytes()
    size = x.shape[1] * bits // 8
    chunks = [(b"fmt ", struct.pack("<HHIIHH", 3 if bits == 32 else 1, x.shape[1], rate, rate * size, size, bits)), (b"data", body)]
    if loop:  # one loop, forever, from the first sample to the last
        chunks.append((b"smpl", struct.pack("<9I6I", 0, 0, round(1e9 / rate), 60, 0, 0, 0, 1, 0, 0, 0, 0, len(x) - 1, 0, 0)))
    data = b"".join(name + struct.pack("<I", len(c)) + c + b"\0" * (len(c) % 2) for name, c in chunks)
    return b"RIFF" + struct.pack("<I", len(data) + 4) + b"WAVE" + data


def packed(x, rate, kind, bits=16):
    """OGG, FLAC or MP3."""
    f = io.BytesIO()
    more = {"ogg": {"quality": "256 kbps"}, "mp3": {"quality": 256}, "flac": {"bit_depth": min(bits, 24)}}[kind]
    with AudioFile(f, "w", samplerate=rate, num_channels=2, format=kind, **more) as out:
        out.write(np.clip(x, -1, 1).T.astype("f4"))
    return f.getvalue()


def raw(x):
    """Bare numbers for the page: all of the left side, then all of the right."""
    return x.T.astype("<f4").tobytes()


def preview(track, midi, loud=.6, wait=False, bpm=60):
    """One note as loud and as soft as the song would play it on this track, before volume and pan: (sound, whether it
    is only a stand-in, the lowest and highest key if it has no sound here). MuseScore is slow, so its keys are played once per instrument and kept. Until then its nearest relative is heard, unless wait is set."""
    inst, borrowed, key = instruments.find(track["instrument"]), False, None
    only = []
    if inst and inst.engine == "muse":
        step = 1 if inst.kind == "Drums and percussion" else 4
        got = muse.key(inst.source, midi, step, wait)
        if got is None and wait:
            muse.learn(inst.source, step)
            got = muse.key(inst.source, midi, step, wait)
        if got:
            key, off, there = got
            key = _tuned(key, off, inst.held)
            if there and min(abs(k - midi) for k in there) >= step:
                only = [there[0], there[-1]]
        else:
            threading.Thread(target=_learn, args=(inst.source, step), daemon=True).start()
            track, borrowed = {**track, "instrument": inst.like}, True
    track = {**track, "plugin": None, "effect": None}
    song = {"bpm": bpm, "bar": 4, "sig": [4, 4], "beats": 5 * bpm / 60, "loop": False}
    x = _stem(track, [[0, (1.6 if known(track).held else 1.2) * bpm / 60, midi, loud]], song, 5 * FS, key)
    if track["bands"]:
        spec, f, size = spectrum(x)
        x = unroll(spec * eq_curve(track["bands"], f), size, len(x), False)
    return raw(x), borrowed, only


def _learn(number, step):
    try:
        muse.learn(number, step)
    except Problem:
        pass  # the stand-in stays, and playing the part says what is wrong
