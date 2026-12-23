"""Muse Sounds. The last class needs MuseScore 4 and Muse Hub's sounds on this computer, and is skipped without them."""
import io
import os
import sqlite3
import tempfile
import time
import unittest
import zipfile
from contextlib import closing
from pathlib import Path
from unittest import mock
from xml.etree import ElementTree

import numpy as np

from continuum import instruments, midi, muse, server, sound
from continuum.problem import Problem
from tests.songs import FS, db, heard, key, song, track


class Catalogue(unittest.TestCase):
    def setUp(self):
        box = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(box.cleanup)
        self.dir = Path(box.name)
        (self.dir / "MuseSampler").mkdir()
        (self.dir / "MuseSampler" / ".config").write_text(str(self.dir), encoding="utf-8")
        with closing(sqlite3.connect(self.dir / ".instruments")) as db:
            db.execute("create table instruments (id integer primary key, path text, state integer)")
            db.executemany("insert into instruments values (?, ?, ?)", [(92, "Muse Strings/Violins 2", 1), (108, "Muse Brass/French Horn", 1), (109, "Muse Brass/Trumpets a4", 0), (110, "Muse Brass/Trumpet", 1), (9000, "Future Pack/Glass Harp", 1), (81, "Muse Drumline/Snares", 1)])
            db.commit()
        for name in ("Muse Strings/Violins 2", "Muse Brass/French Horn", "Muse Brass/Trumpets a4", "Future Pack/Glass Harp", "Muse Drumline/Snares"):
            (self.dir / name).mkdir(parents=True)
        for p in (mock.patch.dict(os.environ, LOCALAPPDATA=str(self.dir)), mock.patch.object(muse, "_seen", (None, {})), mock.patch.object(midi, "musescore", lambda: "x")):
            p.start()
            self.addCleanup(p.stop)

    def test_only_what_is_really_installed(self):
        self.assertEqual(set(muse.catalogue()), {92, 108, 9000, 81})

    def test_types_and_names(self):
        found = {i["id"]: i for i in instruments.listing()}
        self.assertEqual(found["violins-muse"]["type"], "Strings", "songs made before keep their instrument")
        self.assertEqual((found["muse:108"]["name"], found["muse:108"]["type"]), ("Muse French Horn", "Brass"))
        self.assertEqual(found["muse:9000"]["type"], "Future Pack", "a new set shows up by itself")
        self.assertEqual(found["muse:81"]["name"], "Muse Marching Snares")
        self.assertEqual(len(found), len(instruments.listing()))

    def test_a_sound_that_went_away(self):
        for key, name in (("violas-muse", "Violas"), ("muse:110", "Soft Piano")):
            s = server.clean(song(track([(0, 1, 60, .5)], instrument=key)))
            self.assertEqual(sound.known(s["tracks"][0]).name, name)
            self.assertEqual(len(sound.missing(s)), 1)

    def test_score(self):
        z = zipfile.ZipFile(io.BytesIO(muse.score([(108, "French Horn", "Muse Brass", [(0, 200, 60, "p"), (0, 200, 64, "p"), (100, 131, 67, "f")])], 2)))
        x = ElementTree.fromstring(z.read("score.mscx"))
        self.assertEqual(len(x.findall("Score/Staff")), 2, "notes that overlap get a staff of their own")
        size = {k: s for s, k, d in muse.SHAPES if not d}
        for m in x.iter("Measure"):
            self.assertEqual(sum(size[c.findtext("durationType")] * (3 if c.find("dots") is not None else 2) // 2 for c in m.find("voice") if c.tag in ("Chord", "Rest")), 128)
        self.assertEqual(z.read("audiosettings.json").count(b'"museUID": "108"'), 2)

    def test_drums_in_midi_files(self):
        s = server.clean(song(track([(0, 1, 60, .5)])))
        part = {"name": "Kit", "program": 128, "notes": [[0, .5, 36, .5]], "pedal": [], "volume": 1, "pan": 0, "dyn": []}
        got = midi.read(midi.write(s, [part, {**part, "name": "Piano", "program": 0}]))["parts"]
        self.assertEqual([(p["name"], p["program"]) for p in got], [("Kit", 128), ("Piano", 0)])


@unittest.skipUnless(muse.catalogue(), "MuseScore 4 with Muse Sounds is not installed")
class Played(unittest.TestCase):
    def setUp(self):
        box = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(box.cleanup)
        p = mock.patch.object(muse, "CACHE", Path(box.name))
        p.start()
        self.addCleanup(p.stop)

    def test_the_chosen_sound_plays_on_time(self):
        name = lambda n: next((k for k, v in muse.catalogue().items() if v[0] == n), None)
        keys = [n for n in (name("Violins 1"), name("Violas"), name("Marimba")) if n]
        heard = []
        for n in keys[-2:]:
            [(at, x)] = muse.play(n, [(1, 1, 64, .5), (3, .5, 67, .9)])
            loud = np.abs(x[:2 * FS]).max(1)  # the first of the two notes
            self.assertGreater(loud.max(), .002)
            if muse.catalogue()[n][0] == "Marimba":
                self.assertAlmostEqual(at + np.argmax(loud > loud.max() * .1) / FS, 1, delta=.05)
            heard.append(x[:FS])
        self.assertGreater(np.abs(heard[0] - heard[1]).max(), .002, "two instruments never share a kept sound")

    def test_keys(self):
        n = next((k for k, v in muse.catalogue().items() if v[0] == "Toms"), None)
        if not n:
            self.skipTest("no toms")
        data, borrowed, only = sound.preview(key(f"muse:{n}"), 45, .6, True)
        self.assertEqual((borrowed, only), (False, []))
        self.assertGreater(np.abs(np.frombuffer(data, "f4")).max(), .01)
        data, borrowed, only = sound.preview(key(f"muse:{n}"), 80)
        self.assertEqual((np.abs(np.frombuffer(data, "f4")).max(), only[1] < 80), (0, True))

    def test_a_key_is_as_loud_as_in_the_song(self):
        """This was 10 dB too loud on held sounds, which made editing unpleasant."""
        for name in ("Violins 1", "Soft Piano"):
            n = next((k for k, v in muse.catalogue().items() if v[0] == name), None)
            if not n:
                continue
            for loud in (.3, .8):
                t = key(f"muse:{n}")
                alone = heard(sound.preview(t, 72, loud, True)[0])
                t = track([(0, 1.6, 72, loud)], instrument=f"muse:{n}", knobs=t["knobs"])
                self.assertAlmostEqual(db(alone[FS // 4:FS]), db(sum(sound.layers(server.clean(song(t))).values())[FS // 4:FS]), delta=3, msg=(name, loud))

    def test_a_new_note_does_not_wait(self):
        n = next((k for k, v in muse.catalogue().items() if v[0] == "Violins 1"), next(iter(muse.catalogue())))
        notes = [(i * 4 + b, 1.5, 67 + b, .5) for i in range(5) for b in (0, 2)]
        def go(notes):
            s = server.clean(song(track(notes, instrument=f"muse:{n}", length=24), beats=24))
            return next(iter(sound.plan(s).values()))
        first = go(notes)
        began = time.time()
        x, soon = sound.quick(first)  # nothing was ever played: the closest built-in instrument
        self.assertLess(time.time() - began, 2)
        self.assertTrue(soon and np.abs(x).max() > .001)
        sound.stem(first)
        self.assertFalse(sound.quick(first)[1])
        muse.learn(n, 4)
        more = go([*notes, (21, 1.5, 72, .5)])
        with mock.patch.object(muse, "perform", side_effect=AssertionError("it waited for MuseScore")):
            began = time.time()
            x, soon = sound.quick(more)
            self.assertLess(time.time() - began, 2)
        self.assertTrue(soon)
        real = sound.stem(more)
        for a in (0, 4, 16, 20):  # as loud as the real one, both where it is kept and where it is quick
            self.assertAlmostEqual(db(x[a * FS:(a + 4) * FS]), db(real[a * FS:(a + 4) * FS]), delta=3, msg=a)

    def test_a_soft_piano_does_not_knock(self):
        n = next((k for k, v in muse.catalogue().items() if v[0] == "Soft Piano"), None)
        if not n:
            self.skipTest("no Soft Piano")
        s = server.clean(song(track([(i * 1.5, 1, p, .3) for i, p in enumerate((84, 84, 79, 84))], instrument=f"muse:{n}")))
        go = lambda: sound._stem(s["tracks"][0], sound.heard(s["tracks"][0], s), s, 8 * FS)
        x = go()
        with mock.patch.object(sound, "_soften_knocks", lambda *_: None):
            plain = go()

        def share(x, at, low):
            y = x[max(0, round((at - .02) * FS)):round((at + .1) * FS)].mean(1)
            power, f = np.abs(np.fft.rfft(y * np.hanning(len(y)), 1 << 16)) ** 2, np.fft.rfftfreq(1 << 16, 1 / FS)
            return 10 * np.log10(power[f < low].sum()), 10 * np.log10(power[f > low * 1.5].sum())
        for at in (0, 1.5, 4.5):
            (knock, tone), (before, same) = share(x, at, 450), share(plain, at, 450)
            self.assertLess(knock, before - 8, at)
            self.assertAlmostEqual(tone, same, delta=.3, msg=at)

    def test_every_velocity_counts(self):
        """MuseScore only knows six strengths, so the steps in between are made here."""
        n = next((k for k, v in muse.catalogue().items() if v[0] == "Violins 1"), next(iter(muse.catalogue())))
        v = [.38, .5, .55, .67, .9]
        s = server.clean(song(track([(i * 3, 2, 67, w) for i, w in enumerate(v)], instrument=f"muse:{n}")))
        x = sum(sound.layers(s).values())
        level = [db(x[round((i * 3 + .4) * FS):round((i * 3 + 1.6) * FS)]) for i in range(5)]
        self.assertTrue(all(b - a > .8 for a, b in zip(level, level[1:])), level)
        self.assertGreater(level[-1] - level[0], 5)

    def test_gone_since(self):
        with self.assertRaises(Problem), mock.patch.object(muse, "catalogue", lambda: {999999: ("Nothing", "Muse Nothing")}):
            muse.play(999999, [(0, 1, 60, .5)])


if __name__ == "__main__":
    unittest.main()
