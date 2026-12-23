"""Reads and writes MIDI, and asks MuseScore to translate its own files."""
from collections import defaultdict
import os
from pathlib import Path
import struct
import subprocess
import tempfile

from . import tempo
from .problem import Problem

TICKS = 480
SCORES = {".mscz", ".mscx", ".musicxml", ".mxl", ".xml"}


def _varlen(n):
    out = [n & 127]
    while n := n >> 7:
        out.append(n & 127 | 128)
    return bytes(reversed(out))


def _track(events):
    data, now = b"", 0
    for tick, _, message in sorted(events):
        data += _varlen(tick - now) + message
        now = tick
    data += b"\x00\xff\x2f\x00"
    return b"MTrk" + struct.pack(">I", len(data)) + data


def write(song, parts):
    """parts: {name, program, notes, pedal, volume, pan, dyn} for each track."""
    speeds = dict((round(at * TICKS), (at, bpm)) for at, bpm in tempo.pieces(song)).values()
    sharps = SHARPS[(song["key"] + MODES.get(song["scale"], 0)) % 12]
    tracks = [_track([(round(at * TICKS), 0, b"\xff\x51\x03" + round(60e6 / bpm).to_bytes(3, "big")) for at, bpm in speeds] + [
                      (0, 0, bytes((0xFF, 0x58, 4, song["sig"][0], song["sig"][1].bit_length() - 1, 24, 8))),
                      (0, 0, bytes((0xFF, 0x59, 2, sharps % 256, song["scale"] in MINOR)))])]
    for i, part in enumerate(parts):
        kit = part["program"] == 128
        ch = 9 if kit else i % 15 + (i % 15 >= 9)  # channel 10 is drums
        title = part["name"].encode("utf-8")
        control = lambda at, which, v: (round(at * TICKS), 0, bytes((0xB0 | ch, which, max(0, min(127, round(v))))))
        events = [(0, 0, b"\xff\x03" + _varlen(len(title)) + title), (0, 0, bytes((0xC0 | ch, part["program"] % 128))),
                  control(0, 7, 100 * part["volume"]), control(0, 10, 64 + 63 * part["pan"])]
        for down, up in part["pedal"]:
            events += [(round(down * TICKS), 3, bytes((0xB0 | ch, 64, 127))), (round(up * TICKS), 0, bytes((0xB0 | ch, 64, 0)))]
        events += [control(at, 11, 100 * v) for at, v in part["dyn"]]
        for b, length, p, loud in part["notes"]:
            start = round(b * TICKS)
            events.append((start, 2, bytes((0x90 | ch, p, max(1, min(127, round(loud * 127)))))))
            events.append((max(start + 1, round((b + length) * TICKS)), 1, bytes((0x80 | ch, p, 0))))
        tracks.append(_track(events))
    return b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), TICKS) + b"".join(tracks)


# The key signature a scale is written with: how far its home note is above the major scale with the same notes.
MODES = {"warm": 0, "lonely": 3, "dreamy": 7, "uneasy": 8, "dorian": 10, "mixolydian": 5, "locrian": 1, "harmonic": 3, "melodic": 3, "minor5": 3}
MINOR = {"lonely", "uneasy", "dorian", "locrian", "harmonic", "melodic", "minor5"}
SHARPS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5]  # for C, C#, D... major


def read(data):
    """{bpm, sig, beats, changes: [[beat, bpm]], key, meters, parts: [{name, program, notes, pedal, volume, pan}]}. Program 128 is a drum kit."""
    try:
        return _read(data)
    except (IndexError, struct.error):
        raise Problem("That MIDI file is damaged: it stops in the middle. Export it again from the program that made it.") from None


