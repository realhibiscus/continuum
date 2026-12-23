"""Musical time, sound, loops, curves and files."""
import io
import json
import struct
import unittest
from unittest import mock

import numpy as np
from pedalboard.io import AudioFile
from scipy.io import wavfile

from continuum import effects, instruments, midi, server, sound, tempo
from continuum.problem import Problem
from .songs import FS, db, heard, key, region, song, track

S = [1 / 3, 1 / 3, 2 / 3, 2 / 3]


def mix(raw):
    s = server.clean(raw)
    return sum(sound.layers(s).values())


def beat(x, a, b):
    return x[round(a * FS):round(b * FS)]


class Time(unittest.TestCase):
    def test_known_times(self):
        for bpm, beats, want in ((65, 196, 196 * 60 / 65), (45, 196, 261.33333333), (240, 7, 1.75)):
            self.assertAlmostEqual(tempo.clock({"bpm": bpm})(beats), want, 7)

    def test_long_song_does_not_drift(self):
        time = tempo.clock({"bpm": 70, "tempo": {"on": True, "points": [{"at": i, "bpm": 70 + i % 5, "ease": None} for i in range(1, 900)]}})
        self.assertAlmostEqual(time(900), sum(60 / (70 + i % 5) for i in range(900)), 6)

    def test_a_part_keeps_its_times(self):
        s = {"bpm": 60, "tempo": {"on": True, "points": [{"at": 8, "bpm": 120, "ease": S}, {"at": 20, "bpm": 80, "ease": None}]}}
        whole, part = tempo.clock(s), tempo.clock(tempo.section(s, 5, 25))
        for b in (0, 1, 3, 10, 20):
            self.assertAlmostEqual(part(b), whole(5 + b) - whole(5), 2)


class Checks(unittest.TestCase):
    def test_nonsense_is_refused_with_a_reason(self):
        for bad in ({"bpm": 0}, {"bpm": float("nan")}, {"sig": [4, 3]}, {"beats": -1}, {"beats": 5000},
                    {"tracks": [track([[0, 1, 128, .5]])]}, {"tracks": [track([[0, 1, 60, 2]])]}, {"tracks": [track([[0, float("inf"), 60, .5]])]},
                    {"tracks": [track(), track()]}, {"tracks": [track(name=str(i)) for i in range(65)]}):
            with self.assertRaises(Problem, msg=str(bad)[:80]):
                server.clean(song(**{"tracks": [track()], **bad}))

    def test_every_midi_pitch_sounds(self):
        for name in ("soft", "slow", "organ", "harp", "flute"):
            if name not in instruments.ALL:
                continue
            for p in (0, 12, 60, 120, 127):
                x = mix(song(track([[0, 2, p, .7]], instrument=name), beats=4))
                self.assertTrue(np.isfinite(x).all() and np.abs(x).max() > 0, (name, p))

    def test_unknown_instrument_is_stood_in_for_and_kept(self):
        raw = song(track([[0, 2, 60, .7]], instrument="from the future"))
        s = server.clean(raw)
        self.assertEqual(s["tracks"][0]["instrument"], "from the future")
        self.assertIn("Piano", sound.missing(s)["Piano"])
        self.assertGreater(db(beat(mix(raw), 0, 1)), -60)


