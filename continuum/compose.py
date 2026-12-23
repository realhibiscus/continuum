"""A starting idea: a few sections of soft piano to edit or build on."""
import random

SCALES = {
    "dreamy": (0, 2, 4, 6, 7, 9, 11),   # Lydian: floats, never quite lands
    "warm": (0, 2, 4, 5, 7, 9, 11),     # major
    "lonely": (0, 2, 3, 5, 7, 8, 10),   # natural minor
    "uneasy": (0, 1, 3, 5, 7, 8, 10),   # Phrygian
    "dorian": (0, 2, 3, 5, 7, 9, 10), "mixolydian": (0, 2, 4, 5, 7, 9, 10), "harmonic": (0, 2, 3, 5, 7, 8, 11),
    "melodic": (0, 2, 3, 5, 7, 9, 11), "locrian": (0, 1, 3, 5, 6, 8, 10),
    "major5": (0, 2, 4, 7, 9), "minor5": (0, 3, 5, 7, 10), "chromatic": tuple(range(12)),
}
# An idea needs seven notes to build chords from, and a set of chords. These scales borrow both from a relative.
SEVEN = {"major5": "warm", "minor5": "lonely", "chromatic": "warm"}
LIKE = {"mixolydian": "warm", "dorian": "lonely", "harmonic": "lonely", "melodic": "lonely", "locrian": "uneasy"}

# Two sets of four chords each: (bass degree, upper degrees).
CHORDS = {
    "dreamy": (((0, (4, 6, 8)), (5, (7, 9, 11)), (3, (5, 7, 9)), (4, (6, 7, 9))),
               ((2, (4, 6, 8)), (5, (7, 8, 11)), (1, (5, 7, 8)), (4, (5, 7, 9)))),
    "warm": (((0, (4, 7, 8)), (4, (6, 8, 9)), (5, (7, 9, 11)), (3, (5, 7, 8))),
             ((1, (3, 5, 7)), (3, (7, 9, 11)), (5, (7, 8, 11)), (4, (7, 8, 11)))),
    "lonely": (((0, (4, 7, 8)), (5, (7, 9, 11)), (2, (4, 6, 8)), (6, (8, 9, 11))),
               ((3, (5, 7, 9)), (0, (4, 6, 9)), (5, (7, 8, 11)), (4, (6, 7, 8)))),
    "uneasy": (((0, (4, 7, 8)), (1, (5, 7, 8)), (0, (4, 5, 9)), (5, (7, 8, 11))),
               ((3, (5, 7, 8)), (1, (3, 7, 9)), (6, (8, 10, 11)), (0, (4, 7, 8)))),
}


def _motif(rng, chord, gaps):
    beats = [rng.choice(gaps)]
    count = rng.choice((3, 4))
    while len(beats) < count:
        beats.append(beats[-1] + rng.choice(gaps))
    steps = [0]
    for _ in beats[1:]:
        steps.append(steps[-1] + rng.choice((-2, -1, -1, 1, 1, 2, 3)))
    return [(b, s) for b, s in zip(beats, steps) if b < chord - .75]


def idea(scale, key, beats, seed, sig=(4, 4), sparse=.5):
    """Piano notes as [beat, length, pitch, loudness]."""
    rng = random.Random(seed)
    scale = SEVEN.get(scale, scale)
    semis, scale = SCALES[scale], LIKE.get(scale, scale)
    root = 36 + key if key <= 7 else 24 + key

    def pitch(degree, octave=0):
        return root + 12 * (octave + degree // 7) + semis[degree % 7]

    chord = 2 * sig[0] * 4 / sig[1]  # two bars, in quarter notes
    rolling = sig[1] == 8            # 6/8 and its family move in eighth notes
    gaps = (.5, 1, 1.5) if rolling else (1, 1.5, 2)
    steps_up = (.5,) if rolling else (.5, .5, 1)
    motifs = [_motif(rng, chord, gaps), _motif(rng, chord, gaps)]
    notes = []
    for c in range(max(1, int(beats // chord))):
        part = 1 if c // 4 % 4 == 2 else 0
        bass, uppers = CHORDS[scale][part][c % 4]
        t = c * chord
        low = pitch(bass)
        low += 12 if low < 30 else -12 if low > 47 else 0
        notes.append([t, chord, low, .5])
        when = t + (.5 if rolling else rng.choice((.5, 1)))
        for i, d in enumerate(uppers):
            if i == 0 or rng.random() > sparse * .55:
                notes.append([when, t + chord - when, pitch(d, 1), .4])
            when += rng.choice(steps_up)
        if c % 2 and rng.random() < sparse:
            continue  # the gap is part of the tune
        anchor = uppers[c % 3] + 7
        shape = motifs[part]
        for i, (b, step) in enumerate(shape):
            if i and rng.random() < sparse * .3:
                continue
            degree = anchor + step
            if i in (0, len(shape) - 1):  # begin and end on the harmony
                near = [u + 7 * o for u in uppers for o in (0, 1, 2)]
                degree = min(near, key=lambda d: (abs(d - degree), d))
            p = pitch(degree, 1)
            while p > 84:
                p -= 12
            end = shape[i + 1][0] if i + 1 < len(shape) else chord
            notes.append([t + b, max(.5, end - b), p, round(.65 - .05 * i, 2)])
    return sorted([b, min(l, beats - b), p, v] for b, l, p, v in notes if b < beats)
