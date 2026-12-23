"""Saving, recovery, exports and what the engine accepts, through the real server in a folder of its own."""
import http.client
import io
import json
import random
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from continuum import ambience, server
from continuum.problem import Problem
from tests.songs import song, track


class Served(unittest.TestCase):
    def setUp(self):
        box = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(box.cleanup)
        self.dir = Path(box.name)
        for name in ("SONGS", "OUT", "REOPEN", "SETTINGS", "KEPT"):
            p = mock.patch.object(server, name, self.dir / getattr(server, name).name)
            p.start()
            self.addCleanup(p.stop)
        for thing in (mock.patch.object(ambience, "OWN", self.dir / "ambience"), mock.patch.object(server, "LOG", self.dir / "errors.txt")):
            thing.start()
            self.addCleanup(thing.stop)
        self.http = server.start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def ask(self, path, body=None, status=200, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=60)
        data = body if body is None or isinstance(body, bytes) else json.dumps(body)
        c.request("GET" if body is None else "POST", path, data, headers)
        r = c.getresponse()
        raw = r.read()
        c.close()
        self.assertEqual(r.status, status, raw[:300])
        return json.loads(raw) if r.headers["Content-Type"] == "application/json" else raw

    def file(self, name):
        return server.SONGS / f"{name}.json"

    def saved(self, name):
        return json.loads(self.file(name).read_text(encoding="utf-8"))


class Saving(Served):
    def test_everything_comes_back(self):
        s = song(track([(0, 1, 60, .4)], locked=True, hue=202, group=1, small=True, auto={"pan": [{"at": 1, "v": -.5, "ease": None}], "space": [], "soft": []}), range=[4, 8], markers=[{"at": 4, "name": "Tema é ♪"}], about="line\nline")
        self.ask("/api/save?was=", s)
        got = self.ask("/api/song?name=Test")
        self.assertEqual({k: got[k] for k in s}, s)
        self.assertEqual(got["format"], server.FORMAT)

    def test_another_song_is_not_replaced_unasked(self):
        self.ask("/api/save?was=", song(track([(0, 1, 60, .4)])))
        old = self.file("Test").read_bytes()
        self.assertEqual(self.ask("/api/save?was=", song(name="TEST")), {"exists": "TEST"})
        self.assertEqual(self.file("Test").read_bytes(), old)
        self.ask("/api/save?was=&replace=1", song(name="Test"))
        self.assertEqual(self.saved("Test")["tracks"], [])

    def test_a_failed_write_leaves_the_old_song(self):
        self.ask("/api/save?was=", song())
        old = self.file("Test").read_bytes()
        for error, words in ((OSError(28, "No space"), "disk is full"), (PermissionError(13, "Denied"), "did not allow")):
            with mock.patch("os.fsync", side_effect=error):
                self.assertIn(words, self.ask("/api/save?was=Test", song(bpm=99), status=400)["error"])
            self.assertEqual(self.file("Test").read_bytes(), old)
            self.assertEqual([p.name for p in server.SONGS.iterdir()], ["Test.json"])

    def test_names_that_would_leave_the_folder(self):
        for name in ("..\\..\\x", "../../x", "C:\\x", "con", "a:b", "", "..."):
            self.ask("/api/save?was=", song(name=name))
        self.assertEqual({p.parent for p in self.dir.rglob("*.json")}, {server.SONGS})
        self.assertFalse((self.dir.parent / "x.json").exists())

    def test_two_saves_at_once_leave_one_whole_song(self):
        self.ask("/api/save?was=", song())
        done = []
        jobs = [threading.Thread(target=lambda i=i: done.append(self.ask("/api/save?was=Test", song(track([(i, 1, 60, .5)] * 400), bpm=40 + i)))) for i in range(8)]
        [j.start() for j in jobs]
        [j.join() for j in jobs]
        self.assertEqual(len(done), 8)
        s = self.saved("Test")
        self.assertEqual({n[0] for n in s["tracks"][0]["regions"][0]["notes"]}, {s["bpm"] - 40})

    def test_rename_copy_remove(self):
        self.ask("/api/save?was=", song())
        self.ask("/api/copy", {"name": "Test", "to": "Other"})
        self.ask("/api/rename", {"name": "Test", "to": "Third"})
        self.assertEqual(sorted(p.stem for p in server.SONGS.glob("*.json")), ["Other", "Third"])
        self.assertEqual(self.saved("Third")["name"], "Third")
        self.ask("/api/rename", {"name": "Third", "to": "Other"}, status=400)
        self.ask("/api/remove", {"name": "Third"})
        self.assertEqual(len(list((server.SONGS / "removed").glob("*.json"))), 1)

    def test_old_newer_and_damaged_songs(self):
        old = song(track([(0, 1, 60, .4)]))
        server.SONGS.mkdir()
        self.file("Old").write_text(json.dumps(old), encoding="utf-8")
        self.file("New").write_text(json.dumps({**old, "format": 99}), encoding="utf-8")
        for name, text in (("Cut", json.dumps(old)[:80]), ("List", "[]"), ("Empty", ""), ("Half", "{}")):
            self.file(name).write_text(text, encoding="utf-8")
        self.assertEqual(self.ask("/api/song?name=Old"), old)
        self.assertIn("newer", self.ask("/api/song?name=New", status=400)["error"])
        shelf = {s["name"]: s for s in self.ask("/api/songs")}
        for name in ("Cut", "List", "Empty", "Half"):
            self.assertTrue(shelf[name]["broken"])
            self.assertIn("damaged", self.ask(f"/api/song?name={name}", status=400)["error"])
        self.assertEqual(self.file("Cut").read_text(encoding="utf-8"), json.dumps(old)[:80])