class Playing(unittest.TestCase):
    """The notes that were written are the notes that sound."""
    def built_in(self):
        return {k: i for k, i in instruments.ALL.items()}

    def test_harder_is_louder_on_every_instrument(self):
        for name in self.built_in():
            soft, hard = (np.sqrt((mix(song(track([[0, 2, 60, v]], instrument=name), beats=4)) ** 2).mean()) for v in (.25, .95))
            self.assertGreater(20 * np.log10(hard / soft), 3, name)

    def test_a_key_while_editing_is_as_loud_as_in_the_song(self):
        for name in self.built_in():
            for loud, more in ((.3, {}), (.9, {}), (.3, {"dyn": [{"at": 0, "v": .5, "ease": None}], "bands": [["low", 900, -9, 0]]})):
                t = key(name, **more)
                alone = heard(sound.preview(t, 72, loud)[0]) * .25
                t = {**t, "volume": .25, "eq": {"by": "you", "bands": more.get("bands", [])}, "regions": [region([[0, 1.6 if instruments.ALL[name].held else 1.2, 72, loud]])]}
                self.assertAlmostEqual(db(alone[:FS]), db(mix(song(t))[:FS]), delta=1, msg=(name, loud))

    def test_the_high_piano_is_only_piano(self):
        """The top recordings are very quiet, and their hiss used to whistle along with the note."""
        for midi in range(66, 98, 3):
            x, f0 = sound.piano_key(midi, 2), sound.hz(midi)
            y = x[round(.3 * FS):round(1.5 * FS)].mean(1)
            power, f = np.abs(np.fft.rfft(y * np.hanning(len(y)), 1 << 18)) ** 2, np.fft.rfftfreq(1 << 18, 1 / FS)
            string = np.zeros(len(f), bool)
            for k in range(1, 14):
                h = f0 * k * (1 + .0006 * k * k)
                string |= np.abs(f - h) < max(12, h * .012)
            self.assertLess(10 * np.log10(power[~string].sum() / power[string].sum()), -34, midi)

    def test_the_right_pitch(self):
        for name in self.built_in():
            x = mix(song(track([[0, 3, 69, .7]], instrument=name), beats=6))[int(.3 * FS):int(2.3 * FS)].mean(1)
            power = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 18)) ** 2
            f = np.fft.rfftfreq(1 << 18, 1 / FS)
            near = lambda hz: power[np.abs(f - hz) < hz * .03].sum()  # half a semitone each way
            in_tune = sum(near(440 * k) for k in (.5, 1, 2, 3, 4))
            self.assertGreater(in_tune / power[f > 60].sum(), .5, name)

    def test_chords_repeats_and_silence_after_the_end(self):
        one = lambda *notes: mix(song(track([list(n) for n in notes], instrument="organ"), beats=16))
        chord, parts = one(*[(0, 4, p, .6) for p in range(40, 88, 2)]), sum(one((0, 4, p, .6)) for p in range(40, 88, 2))
        self.assertLess(np.abs(chord - parts).max(), .02 * np.abs(parts).max(), "all 24 notes of a chord sound")
        x = one((0, 4, 60, .6))
        self.assertGreater(db(beat(x, 3, 3.9)), db(beat(x, 1, 2)) - 3, "held to its end")
        self.assertLess(db(beat(x, 14, 16)), db(beat(x, 1, 2)) - 40, "and then let go")
        again = one((0, 1, 60, .6), (1, 1, 60, .6), (1, 3, 60, .6))
        self.assertTrue(np.isfinite(again).all() and db(beat(again, 1.2, 1.9)) > -80)


class Loops(unittest.TestCase):
    def test_exactly_as_long_as_its_beats(self):
        for bpm, beats, sig in ((45, 196, [4, 4]), (65, 12, [6, 8]), (77, 15, [5, 4])):
            s = server.clean(song(track([[0, 2, 60, .7]]), bpm=bpm, beats=beats, sig=sig, loop=True))
            self.assertEqual(sound.frames(s), round(beats * 60 / bpm * FS))

    def test_the_end_rings_into_the_start(self):
        t = track([[15, 1, 60, .9]], knobs={"soft": .3, "space": .8, "swell": 0, "tape": 0, "echo": .5, "chorus": .3})
        x = mix(song(t, loop=True))
        self.assertGreater(db(beat(x, 0, .5)), db(beat(x, 14, 14.9)) + 6)
        self.assertLess(np.abs(x[0] - x[-1]).max(), 3 * np.abs(np.diff(x, axis=0)).max())
        # Going round twice as a longer song gives the same second round.
        self.enterContext(mock.patch("continuum.polish._wobble", lambda *a: 0))  # no two bars are played alike
        twice = track([[15, 1, 60, .9]], knobs=t["knobs"], length=16)
        twice["regions"][0]["span"] = 32
        y = mix(song({**twice, "knobs": {**t["knobs"], "chorus": 0}}, loop=True, beats=32))
        z = mix(song({**t, "knobs": {**t["knobs"], "chorus": 0}}, loop=True))
        self.assertLess(db(y[16 * FS:] - z) - db(z), -25)

    def test_a_marked_part_is_the_same_music(self):
        notes = [[i, 1, 60 + i, .7] for i in range(16)]
        whole = mix(song(track(notes, instrument="harpsichord")))
        part = mix(song(track(notes, instrument="harpsichord"), loop=True, range=[4, 8]))
        self.assertEqual(len(part), 4 * FS)
        for i in range(4):
            f = lambda x: np.fft.rfft(x.mean(1) * np.hanning(len(x)), 1 << 17)
            a, b = np.abs(f(beat(whole, 4 + i + .05, 4 + i + .8))), np.abs(f(beat(part, i + .05, i + .8)))
            self.assertAlmostEqual(np.argmax(a) * FS / (1 << 17), np.argmax(b) * FS / (1 << 17), delta=3)

    def test_a_held_note_joins_a_part_it_reaches_into(self):
        s = sound.section(server.clean(song(track([[0, 12, 60, .7]], instrument="slow"), track([[0, 12, 60, .7]], name="P2"), loop=True, range=[4, 8])))
        self.assertEqual([len(sound.heard(t, s)) for t in s["tracks"]], [1, 0])

    def test_hundreds_of_rounds_hold_together(self):
        x = mix(song(track([[i, 1, 60, .7] for i in range(4)]), beats=4, loop=True))
        self.assertEqual(len(np.tile(x, (300, 1))) / FS, 300 * 4)


