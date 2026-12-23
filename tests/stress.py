"""Measures a big song: 16 tracks, 10,240 notes, 128 bars of 4/4 at 70 BPM.   python -m tests.stress"""
import json
import os
import platform
import random
import sys
import time

import numpy as np

from continuum import instruments, midi, server, sound
from tests.songs import FS, song, track

NAMES = ["soft", "felt", "slow", "cello", "violin", "harp", "celesta", "choir"]


def big(tracks=16, notes=640, bars=128):
    have = [i["id"] for i in instruments.listing() if not i.get("muse")]
    use = [n for n in NAMES if n in have] or have
    rnd = random.Random(3)
    return song(*[track([[round(rnd.randrange(bars * 16) / 4, 2), rnd.choice([.25, .5, 1, 2, 4]), rnd.choice([0, 2, 4, 5, 7, 9, 11]) + 12 * rnd.randint(3, 6), rnd.uniform(.3, .9)] for _ in range(notes)],
                        name=f"Track {i + 1}", instrument=use[i % len(use)], length=bars * 4, volume=.5) for i in range(tracks)], beats=bars * 4, bpm=70, name="Big")


def main():
    raw, out = big(), {}

    def clock(name, fn):
        t = time.perf_counter()
        got = fn()
        out[name] = round(time.perf_counter() - t, 3)
        return got

    s = clock("check the song", lambda: server.clean(raw))
    clock("plan (keys)", lambda: sound.plan(s))
    parts = clock("render all 16 tracks, nothing kept", lambda: sound.layers(s, lambda text: None))
    x = clock("master", lambda: sound.master(s, parts))
    data = clock("write MIDI", lambda: midi.write(*server.score(s)))
    clock("read MIDI", lambda: midi.read(data))
    wav = clock("write WAV 24 bit", lambda: sound.wav(x, FS, 24, False))
    text = clock("to JSON", lambda: json.dumps(raw))
    music = 512 * 60 / 70
    out |= {"music (s)": round(music, 1), "times faster than real time": round(music / out["render all 16 tracks, nothing kept"], 1), "notes": sum(len(t["regions"][0]["notes"]) for t in raw["tracks"]),
            "peak": round(float(np.abs(x).max()), 3), "finite": bool(np.isfinite(x).all()), "wav MB": round(len(wav) / 1e6, 1), "json KB": round(len(text) / 1e3)}
    for k, v in out.items():
        print(f"{k:38} {v}")
    print(platform.processor(), os.cpu_count(), "threads", platform.platform(), "Python", sys.version.split()[0])


if __name__ == "__main__":
    main()