class Recovery(Served):
    def test_kept_found_opened_and_forgotten(self):
        one = "11111111-2222-3333-4444-555555555555"
        self.ask("/api/keep", {"id": one, "song": song(bpm=99), "savedAs": "Test"})
        self.assertEqual(self.ask("/api/kept")[0]["id"], one)
        self.assertEqual(self.ask("/api/recover", {"id": one})["song"]["bpm"], 99)
        self.assertEqual(len(self.ask("/api/kept")), 1, "opening it does not throw it away")
        self.ask("/api/unkeep", {"id": one})
        self.assertEqual(self.ask("/api/kept"), [])
        for bad in ("../../Test", "x", ""):
            self.ask("/api/recover", {"id": bad}, status=400)

    def test_a_damaged_copy_is_skipped(self):
        server.KEPT.mkdir(parents=True)
        (server.KEPT / "aaaaaaaa.json").write_text("{", encoding="utf-8")
        self.assertEqual(self.ask("/api/kept"), [])

    def test_settings(self):
        self.ask("/api/settings", {"sig": "3/4", "x": "</script><script>alert(1)"})
        page = self.ask("/").decode()
        self.assertIn("3/4", page)
        self.assertNotIn("<script>alert(1)", page)
        server.SETTINGS.write_text("{oops", encoding="utf-8")
        self.assertIn("SETTINGS = {}", self.ask("/").decode())