class Mixing(unittest.TestCase):
    def setUp(self):
        self.t = lambda **k: track([[0, 8, 60, .6]], instrument="organ", **k)

    def test_gain_pan_mute_solo(self):
        full = mix(song(self.t()))
        self.assertAlmostEqual(db(mix(song(self.t(volume=.5)))) - db(full), -6.02, 1)
        left = mix(song(self.t(pan=-1)))
        self.assertLess(db(left[:, 1]), -100)
        self.assertEqual(np.abs(mix(song(self.t(mute=True)))).max(), 0)
        two = mix(song(self.t(solo=True), track([[0, 8, 48, .6]], name="B", instrument="organ"), track([[0, 8, 48, .6]], name="C", instrument="organ", solo=True)))
        self.assertGreater(db(two), db(full) + .5)

    def test_every_extreme_stays_finite_and_under_the_roof(self):
        knobs = dict.fromkeys(server.KNOBS, 1)
        loud = [track([[i / 4, 4, 40 + i % 40, 1] for i in range(64)], name=str(k), knobs=knobs, volume=2) for k in range(3)]
        s = server.clean(song(*loud, finish={"glue": 1, "warmth": 1, "width": 1, "level": 12, "loud": -8}))
        x = sound.master(s, sound.layers(s))
        self.assertTrue(np.isfinite(x).all())
        self.assertLessEqual(np.abs(x).max(), .892)

    def test_level_and_loudness(self):
        s = lambda **f: server.clean(song(self.t(), finish=f))
        base = sound.master(s(), sound.layers(s()))
        down = sound.master(s(level=-6), sound.layers(s()))
        self.assertAlmostEqual(db(down) - db(base), -6, 1)
        self.assertAlmostEqual(effects.loudness(sound.master(s(loud=-18), sound.layers(s()))), -18, delta=.3)


class Balance(unittest.TestCase):
    def test_a_buried_melody_comes_out(self):
        melody = track([(i * 2, 2, 72 + i % 3, .5) for i in range(8)], name="Melody", instrument="violin")
        piano = track([(i / 2, .5, p, .6) for i in range(32) for p in (48, 55, 60)], name="Piano")
        pads = [track([(0, 16, 50 + k, .6)], name=f"Pad {k}", instrument="slow") for k in range(4)]
        quiet = track([(0, 16, 50, .6)], name="Muted", instrument="slow", mute=True, volume=.7)
        s = server.clean(song(melody, piano, *pads, quiet))
        roles = {"Melody": "lead", "Piano": "support", "Muted": "support", **{f"Pad {k}": "chords" for k in range(4)}}

        def over():
            parts = sound.layers(s)
            return effects.loudness(parts["Melody"]) - effects.loudness(sum(x for k, x in parts.items() if k != "Melody"))
        self.assertLess(over(), -6)
        got = sound.balance(s, roles)
        self.assertNotIn("Muted", got)
        self.assertTrue(all(0 < v <= 2 for v in got.values()), got)
        for t in s["tracks"]:
            t["volume"] = got.get(t["id"], t["volume"])
        self.assertGreater(over(), -.5)
        again = sound.balance(s, roles)
        self.assertTrue(all(abs(again[k] / got[k] - 1) < .1 for k in got), "pressing it twice changes nothing more")

    def test_it_says_what_is_missing(self):
        with self.assertRaises(Problem):
            sound.balance(server.clean(song(track([(0, 1, 60, .5)]))), {"Piano": "lead"})


