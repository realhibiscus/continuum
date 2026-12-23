"""Muse Sounds, played by the user's own MuseScore.

Its recordings are locked inside MuseScore, so a part is written out as a score, MuseScore plays it into a sound file,
and that file becomes the part's sound. Only the phrases that changed are played again.
"""
from contextlib import closing
import hashlib
import io
import json
import math
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import threading
import zipfile

import numpy as np
from pedalboard.io import AudioFile

from . import midi
from .problem import Problem

FS = 44100
CACHE = Path(__file__).resolve().parent.parent / ".cache" / "muse"
KEEP = 800_000_000  # bytes of played phrases kept on disk
UNIT = 60 / 240 / 32  # the score runs at 240 with 32 steps to a quarter note: 8 ms, finer than anyone plays
BAR = 128
TAIL = 4              # seconds a phrase may ring on after its last note
SHAPES = [(192, "breve", 1), (128, "whole", 0), (96, "half", 1), (64, "half", 0), (48, "quarter", 1), (32, "quarter", 0), (24, "eighth", 1), (16, "eighth", 0),
          (12, "16th", 1), (8, "16th", 0), (6, "32nd", 1), (4, "32nd", 0), (3, "64th", 1), (2, "64th", 0), (1, "128th", 0)]
MARKS = [(.2, "pp"), (.36, "p"), (.52, "mp"), (.68, "mf"), (.86, "f"), (9, "ff")]
ORDER = [m for _, m in MARKS]
_one = threading.Lock()


def mark(loud):
    return next(m for top, m in MARKS if loud <= top)


_seen = (None, {})


def catalogue():
    """{number: (name, pack)} of every sound Muse Hub has installed here. New ones show up by themselves."""
    global _seen
    try:
        folder = Path((Path(os.environ["LOCALAPPDATA"]) / "MuseSampler" / ".config").read_text(encoding="utf-8").strip())
        file = folder / ".instruments"
        when = (str(file), file.stat().st_mtime_ns)
        if when != _seen[0]:
            with closing(sqlite3.connect(f"{file.as_uri()}?mode=ro", uri=True, timeout=2)) as db:
                rows = db.execute("select id, path from instruments where state = 1 order by id").fetchall()
            found = {int(n): (path.split("/")[-1], path.split("/")[0]) for n, path in rows if (folder / path).is_dir()}
            _seen = (when, found if midi.musescore() else {})
    except (OSError, KeyError, ValueError, sqlite3.Error):
        pass  # Muse Hub may be busy with it; what was there a moment ago still is
    return _seen[1]


def _voices(notes):
    """Notes (start, end, pitch, mark) sorted into lines that never overlap themselves. Equal ones share a chord."""
    chords = {}
    for a, b, p, mark in notes:
        chords.setdefault((a, b), {})[p] = mark
    lines = []
    for (a, b), pitches in sorted(chords.items()):
        line = next((l for l in lines if l[-1][1] <= a), None)
        if line is None:
            lines.append(line := [])
        line.append((a, b, pitches))
    return lines


def _spell(size):
    while size:
        steps, kind, dot = next(s for s in SHAPES[1:] if s[0] <= size)
        yield steps, "<dots>1</dots>" * dot + f"<durationType>{kind}</durationType>"
        size -= steps


SPELT = [14, 21, 16, 23, 18, 13, 20, 15, 22, 17, 24, 19]  # MuseScore's numbers for C, C#, D ... B
BREAK = '<Spanner type="Tie">{}<{}><location><fractions>{}/128</fractions></location></{}></Spanner>'