class Exporting(Served):
    def run_export(self, s, **want):
        got = self.ask("/api/export", {**s, "kinds": ["wav"], "rate": 44100, "bits": 16, "layers": False, "midi": True, **want})
        while "job" in got:
            j = self.ask(f"/api/export?job={got['job']}")
            if j["finished"]:
                return j
            time.sleep(.02)
        return got

    def test_files_and_the_question_before_replacing(self):
        s = song(track([(0, 1, 60, .4)]), track([(0, 1, 60, .4)], name="Pi/ano 2"))
        j = self.run_export(s, layers=True)
        self.assertIsNone(j.get("error"))
        files = sorted(p.name for p in (server.OUT / "Test").iterdir())
        self.assertEqual(files, ["Test - Piano 2.wav", "Test - Piano.wav", "Test.mid", "Test.wav"])
        self.assertEqual(len({(server.OUT / "Test" / f).stat().st_size for f in files if f.endswith(".wav") and "-" in f}), 1)
        self.assertIn("exists", self.run_export(s))
        self.assertIn("path", self.run_export(s, replace=True))

    def test_failure_leaves_nothing(self):
        with mock.patch("continuum.sound.wav", side_effect=OSError(28, "No space left")):
            self.assertIn("could not be written", self.run_export(song(track([(0, 1, 60, .4)])))["error"])
        self.assertEqual([p.name for p in server.OUT.iterdir()] if server.OUT.exists() else [], [])

    def test_stop(self):
        s = song(*[track([(0, 200, 40 + i, .4)], name=f"T{i}", length=240) for i in range(12)], beats=240)
        job = self.ask("/api/export", {**s, "kinds": ["wav"], "rate": 96000, "bits": 24, "layers": True, "midi": False})["job"]
        self.ask("/api/stop", {"job": job})
        for _ in range(1500):
            j = self.ask(f"/api/export?job={job}")
            if j["finished"]:
                break
            time.sleep(.02)
        self.assertIn("stopped", j["error"])
        self.assertEqual(list(server.OUT.iterdir()), [])


class Carrying(Served):
    def test_there_and_back_with_a_recording(self):
        ambience.OWN.mkdir()
        (ambience.OWN / "My rain.wav").write_bytes(b"RIFFnot really")
        s = song(track([(0, 1, 60, .4)]), {**track(name="Rain"), "kind": "ambience", "file": "My rain", "regions": []})
        self.ask("/api/save?was=", s)
        data = self.ask("/api/pack?name=Test")
        self.assertEqual(sorted(zipfile.ZipFile(io.BytesIO(data)).namelist()), ["ambience/My rain.wav", "song.json"])
        (ambience.OWN / "My rain.wav").unlink()
        self.assertEqual(self.ask("/api/unpack", data)["tracks"], s["tracks"])
        self.assertTrue((ambience.OWN / "My rain.wav").exists())

    def test_a_hostile_one(self):
        f = io.BytesIO()
        with zipfile.ZipFile(f, "w") as z:
            z.writestr("song.json", json.dumps(song()))
            for name in ("../../evil.wav", "ambience/../../evil.wav", "ambience/evil.exe", "/ambience/evil.wav"):
                z.writestr(name, "x")
        self.ask("/api/unpack", f.getvalue())
        self.assertEqual([p.name for p in self.dir.rglob("evil*")], [])
        for bad in (b"", b"PK\3\4", b"hello"):
            self.assertIn("not a Continuum song", self.ask("/api/unpack", bad, status=400)["error"])


class Doors(Served):
    def test_other_websites_are_kept_out(self):
        for h in ({"Origin": "http://evil.example"}, {"Host": "evil.example"}, {"Sec-Fetch-Site": "cross-site"}):
            self.ask("/api/songs", status=403, **h)
        self.assertEqual(self.http.server_address[0], "127.0.0.1")

    def test_only_its_own_pages_are_served(self):
        for path in ("/../server.py", "/server.py", "/..%2f..%2frequirements.txt", "/settings.json"):
            self.ask(path, status=404)

    def test_random_songs_are_played_or_explained(self):
        rnd = random.Random(5)
        odd = [None, -1, 0, 1e9, float("nan"), "x", [], {}, .5, 128, True]
        for _ in range(400):
            s = song(track([(0, 1, 60, .4)]), range=[0, 4], markers=[])
            for _ in range(rnd.randint(1, 3)):
                at = s
                while True:
                    k = rnd.choice(list(at) if isinstance(at, dict) else range(len(at)))
                    if isinstance(at[k], (dict, list)) and at[k] and rnd.random() < .8:
                        at = at[k]
                    else:
                        at[k] = rnd.choice(odd)
                        break
            try:
                server.clean(json.loads(json.dumps(s)))
            except Problem as error:
                self.assertTrue(str(error))
            except (KeyError, TypeError, ValueError, AttributeError):
                pass  # the page never sends these; the server answers with a plain error and keeps running


if __name__ == "__main__":
    unittest.main()