class Curves(unittest.TestCase):
    def held(self, **k):
        return track([[0, 16, 60, .6]], instrument="organ", **k)

    def test_loudness_follows_the_line(self):
        plain, x = mix(song(self.held())), mix(song(self.held(dyn=[{"at": 0, "v": 1, "ease": None}, {"at": 16, "v": 0, "ease": S}])))
        for b in (4, 8, 12):
            self.assertAlmostEqual(db(beat(x, b, b + .1)) - db(beat(plain, b, b + .1)), 40 * np.log10(1 - (b + .05) / 16), delta=2.5)

    def test_the_middle_of_a_curve_is_right_in_a_part(self):
        dyn = [{"at": 0, "v": 0, "ease": None}, {"at": 16, "v": 1, "ease": S}]
        s = sound.section(server.clean(song(self.held(dyn=dyn), loop=True, range=[8, 12])))
        v = effects.level(s, s["tracks"][0]["dyn"], sound.frames(s))
        self.assertAlmostEqual(float(v[0]), .5, 2)
        self.assertAlmostEqual(float(v[-1]), .75, 2)

    def test_pan_space_and_soft_lanes(self):
        lane = lambda a, b: [{"at": 0, "v": a, "ease": None}, {"at": 16, "v": b, "ease": S}]
        x = mix(song(self.held(auto={"pan": lane(-1, 1)})))
        self.assertLess(db(beat(x, 0, .3)[:, 1]), db(beat(x, 0, .3)[:, 0]) - 20)
        self.assertGreater(db(beat(x, 15.5, 16)[:, 1]), db(beat(x, 15.5, 16)[:, 0]) + 20)
        bright = lambda y: db(np.diff(y, axis=0)) - db(y)
        y = mix(song(self.held(auto={"soft": lane(0, 1)})))
        self.assertGreater(bright(beat(y, 1, 2)), bright(beat(y, 14, 15)) + 3)
        hit = track([[0, .5, 72, .8], [14, .5, 72, .8]], instrument="harpsichord", auto={"space": lane(0, 1)})
        z = mix(song(hit))
        self.assertGreater(db(beat(z, 15.5, 16)) - db(beat(z, 14, 14.5)), db(beat(z, 1.5, 2)) - db(beat(z, 0, .5)) + 6)

    def test_odd_points(self):
        for pts in ([{"at": 4, "v": 1}, {"at": 4, "v": 0}], [{"at": 0, "v": 0}], [{"at": 16, "v": 1.3}]):
            x = mix(song(self.held(dyn=[{**p, "ease": None} for p in pts])))
            self.assertTrue(np.isfinite(x).all())
        with self.assertRaises(Problem):
            server.clean(song(self.held(dyn=[{"at": 1, "v": 9}])))