def score(parts, bars):
    """A MuseScore file. parts are (number of the sound, its name, pack, notes); every line of music gets a staff of its own."""
    lines = [(*sound, line) for *sound, notes in parts for line in _voices(notes)]
    heads, body, tracks = "", "", []
    for i, (number, name, pack, line) in enumerate(lines, 1):
        heads += (f'<Part id="{i}"><Staff><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff><trackName>{i}</trackName>'
                  f'<Instrument id="piano"><longName>{i}</longName><trackName>{i}</trackName><instrumentId>keyboard.piano</instrumentId></Instrument></Part>')
        attributes = {"museCategory": pack, "museName": name, "musePack": pack, "museUID": str(number), "museVendorName": "Muse", "playbackSetupData": "keyboards.piano"}
        tracks.append({"partId": str(i), "instrumentId": "piano", "soloMuteState": {"mute": False, "solo": False}, "out": {"balance": 0, "fxChain": {}, "volumeDb": 0, "auxSends": [{"active": False, "signalAmount": 0}] * 2},
                       "in": {"unitConfiguration": {}, "resourceMeta": {"attributes": attributes, "hasNativeEditorSupport": False, "id": f"{pack}\\{name}\\{number}", "type": "muse_sampler_sound_pack", "vendor": "MuseSounds"}}})
        out, now, mark = [[] for _ in range(bars)], 0, None

        def fill(a, b, pitches):
            """One rest or chord, cut at the bar lines and tied across them."""
            nonlocal mark
            pieces, at = [], a
            while at < b:
                end = min(b, (at // BAR + 1) * BAR)
                for steps, text in _spell(end - at):
                    pieces.append((at, steps, text))
                    at += steps
            for k, (at, steps, text) in enumerate(pieces):
                bar = out[at // BAR]
                if not pitches:
                    bar.append(f"<Rest>{text}</Rest>")
                    continue
                want = max(pitches.values(), key=ORDER.index)
                if k == 0 and want != mark:
                    mark = want
                    bar.append(f"<Dynamic><subtype>{mark}</subtype></Dynamic>")
                ties = BREAK.format("<Tie></Tie>", "next", steps, "next") if k < len(pieces) - 1 else ""
                ties += BREAK.format("", "prev", -pieces[k - 1][1], "prev") if k else ""
                bar.append(f"<Chord>{text}" + "".join(f"<Note>{ties}<pitch>{p}</pitch><tpc>{SPELT[p % 12]}</tpc></Note>" for p in sorted(pitches)) + "</Chord>")

        for a, b, pitches in line:
            fill(now, a, None)
            fill(a, b, pitches)
            now = b
        fill(now, bars * BAR, None)
        body += f'<Staff id="{i}">'
        for n, bar in enumerate(out):
            first = "" if n else "<TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>" + "<Tempo><tempo>4</tempo><followText>0</followText><text>240</text></Tempo>" * (i == 1)
            body += f"<Measure><voice>{first}{''.join(bar)}</voice></Measure>"
        body += "</Staff>"
    f = io.BytesIO()
    with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("META-INF/container.xml", '<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score.mscx"/></rootfiles></container>')
        z.writestr("score.mscx", f'<?xml version="1.0" encoding="UTF-8"?><museScore version="4.20"><Score><Division>480</Division>{heads}{body}</Score></museScore>')
        z.writestr("audiosettings.json", json.dumps({"activeSoundProfile": "MuseSounds", "aux": [], "master": {"balance": 0, "fxChain": {}, "volumeDb": 0}, "tracks": tracks}))
    return f.getvalue()


def perform(parts, bars):
    """Has MuseScore play a score, and gives the sound and the numbers of the sounds it used."""
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        (folder / "part.mscz").write_bytes(score(parts, bars))
        try:
            subprocess.run([midi.musescore(), "--tracks-diff", folder / "used.json", "-o", folder / "part.wav", folder / "part.mscz"],
                           timeout=300, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            used = json.loads((folder / "used.json").read_text(encoding="utf-8"))
            with AudioFile(str(folder / "part.wav")) as f:
                x = f.read(f.frames).T
        except (subprocess.TimeoutExpired, OSError, ValueError, KeyError):
            raise Problem("MuseScore could not play this part. Check that it still opens on its own.") from None
    return (np.repeat(x, 2, axis=1) if x.shape[1] == 1 else x), used


def _phrases(notes):
    """Splits (seconds, seconds held, pitch, loudness) where nothing is held across, so an edit only replays its phrase."""
    out, end = [], 0
    for n in sorted(notes):
        if not out or n[0] > end - .08 and n[0] - out[-1][0][0] > 12:
            out.append([])
        out[-1].append(n)
        end = max(end, n[0] + n[1]) if len(out[-1]) > 1 else n[0] + n[1]
    return out


def _run(sound, phrases):
    """Has MuseScore play the phrases one after another, and cuts the result up again."""
    number, name, pack = sound
    steps, starts, now = [], [], BAR
    for phrase in phrases:
        zero = phrase[0][0]
        starts.append(now)
        for at, held, p, loud in phrase:
            a = now + round((at - zero) / UNIT)
            steps.append((a, a + max(4, round(held / UNIT)), p, mark(loud)))
        now = math.ceil((max(s[1] for s in steps) + TAIL / UNIT) / BAR) * BAR
    x, used = perform([(number, name, pack, steps)], now // BAR)
    if any(t["soundId"] != str(number) if "soundId" in t else True for t in used["newTracks"] if t.get("instrumentId") != "metronome"):
        raise Problem(f"MuseScore could not find {name}. Check in Muse Hub that it is still installed, or choose another instrument.")
    cuts = [round(s * UNIT * FS) for s in starts] + [len(x)]
    lead = round(.05 * FS)  # bows start to move a little before the note
    return [x[max(0, a - lead):b - lead] for a, b in zip(cuts, cuts[1:])]


def _sound(number):
    return int(number), *catalogue()[int(number)]


def ready(number, notes):
    """What play would give, as far as it was played before, and the notes that still have to be."""
    done, missing = [], []
    for p in _phrases(notes):
        try:
            done.append((p[0][0] - .05, np.load(_path(number, p)).astype("f4"), p))
        except (OSError, ValueError):
            missing += p
    return done, missing


def _path(number, phrase):
    zero = phrase[0][0]
    what = [2, int(number), [[round((a - zero) / UNIT), round(l / UNIT), p, mark(v)] for a, l, p, v in phrase]]
    return CACHE / (hashlib.sha1(json.dumps(what).encode()).hexdigest() + ".npy")


def play(number, notes):
    """[(second it starts, sound)] for notes given as (second, seconds held, pitch, loudness)."""
    CACHE.mkdir(parents=True, exist_ok=True)
    phrases = _phrases(notes)

    def path(phrase):
        return _path(number, phrase)

    with _one:
        missing = {path(p): p for p in phrases if not path(p).exists()}
        if missing:
            for file, x in zip(missing, _run(_sound(number), list(missing.values()))):
                fresh = file.with_suffix(".new")  # a half-written file may never be read
                with open(fresh, "wb") as f:
                    np.save(f, x.astype("f2"))
                fresh.replace(file)
        out = []
        for p in phrases:
            path(p).touch()
            out.append((p[0][0] - .05, np.load(path(p)).astype("f4")))
        files = sorted(CACHE.glob("*.npy"), key=lambda f: -f.stat().st_mtime)
        total = 0
        for f in files:
            total += f.stat().st_size
            if total > KEEP:
                f.unlink()
    return out


# ---- single keys, so you hear the real sound while you place notes

KEY = 1.2  # seconds a key is held


def _keys(number):
    return CACHE / f"keys-{number}.npz"


def knows(number):
    return _keys(number).exists()


def key(number, pitch, step, near_too=False):
    """(one key as MuseScore plays it, semitones it is off, every key kept), or None if its keys are not ready.
    A key in between is borrowed from the nearest. A key without a sound is silent, unless near_too asks for one that has."""
    try:
        with np.load(_keys(number)) as keys:
            there = sorted(int(k) for k in keys.files)
            near = min(there, key=lambda k: abs(k - pitch), default=None)
            if near is None or abs(near - pitch) >= step and not near_too:
                return np.zeros((FS // 10, 2), "f4"), 0, there
            return keys[str(near)].astype("f4"), pitch - near if abs(near - pitch) < step else 0, there
    except (OSError, ValueError, zipfile.BadZipFile):
        return None


def learn(number, step):
    """Has MuseScore play one key after another and keeps them. step 1 for drums, where every key is a sound of its own."""
    number = int(number)
    with _one:
        if not _keys(number).exists():
            gap, hold = (BAR * 2, round(KEY / UNIT)) if step > 1 else (BAR // 2, BAR // 4)
            pitches = range(24, 104, step)
            x, _ = perform([(*_sound(number), [(BAR + i * gap, BAR + i * gap + hold, p, "mf") for i, p in enumerate(pitches)])], (BAR + len(pitches) * gap) // BAR + 3)
            lead, out = round(.02 * FS), {}
            for i, p in enumerate(pitches):
                a = round((BAR + i * gap) * UNIT * FS) - lead
                y = x[a:a + round(gap * UNIT * FS)]
                if np.abs(y).max() > 1e-3:
                    y = y * np.minimum(1, np.arange(len(y), 0, -1) / (.15 * FS))[:, None]
                    out[str(p)] = (y * min(.05 / max(1e-4, np.sqrt((y[:FS // 2] ** 2).mean())), .9 / np.abs(y).max())).astype("f2")
            CACHE.mkdir(parents=True, exist_ok=True)
            fresh = _keys(number).with_suffix(".new.npz")
            np.savez(fresh, **out)
            fresh.replace(_keys(number))
            for old in sorted(CACHE.glob("keys-*.npz"), key=lambda f: -f.stat().st_mtime)[40:]:
                old.unlink()
