"""Effects for one track, and the finish for the whole song."""
import numpy as np
from scipy import fft, signal

from . import tempo

FS = 44100
BLOCK = 128


# ---- loud and soft along the song

def level(song, points, n, usual=1):
    """A drawn curve at every sample, or None if nothing changes. For loudness 1 is as written.
    points: [{at, v, ease}] in beats. A song's own fades count too, unless it loops."""
    fade = song.get("fade") or {}
    a, z = (0, 0) if song["loop"] or usual != 1 else (fade.get("in", 0), fade.get("out", 0))
    if not points and not a and not z:
        return None
    beats, time, first = song["beats"], tempo.clock(song), song.get("first", 0)
    corners = [p["at"] - first + d for p in points for d in (-1e-4, 0)]
    at = np.unique(np.concatenate([np.arange(0, beats + .06, 1 / 16), [beats], [c for c in corners if 0 <= c <= beats]]))
    v = np.array([along(points, b + first, usual) for b in at], "f8")
    if a:
        v *= np.sin(np.clip(at / a, 0, 1) * np.pi / 2)
    if z:
        v *= np.sin(np.clip((beats - at) / z, 0, 1) * np.pi / 2)
    return np.interp(np.arange(n) / FS, [time(b) for b in at], v).astype("f4")


def along(points, beat, usual=1):
    """The height of a curve at one beat."""
    if not points:
        return usual
    before = None
    for p in points:
        if beat < p["at"]:
            if before is None:
                return p["v"]
            if not p["ease"]:
                return before["v"]
            return before["v"] + (p["v"] - before["v"]) * tempo.ease(p["ease"], (beat - before["at"]) / (p["at"] - before["at"]))
        before = p
    return before["v"]


# ---- one track

def warmth(x, amount):
    """Gentle overload, as from tubes: more body and overtones at the same loudness."""
    top = float(np.percentile(np.abs(x[::7]), 99.8)) or 1
    drive = np.float32((.6 + 3.4 * amount) / top)
    y = x * drive
    y = np.tanh(y + .12 * amount) - np.float32(np.tanh(.12 * amount))
    return y * np.float32(np.sqrt(np.mean(x ** 2) / max(np.mean(y ** 2), 1e-12)))


def chorus(x, amount):
    """Two slightly late, slowly drifting copies, one on each side. Whole cycles, so a loop still meets itself."""
    n, out = len(x), x * np.float32(1 - .3 * amount)
    i = np.arange(n, dtype="f8")
    for side, (late, every) in enumerate(((.013, 3.7), (.019, 4.9))):
        w = 2 * np.pi * max(1, round(n / FS / every)) / n
        where = i - (late + .0032 * np.sin(w * i + side * 2)) * FS
        base = np.floor(where)
        u, k = (where - base).astype("f4"), base.astype(np.int64)
        voice = x.mean(axis=1)
        y = voice.take(k, mode="wrap") * (1 - u) + voice.take(k + 1, mode="wrap") * u
        out[:, side] += y * np.float32(.75 * amount)
    return out


def gap(song):
    """Seconds between two repeats of the echo: a quarter note in 6/8 and its family, otherwise a dotted eighth."""
    return (1 if song["sig"][1] == 8 and song["sig"][0] % 3 == 0 else .75) * 60 / song["bpm"]


def echo(spec, f, song, amount):
    """Repeats in time with the music, from side to side, each darker than the last. Works on a spectrum."""
    wait = gap(song)
    tone = (1 / (1 + (f / 2600) ** 2) * f ** 2 / (f ** 2 + 220 ** 2)).astype("f4")
    once = tone * np.exp(-2j * np.pi * f * wait).astype("c8") * np.float32(.35 + .3 * amount)
    sides, now = np.zeros((len(f), 2), "c8"), np.ones_like(once)
    for k in range(7):
        now = now * once
        sides[:, k % 2] += now[:, 0]
    return spec + spec.mean(axis=1, keepdims=True) * sides * np.float32(1.1 * amount)


# ---- the whole song. ui/finish.js does the same sums while you listen.

def finish(x, given, loop=False):
    glue, warm, wide = given["glue"], given["warmth"], given["width"]
    if wide:
        middle, side = (x[:, :1] + x[:, 1:]) / 2, (x[:, :1] - x[:, 1:]) / 2 * np.float32(1 + wide)
        x = np.concatenate([middle + side, middle - side], axis=1)
    if glue:
        n = -(-len(x) // BLOCK)
        power = np.zeros(n)
        whole = len(x) // BLOCK
        power[:whole] = (x[:whole * BLOCK].reshape(whole, -1).astype("f8") ** 2).mean(axis=1)
        gains, slow = np.ones(n + 1), 0
        up, down = np.exp(-BLOCK / FS / .03), np.exp(-BLOCK / FS / .35)
        for _ in range(2 if loop else 1):  # a loop begins the way it ended
            gains[0] = gains[-1]
            for i, p in enumerate(power):  # turns down what is louder than usual, slowly enough not to be heard doing it
                slow = p + (slow - p) * (up if p > slow else down)
                over = max(0, 10 * np.log10(slow + 1e-12) + 30)
                gains[i + 1] = 10 ** (-over * .5 * glue / 20)
        ramp = np.interp(np.arange(len(x)) / BLOCK, np.arange(n + 1), gains)
        x = x * (ramp * 10 ** (4 * glue / 20)).astype("f4")[:, None]
    if given["level"]:
        x = x * np.float32(10 ** (given["level"] / 20))
    if warm:
        k = 1 + 2.5 * warm
        x = np.tanh(x * np.float32(k)) / np.float32(k) * np.float32(1 + .25 * warm)
    return limit(x) if given["level"] > 0 else x.astype("f4")


def powers(x):
    """How strong every tenth of a second is to the ear (ITU-R BS.1770, .4 s at a time)."""
    y = signal.lfilter([1.5308412300503478, -2.6509799951547297, 1.1690790799215869], [1, -1.6636551132560204, .7125954280732254], x, axis=0)
    y = signal.lfilter([1, -2, 1], [1, -1.9891696736297957, .9891990357870394], y, axis=0)
    size, hop = round(.4 * FS), round(.1 * FS)
    total = np.concatenate([[0], np.cumsum((y ** 2).sum(axis=1), dtype="f8")])
    starts = np.arange(0, max(1, len(x) - size), hop)
    return (total[np.minimum(starts + size, len(x))] - total[starts]) / size


def loudness(x):
    """Integrated loudness in LUFS."""
    return gated(powers(x))


def gated(power):
    """The loudness of the parts that are not silence."""
    loud = lambda p: -.691 + 10 * np.log10(np.mean(p) + 1e-20)
    power = power[-.691 + 10 * np.log10(power + 1e-20) > -70]
    if not len(power):
        return -70
    power = power[-.691 + 10 * np.log10(power + 1e-20) > loud(power) - 10]
    return float(loud(power))


def to_loudness(x, target):
    """Brings a finished song to a loudness, rounding off the few peaks that would go over."""
    return limit(x * np.float32(10 ** ((target - loudness(x)) / 20)))


def limit(x):
    """Nothing gets past -1 dB, and nothing under -3 dB is touched."""
    knee, roof = .7, .89
    a = np.abs(x)
    return np.where(a > knee, np.sign(x) * (knee + (roof - knee) * np.tanh((a - knee) / (roof - knee))), x).astype("f4")