class Files(unittest.TestCase):
    def test_wav_in_every_size(self):
        x = np.stack([np.sin(2 * np.pi * 440 * np.arange(FS) / FS) * .5, np.zeros(FS)], axis=1)
        for bits in (16, 24, 32):
            for rate in (44100, 48000, 96000):
                y = sound.at_rate(x, rate, False)
                self.assertEqual(len(y), rate)
                with AudioFile(io.BytesIO(sound.wav(y, rate, bits))) as f:
                    self.assertEqual((f.samplerate, f.num_channels, f.frames), (rate, 2, rate))
                    z = f.read(f.frames)
                self.assertAlmostEqual(np.argmax(np.abs(np.fft.rfft(z[0]))), 440, delta=1)
                self.assertAlmostEqual(float(np.abs(z[0]).max()), .5, 2)
                self.assertLess(float(np.abs(z[1]).max()), 1e-3)

    def test_loop_points(self):
        data = sound.wav(np.zeros((1000, 2)), 44100, 16, True)
        at = data.index(b"smpl") + 8
        self.assertEqual(struct.unpack("<I", data[at + 28:at + 32])[0], 1)
        self.assertEqual(struct.unpack("<II", data[at + 44:at + 52]), (0, 999))
        self.assertEqual(len(wavfile.read(io.BytesIO(data))[1]), 1000)

    def test_a_periodic_tone_loops_at_another_rate(self):
        x = np.repeat(np.sin(2 * np.pi * 100 * np.arange(FS) / FS)[:, None], 2, axis=1).astype("f4")
        y = sound.at_rate(x, 48000, True)
        self.assertEqual(len(y), 48000)
        self.assertLess(abs(y[0, 0] - 2 * y[-1, 0] + y[-2, 0]), 2e-3)

    def test_ogg_flac_mp3(self):
        x = np.repeat(np.sin(2 * np.pi * 440 * np.arange(FS * 2) / FS)[:, None], 2, axis=1).astype("f4") * .5
        for kind, magic in (("ogg", b"OggS"), ("flac", b"fLaC"), ("mp3", None)):
            data = sound.packed(x, FS, kind)
            if magic:
                self.assertEqual(data[:4], magic)
            with AudioFile(io.BytesIO(data)) as f:
                self.assertEqual(f.num_channels, 2)
                self.assertEqual(f.frames, 2 * FS) if magic else self.assertAlmostEqual(f.frames, 2 * FS, delta=4000)
                y = f.read(f.frames)[0]
            self.assertAlmostEqual(np.argmax(np.abs(np.fft.rfft(y[:2 * FS]))) / 2, 440, delta=1)

    def test_silence_after_the_last_sound_goes(self):
        x = np.zeros((FS * 10, 2), "f4")
        x[:FS] = .1
        self.assertAlmostEqual(len(sound.settled(x)) / FS, 1.5, 2)


class Midi(unittest.TestCase):
    def test_there_and_back(self):
        notes = [[0, 1.5, 60, .5], [0, .25, 64, 1], [1 / 3, 1 / 3, 60, .01], [2, 9, 0, 127 / 127], [3.0104, .1, 127, 3 / 127]]
        raw = song(track(notes, name="Ünï", volume=.8, pan=-.5), track([[4, 2, 48, .4]], name="B", instrument="slow"), sig=[6, 8], beats=18, bpm=61.5,
                   tempo={"on": True, "points": [{"at": 6, "bpm": 90, "ease": None}]}, scale="lonely", key=9)
        raw["tracks"][0]["regions"][0]["pedal"] = [[2, 4]]
        back = midi.read(midi.write(*server.score(server.clean(raw))))
        self.assertEqual((back["bpm"], back["sig"], back["changes"], back["key"]), (61.5, [6, 8], [[6, 90]], {"key": 9, "scale": "lonely"}))
        a = back["parts"][0]
        self.assertEqual((a["name"], a["volume"], a["pedal"]), ("Ünï", .8, [[2, 4]]))
        self.assertAlmostEqual(a["pan"], -.5, 1)
        for want, got in zip(sorted(notes), a["notes"]):
            self.assertAlmostEqual(want[0], got[0], 2)
            self.assertEqual((want[2], max(1, round(want[3] * 127))), (got[2], round(got[3] * 127)))

    def test_every_velocity_survives(self):
        notes = [[i, 1, 60, i / 127] for i in range(1, 128)]
        got = midi.read(midi.write(server.clean(song(track(), beats=132)), [{"name": "", "program": 0, "notes": notes, "pedal": [], "volume": 1, "pan": 0, "dyn": []}]))
        self.assertEqual([round(n[3] * 127) for n in got["parts"][0]["notes"]], list(range(1, 128)))

    def test_damaged_files_are_explained(self):
        good = midi.write(*server.score(server.clean(song(track([[0, 1, 60, .5], [1, 1, 62, .5]])))))
        for cut in range(0, len(good) - 1):
            with self.assertRaises(Problem, msg=cut):
                midi.read(good[:cut])
        rng = np.random.default_rng(5)
        for _ in range(3000):
            bad = bytearray(good)
            for i in rng.integers(14, len(good), 3):
                bad[i] = rng.integers(256)
            try:
                midi.read(bytes(bad))
            except Problem:
                pass

    def test_pedal_holds(self):
        s = server.clean(song(track([[0, 1, 60, .5]], instrument="organ")))
        s["tracks"][0]["regions"][0]["pedal"] = [[.5, 6]]
        self.assertEqual(sound.notes_of(s["tracks"][0], 16)[0][1], 6)


if __name__ == "__main__":
    unittest.main()
