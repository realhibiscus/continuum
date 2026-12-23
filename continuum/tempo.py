"""Where a beat falls in time. ui/tempo.js does the same sums, so the picture, the clicks and the sound agree."""
from bisect import bisect_right

PIECES = 48  # a curve is played as this many small steps


def ease(curve, x):
    """How far along the change is (0..1) when x of the way there. curve: the two handles, x1 y1 x2 y2."""
    x1, y1, x2, y2 = curve
    low, high = 0, 1
    for _ in range(30):
        t = (low + high) / 2
        if 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3 < x:
            low = t
        else:
            high = t
    t = (low + high) / 2
    return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3


def points(song):
    tempo = song.get("tempo") or {}
    return tempo["points"] if tempo.get("on") else []


def pieces(song):
    """[(beat, tempo from there on)]"""
    out, at, bpm = [(0, song["bpm"])], 0, song["bpm"]
    for p in points(song):
        if p["ease"]:
            wide = (p["at"] - at) / PIECES
            for i in range(PIECES):
                out.append((at + i * wide, bpm + (p["bpm"] - bpm) * ease(p["ease"], (i + .5) / PIECES)))
        at, bpm = p["at"], p["bpm"]
        out.append((at, bpm))
    return out


def clock(song):
    """A function from beats to seconds."""
    parts, seconds = pieces(song), [0]
    for (a, bpm), (b, _) in zip(parts, parts[1:]):
        seconds.append(seconds[-1] + (b - a) * 60 / bpm)
    starts = [a for a, _ in parts]

    def time(beat):
        i = max(0, bisect_right(starts, beat) - 1)
        return seconds[i] + (beat - starts[i]) * 60 / parts[i][1]
    return time


def section(song, a, b):
    """The tempo of the part from beat a to beat b, counted from a: {bpm, tempo}."""
    parts = pieces(song)
    inside = [{"at": at - a, "bpm": bpm, "ease": None} for at, bpm in parts if a < at < b]
    return {"bpm": [bpm for at, bpm in parts if at <= a][-1], "tempo": {"on": bool(inside), "points": inside}}
