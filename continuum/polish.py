"""The part that makes placed notes sound played, and writes strings when asked."""
from collections import defaultdict
import math
import zlib


def _wobble(*what):
    """A steady pseudo-random number in -1..1, so editing one note never moves another."""
    return zlib.crc32(repr(what).encode()) / 2 ** 31 - 1


def touch(notes, time, bar):
    """Piano notes in, played notes out: (seconds, seconds held, pitch, loudness)."""
    onsets = defaultdict(list)
    for b, _, p, _ in notes:
        onsets[round(b, 3)].append(p)

    # The pedal lifts on each bar, and wherever a new bass note arrives.
    end = max((b + l for b, l, _, _ in notes), default=0)
    lifts = {i * bar for i in range(math.ceil(end / bar) + 2)}
    bass = None
    for b in sorted(onsets):
        low = min(onsets[b])
        if low < 52 and low != bass:
            lifts.add(b)
            bass = low
    lifts = sorted(lifts)

    out = []
    for b, length, p, loud in notes:
        lift = next((x for x in lifts if x > b + .01), b + length)
        chord = sorted(onsets[round(b, 3)])
        roll = .016 * chord.index(p) if len(chord) > 2 else 0
        top = p == chord[-1] and p > 60
        v = loud * (1 + .07 * _wobble(b, p, "v")) * (1.08 if top else .94)
        out.append((time(b) + roll + .010 * _wobble(b, p, "t"),
                    time(max(b + length, lift)) - time(b), p, min(1, v)))
    return out


def follow(notes, beats, bar):
    """Slow strings from the harmony of other notes, as [beat, length, pitch, loudness]."""
    held = {}   # pitch -> [start, end]
    done = []
    voices = [50, 57, 64]

    def close(p):
        s, e = held.pop(p)
        done.append([s, e - s, p, .5])

    for i in range(math.ceil(beats / bar)):
        start, stop = i * bar, min(beats, (i + 1) * bar)
        weight, lowest = defaultdict(float), None
        for b, length, p, loud in notes:
            over = min(stop, b + length) - max(start, b)
            if over > 0:
                weight[p % 12] += over * (.5 + loud) * (1.5 if p < 60 else 1)
                lowest = p if lowest is None else min(lowest, p)
        wanted = set()
        if weight:
            root = lowest % 12
            classes = [root]
            for pc in sorted(weight, key=lambda x: (-weight[x], x)):
                # Semitone clashes are lovely on a fading piano and ugly on held strings.
                if len(classes) < 4 and all((pc - c) % 12 not in (0, 1, 11) for c in classes):
                    classes.append(pc)
            wanted.add(36 + root if root < 9 else 24 + root)
            uppers = classes[1:] + [root] * (len(classes) < 4)
            spots = []
            for pc in uppers:
                old = min(voices, key=lambda v: min((pc - v) % 12, (v - pc) % 12)) if voices else 60
                if old in voices:
                    voices.remove(old)
                near = [q for q in range(48, 77) if q % 12 == pc and q not in spots]
                spots.append(min(near, key=lambda q: abs(q - old)))
            voices = spots
            wanted |= set(spots)
        for p in list(held):
            if p not in wanted:
                close(p)
        for p in wanted:
            held.setdefault(p, [start, stop])[1] = stop
    for p in list(held):
        close(p)
    return sorted(done)