def _read(data):
    if data[:4] != b"MThd":
        raise Problem("That is not a MIDI file.")
    size, form, count, ticks = struct.unpack(">IHHH", data[4:14])
    if ticks & 0x8000 or not ticks:
        raise Problem("This MIDI file counts in video frames, which Continuum cannot read.")
    if form > 1:
        raise Problem("This MIDI file holds separate songs rather than one, which Continuum cannot read.")
    p = 8 + size
    tempos, meters, key, notes = [], {}, None, defaultdict(list)
    pedals, mixers = defaultdict(list), {}
    for _ in range(count):
        if data[p:p + 4] != b"MTrk":  # kinds of chunk made up by other programs may stand between the tracks
            if p >= len(data):
                raise IndexError
            p += 8 + struct.unpack(">I", data[p + 4:p + 8])[0]
            continue
        end = p + 8 + struct.unpack(">I", data[p + 4:p + 8])[0]
        if end > len(data):
            raise IndexError
        p += 8
        tick, status, program, open_, title = 0, 0, defaultdict(int, {9: 128}), defaultdict(list), ""
        feet, mixer = {}, {}

        def number():
            nonlocal p
            n = 0
            for _ in range(4):
                n = n << 7 | data[p] & 127
                p += 1
                if data[p - 1] < 128:
                    return n
            raise IndexError

        def finish(ch, a, until):
            start, loud, part = open_[ch, a].pop(0)
            notes[part].append([round(start / ticks, 4), round(max(until - start, ticks / 16) / ticks, 4), a, round(loud / 127, 4)])

        while p < end:
            tick += number()
            if data[p] & 128:
                status = data[p]
                p += 1
            if status < 128:
                raise IndexError
            if status == 0xFF:
                kind, n = data[p], (p := p + 1) and number()
                if kind == 0x51 and n == 3 and any(data[p:p + 3]):
                    tempos.append((tick, 60e6 / int.from_bytes(data[p:p + 3], "big")))
                elif kind == 3:
                    title = data[p:p + n].decode("utf-8", "replace").strip("\0 ")
                elif kind == 0x58 and data[p]:
                    meters.setdefault(tick, [data[p], 2 ** min(data[p + 1], 6)])
                elif kind == 0x59 and key is None:
                    fifths = data[p] - 256 if data[p] > 127 else data[p]
                    key = {"key": (fifths * 7 + (9 if data[p + 1] else 0)) % 12, "scale": "lonely" if data[p + 1] else "warm"}
                p += n
                continue
            if status in (0xF0, 0xF7):
                n = number()
                p += n
                continue
            kind, ch, a = status >> 4, status & 15, data[p]
            b = data[p + 1] if kind not in (0xC, 0xD) else 0
            p += 1 if kind in (0xC, 0xD) else 2
            if kind == 0xC and ch != 9:
                program[ch] = a
            elif kind == 0xB and a == 64:
                if b >= 64:
                    feet.setdefault(ch, tick)
                elif ch in feet:
                    pedals[title, program[ch]].append([round(feet.pop(ch) / ticks, 4), round(tick / ticks, 4)])
            elif kind == 0xB and a in (7, 10):
                mixer.setdefault((ch, a), b)
            elif kind == 9 and b:
                part = title, program[ch]
                open_[ch, a].append((tick, b, part))
                mixers.setdefault(part, {k: mixer.get((ch, k)) for k in (7, 10)})
            elif kind in (8, 9) and open_[ch, a]:
                finish(ch, a, tick)
        for ch, a in list(open_):  # notes that were never let go end with their track
            while open_[ch, a]:
                finish(ch, a, tick)
        for ch, down in feet.items():
            pedals[title, program[ch]].append([round(down / ticks, 4), round(tick / ticks, 4)])
        p = end
    if not notes:
        raise Problem("There are no notes in that file.")
    for part, found in notes.items():
        best = {}
        for b, length, pitch, loud in found:  # two staves on one key become one note
            old = best.get((b, pitch), (0, 0))
            best[b, pitch] = (max(length, old[0]), max(loud, old[1]))
        notes[part] = sorted([b, l, q, v] for (b, q), (l, v) in best.items())
    sig = meters[min(meters)] if meters else [4, 4]
    if sig[1] not in (2, 4, 8, 16) or sig[0] > 16:
        sig = [4, 4]
    bar = sig[0] * 4 / sig[1]
    last = max(b + l for part in notes.values() for b, l, *_ in part)
    tempos.sort()
    changes = []
    for tick, bpm in dict(tempos).items():
        bpm = round(bpm, 2)
        if tick and bpm != (changes[-1][1] if changes else round(tempos[0][1], 2)):
            changes.append([round(tick / ticks, 4), bpm])

    def mix(part):
        volume, pan = (mixers[part][k] for k in (7, 10))
        return {"volume": 1 if volume is None else round(volume / 100, 3), "pan": 0 if pan is None else round(max(-1, (pan - 64) / 63), 3)}

    return {"bpm": round(tempos[0][1], 2) if tempos else 120, "sig": sig,
            "beats": -(-(last - .05) // bar) * bar, "changes": changes,
            "key": key, "meters": len({tuple(m) for m in meters.values()}) - 1 if meters else 0,
            "parts": [{"name": part[0], "program": part[1], "notes": found, "pedal": pedals.get(part, []), **mix(part)} for part, found in notes.items()]}


def musescore():
    for root in ("PROGRAMFILES", "PROGRAMW6432"):
        for exe in sorted(Path(os.environ.get(root, "C:/Program Files")).glob("MuseScore*/bin/MuseScore*.exe"), reverse=True):
            if exe.stem.removeprefix("MuseScore").isdigit():
                return exe
    return None


def read_file(name, data):
    kind = Path(name).suffix.lower()
    if kind in (".mid", ".midi"):
        return read(data)
    if kind not in SCORES:
        raise Problem("Continuum opens MuseScore, MusicXML and MIDI files.")
    exe = musescore()
    if not exe:
        raise Problem("MuseScore is needed to open this. Export the score as MIDI instead.")
    with tempfile.TemporaryDirectory() as folder:
        score, out = Path(folder) / f"score{kind}", Path(folder) / "score.mid"
        score.write_bytes(data)
        try:
            subprocess.run([exe, "-o", out, score], timeout=90, capture_output=True,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired:
            pass
        if not out.exists():
            raise Problem("MuseScore could not read that score.")
        return read(out.read_bytes())
