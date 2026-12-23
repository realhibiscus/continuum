"""The local web server behind the editor. Only this computer can reach it."""
import hashlib
import os
import shutil
import uuid
import zipfile
import io
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
import traceback
from urllib.parse import parse_qs, urlparse

from .problem import Problem
from . import ambience, compose, effects, instruments, midi, polish, sound, tempo, vst

HOME = Path(__file__).resolve().parent.parent
PAGE = Path(__file__).resolve().parent / "ui"
LOG = HOME / ".cache" / "errors.txt"
SONGS, OUT = HOME / "songs", HOME / "out"
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
# Read once, so the page and the engine are always the same version. A page newer than its engine once lost chords.
FILES = {p.name: p.read_bytes() for p in PAGE.iterdir() if p.suffix in TYPES}


def version():
    """Changes whenever a file of the program does."""
    here = Path(__file__).resolve().parent
    files = sorted([*here.glob("*.py"), *(p for p in PAGE.iterdir() if p.suffix in TYPES)])
    return hashlib.sha1(b"".join(p.name.encode() + p.read_bytes() for p in files)).hexdigest()[:12]


RUNNING = version()
REOPEN = HOME / ".cache" / "reopen.json"  # what was open when the program restarted to update itself
KEPT = HOME / ".cache" / "unsaved"        # songs with changes that were not saved yet, in case the program stops
SETTINGS = HOME / "settings.json"         # how the editor was left; the page's own storage is lost with every new port
FORMAT = 2                                # of saved songs. Songs without a number are from before it was counted
LONGEST = 15 * 60
# Not labelled as audio: download managers pounce on anything that is.
RAW = "application/x-continuum"


def _between(value, low, high, name):
    value = float(value)
    if not low <= value <= high:
        raise Problem(f"{name} must be from {low} to {high}.")
    return value


def _notes(raw):
    """Notes before 0 are kept by the page, hidden by a trimmed start; they make no sound."""
    out = []
    for b, length, pitch, loud in raw:
        b, length = _between(b, -1e5, 1e5, "Note start"), _between(length, 0, 1e5, "Note length")
        if b >= -1e-6 and length > 0:
            out.append([max(0, b), length, int(_between(pitch, 0, 127, "Pitch")), _between(loud, 0, 1, "Loudness")])
    return sorted(out)


def _pedal(given):
    return sorted([_between(a, -1e5, 1e5, "Pedal"), _between(b, -1e5, 1e5, "Pedal")] for a, b in (given or [])[:20000])


def _eq(given):
    if not isinstance(given, dict):
        return {"by": "off" if given is False else "auto", "bands": []}
    bands = []
    for kind, at, db, wide in given.get("bands", [])[:24]:
        if kind not in ("low", "bell", "high"):
            raise Problem("Unknown kind of EQ band.")
        bands.append([kind, _between(at, 20, 18000, "EQ frequency"), _between(db, -24, 15, "EQ gain"), _between(wide, .1 if kind == "bell" else 0, 5, "EQ width")])
    return {"by": given["by"] if given.get("by") in ("auto", "you", "off") else "auto", "bands": bands}


def _chord(c):
    """The page writes and reads these; the engine only plays the notes under them."""
    pitch = lambda v: None if v is None else int(_between(v, 0, 11, "Chord"))
    text = lambda v: None if v is None else str(v)[:20000]
    return {"start": float(c["start"]), "length": float(c["length"]), "root": pitch(c["root"]), "type": str(c["type"])[:12],
            "bass": pitch(c.get("bass")), "by": str(c["by"])[:12], "wrote": text(c.get("wrote")), "from": text(c.get("from"))}


def _ease(curve):
    if curve and len(curve) != 4:
        raise Problem("Unknown curve.")
    return [_between(v, 0, 1, "Curve") for v in curve] if curve else None


def _curve(given, low=0, high=1.3, name="Loudness"):
    """A track's loud and soft, or another of its lanes."""
    if len(given or []) > 5000:
        raise Problem("That curve has too many points.")
    return sorted(({"at": _between(p["at"], 0, 1e5, "Point"), "v": _between(p["v"], low, high, name), "ease": _ease(p.get("ease"))}
                   for p in given or []), key=lambda p: p["at"])


def _clip(raw, bar, beats):
    """The part between two beats that a cycle goes round, or an export is made of."""
    given = raw.get("range")
    if not given or not (raw["loop"] or raw.get("only")):
        return None
    a, b = (_between(v, 0, 1e5, "Cycle") for v in given)
    b = min(b, beats)
    return [a, b] if b - a >= .25 and (a > 0 or b < beats) else None


KNOBS = {"soft": .5, "space": .5, "swell": 0, "tape": .1, "echo": 0, "chorus": 0, "warmth": 0, "attack": 0, "release": .5}


def _tempo(given):
    points = {}
    if len((given or {}).get("points", [])) > 5000:
        raise Problem("That song has too many tempo changes.")
    for p in (given or {}).get("points", []):
        at = _between(p["at"], 0, 1e5, "Tempo change")
        if at:
            points[at] = {"at": at, "bpm": _between(p["bpm"], 20, 240, "Tempo"), "ease": _ease(p.get("ease"))}
    return {"on": bool((given or {}).get("on")), "points": [points[k] for k in sorted(points)]}


def clean(raw):
    """A song from the page, checked and cut down to what the engine expects."""
    bpm = _between(raw["bpm"], 20, 240, "Tempo")
    top, bottom = raw["sig"]
    if bottom not in (2, 4, 8, 16) or not (isinstance(top, int) and 1 <= top <= 16):
        raise Problem("Continuum does not know that time signature.")
    bar = top * 4 / bottom  # everything is counted in quarter notes
    beats, speeds = _between(raw["beats"], bar, 1e5, "Length"), _tempo(raw.get("tempo"))
    if tempo.clock({"bpm": bpm, "tempo": speeds})(beats) > LONGEST + .01:
        raise Problem("A song can be 15 minutes long at most.")
    tracks = []
    if len(raw["tracks"]) > 64:
        raise Problem("A song can hold 64 tracks.")
    ids = set()
    for t in raw["tracks"]:
        if str(t["id"]) in ids:
            raise Problem("Two tracks in this song have the same id.")
        ids.add(str(t["id"]))
        if t["kind"] not in ("notes", "ambience"):
            raise Problem("Unknown kind of track.")
        regions = []
        for r in t["regions"]:
            length = _between(r["length"], .25, 1e5, "Region length")
            regions.append({"id": str(r["id"]), "start": _between(r["start"], 0, 1e5, "Region start"), "length": length,
                            "span": max(length, _between(r["span"], 0, 1e5, "Region")), "notes": _notes(r["notes"]), "pedal": _pedal(r.get("pedal"))})
            if isinstance(r.get("chords"), list):
                regions[-1] |= {"chords": [_chord(c) for c in r["chords"][:2000]], "fills": bool(r.get("fills")), "style": str(r.get("style") or "held")[:20]}
        tracks.append({"id": str(t["id"]), "kind": t["kind"], "name": str(t["name"])[:60], "instrument": t.get("instrument"),
                       "file": t.get("file") and str(t["file"]), "plugin": t.get("plugin"), "effect": t.get("effect"),
                       "volume": _between(t["volume"], 0, 2, "Volume"), "pan": _between(t["pan"], -1, 1, "Pan"),
                       "mute": bool(t["mute"]), "solo": bool(t["solo"]), "eq": (eq := _eq(t.get("eq"))), "bands": eq["bands"] if eq["by"] != "off" else [], "regions": regions, "dyn": _curve(t.get("dyn")),
                       "auto": {k: _curve((t.get("auto") or {}).get(k), low, 1, k.title()) for k, low in (("pan", -1), ("space", 0), ("soft", 0))},
                       "knobs": {k: _between(t["knobs"].get(k, usual), 0, 1, k.title()) for k, usual in KNOBS.items()}})
    return {"name": str(raw.get("name") or "Untitled")[:80], "bpm": bpm, "tempo": speeds, "sig": [top, bottom], "bar": bar, "beats": beats,
            "key": int(_between(raw["key"], 0, 11, "Key")), "scale": str(raw["scale"]),
            "loop": bool(raw["loop"]), "clip": _clip(raw, bar, beats), "tracks": tracks,
            "fade": {k: _between(min((raw.get("fade") or {}).get(k, 0), beats), 0, beats, "Fade") for k in ("in", "out")},
            "finish": {**{k: _between((raw.get("finish") or {}).get(k, 0), 0, 1, k.title()) for k in ("glue", "warmth", "width")},
                       "level": _between((raw.get("finish") or {}).get("level", 0), -24, 12, "Level"),
                       "loud": (loud := (raw.get("finish") or {}).get("loud")) and _between(loud, -30, -8, "Loudness")}}


def filename(name):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", name).strip(" .") or "Untitled"
    return "_" + name if re.fullmatch(r"(?i)con|prn|aux|nul|com\d|lpt\d", name) else name


WRITING = threading.Lock()


def write(path, data):
    """All or nothing: the old file stays whole until the new one is safely on the disk."""
    fresh = path.with_name(f"{path.name}.{uuid.uuid4().hex[:8]}.new")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with fresh.open("wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        with WRITING:
            for again in range(6):  # a virus scanner or backup may be looking at the old file for a moment
                try:
                    fresh.replace(path)
                    break
                except PermissionError:
                    if again == 5:
                        raise
                    time.sleep(.05)
    except OSError as error:
        fresh.unlink(missing_ok=True)
        why = "the disk is full" if error.errno == 28 else "Windows did not allow it. The file may be read-only or open in another program" if isinstance(error, PermissionError) else str(error.strerror or error)
        raise Problem(f"{path.name} could not be written: {why}. What was there before is unchanged.") from None


def song_file(name):
    return SONGS / f"{filename(str(name))}.json"


def opened(name):
    """A saved song, or a clear reason why not."""
    try:
        s = json.loads(song_file(name).read_text(encoding="utf-8"))
        if not (isinstance(s, dict) and isinstance(s["tracks"], list) and s["sig"] and s["beats"] and s["bpm"]):
            raise ValueError
    except (ValueError, KeyError):
        raise Problem(f"{name} is damaged and cannot be read. The file is left as it is in the songs folder.") from None
    if s.get("format", 1) > FORMAT:
        raise Problem(f"{name} was made with a newer Continuum. Update this one to open it.")
    return s


def shelf():
    """Every saved song, newest first, with enough about it to draw a small picture."""
    out = []
    for path in sorted(SONGS.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        about = {"name": path.stem, "changed": path.stat().st_mtime}
        try:
            s = json.loads(path.read_text(encoding="utf-8"))
            out.append({**about, "seconds": tempo.clock(s)(s["beats"]), "sig": s["sig"], "beats": s["beats"],
                        "tracks": [{"kind": t["kind"], "name": t["name"], "regions": [[r["start"], r["span"]] for r in t["regions"]]}
                                   for t in s["tracks"]]})
        except (ValueError, KeyError, TypeError, OSError):
            out.append({**about, "broken": True})  # shown, so nobody thinks it is gone; the file is left alone
    return out


def kept():
    """Songs whose changes were never saved, except those open in a window right now."""
    out = []
    for path in sorted(KEPT.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        try:
            k = json.loads(path.read_text(encoding="utf-8"))
            if path.stem not in Handler.open:
                out.append({"id": path.stem, "name": k["song"]["name"], "changed": path.stat().st_mtime, "tracks": len(k["song"]["tracks"])})
        except (ValueError, KeyError, TypeError, OSError):
            continue
    return out


def kept_file(name):
    if not re.fullmatch(r"[0-9a-f-]{8,40}", str(name)):
        raise Problem("Unknown song.")
    return KEPT / f"{name}.json"


def settings():
    try:
        return json.loads(SETTINGS.read_text(encoding="utf-8")) if SETTINGS.exists() else {}
    except (ValueError, OSError):
        return {}


# ---- exports, which take a while and can be stopped

JOBS = {}


class Stopped(Exception):
    pass


def export(job, song, want):
    """Makes everything in a folder of its own first, so a stopped or failed export leaves nothing half made."""
    folder = OUT / filename(song["name"])
    rate, bits, kinds = want["rate"], want["bits"], want["kinds"]
    made = OUT / f".making-{uuid.uuid4().hex[:8]}"

    def step(text):
        if job["stop"]:
            raise Stopped
        job["say"], job["done"] = text, job["done"] + 1

    try:
        made.mkdir(parents=True)
        job["of"] = len(song["tracks"]) + 2 + len(kinds) * (1 + len(song["tracks"]) * bool(want["layers"]))
        parts = sound.layers(song, step)
        step("Putting it together")
        x = sound.master(song, parts)
        loop = song["loop"]

        def put(name, x):
            x = sound.at_rate(x, rate, loop)
            for kind in kinds:
                step(f"Writing {name}.{kind}")
                (made / f"{name}.{kind}").write_bytes(sound.wav(x, rate, bits, loop) if kind == "wav" else sound.packed(x, rate, kind, bits))

        size = len(x) if loop else len(sound.settled(x))
        tail = sound.fades(size, 0, .4) if size < len(x) else 1
        put(folder.name, x[:size] * tail)
        if want["layers"]:
            for name, part in parts.items():
                put(f"{folder.name} - {filename(name)}", part[:size] * tail)
        if want["midi"]:
            (made / f"{folder.name}.mid").write_bytes(midi.write(*score(song)))
        if job["stop"]:
            raise Stopped
        folder.mkdir(exist_ok=True)
        for f in made.iterdir():
            f.replace(folder / f.name)
        job["path"] = str(folder)
    except Stopped:
        job["error"] = "Export stopped. Nothing was written."
    except Problem as error:
        job["error"] = str(error)
    except OSError as error:
        job["error"] = f"The export could not be written: {error.strerror or error}. Is one of its files open in another program?"
    except Exception:
        note("/api/export")
        job["error"] = "Something went wrong during the export. The details are in .cache/errors.txt."
    finally:
        shutil.rmtree(made, ignore_errors=True)
        job["finished"] = True


def score(song):
    """The song as midi.write wants it."""
    song = sound.section(song)
    first, parts = song.get("first", 0), []
    for t in song["tracks"]:
        if t["kind"] != "notes" or not (notes := sound.heard({**t, "regions": [{**r, "pedal": []} for r in t["regions"]]}, song)):
            continue
        pedal = [[max(0, a - first), min(b - first, song["beats"])] for a, b in sound.pedals(t, song.get("whole", song["beats"])) if b > first and a < first + song["beats"]]
        dyn = [[b / 4, effects.along(t["dyn"], b / 4 + first)] for b in range(int(song["beats"] * 4) + 1)] if t["dyn"] else []
        dyn = [p for i, p in enumerate(dyn) if not i or abs(p[1] - dyn[i - 1][1]) > 1e-3]
        parts.append({"name": t["name"], "program": 0 if t["plugin"] else sound.known(t).program, "notes": notes, "pedal": pedal, "volume": t["volume"], "pan": t["pan"], "dyn": dyn})
    return song, parts


# ---- a song with its own recordings, to carry to another computer

def pack(song):
    f = io.BytesIO()
    with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("song.json", json.dumps(song))
        for name in {t.get("file") for t in song["tracks"]} - {None}:
            path = ambience.recordings().get(name)
            if path and path.parent == ambience.OWN:
                z.write(path, f"ambience/{path.name}")
    return f.getvalue()


def unpack(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        song = json.loads(z.read("song.json"))
        if song.get("format", 1) > FORMAT:
            raise Problem("That song was made with a newer Continuum. Update this one to open it.")
        clean(song)
        for info in z.infolist():
            path = Path(info.filename)
            if len(path.parts) == 2 and path.parts[0] == "ambience" and path.suffix.lower() in ambience.KINDS and info.file_size < 300_000_000:
                stem = filename(path.stem)
                if stem not in ambience.recordings():
                    write(ambience.OWN / (stem + path.suffix.lower()), z.read(info))
        return song
    except (zipfile.BadZipFile, KeyError, ValueError, TypeError):
        raise Problem("That is not a Continuum song.") from None


def note(where):
    LOG.parent.mkdir(exist_ok=True)
    with LOG.open("a", encoding="utf-8") as log:
        log.write(f"{time.ctime()} {where}\n{traceback.format_exc()}\n")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    watchers = 0
    open = {}  # {id of a window: how often it is connected}
    last_seen = time.monotonic()

    def log_message(self, *args):
        pass

    def reply(self, body, kind="application/json", status=200, **more):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in more.items():
            self.send_header(f"X-{name}", value)
        self.end_headers()
        self.wfile.write(body)

    def trusted(self):
        """Other websites open in the same browser must not be able to use this."""
        here = f"127.0.0.1:{self.server.server_port}"
        return (self.headers.get("Host") == here
                and self.headers.get("Origin", f"http://{here}") == f"http://{here}"
                and self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none"))

    def handle_request(self, work):
        if not self.trusted():
            self.close_connection = True
            return self.reply({"error": "Not allowed."}, status=403)
        try:
            work()
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except FileNotFoundError:
            self.reply({"error": "Not found."}, status=404)
        except Problem as error:
            self.reply({"error": str(error)}, status=400)
        except Exception:
            note(self.path)
            self.reply({"error": "Something went wrong inside Continuum. The details are in .cache/errors.txt."}, status=500)

    def do_GET(self):
        self.handle_request(self.get)

    def do_POST(self):
        self.handle_request(self.post)

    def get(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/api/alive":
            return self.alive(q.get("id", ""))
        if url.path == "/api/stem":
            x, soon = sound.quick(q["key"]) if "quick" in q else (sound.stem(q["key"]), False)
            return self.reply(sound.raw(x), RAW, Soon="1" if soon else "")
        if url.path == "/api/version":
            return self.reply({"running": RUNNING, "ready": version()})
        if url.path == "/api/reopen":
            waiting = REOPEN.read_bytes() if REOPEN.exists() else b"null"
            REOPEN.unlink(missing_ok=True)
            return self.reply(waiting)
        if url.path == "/api/instruments":
            return self.reply(instruments.listing())
        if url.path == "/api/plugins":
            return self.reply(vst.scan())
        if url.path == "/api/ambience":
            return self.reply([ambience.HISS, *ambience.recordings()])
        if url.path == "/api/songs":
            return self.reply(shelf())
        if url.path == "/api/song":
            return self.reply(opened(q["name"]))
        if url.path == "/api/pack":
            return self.reply(pack(opened(q["name"])), RAW)
        if url.path == "/api/kept":
            return self.reply(kept())
        if url.path == "/api/export":
            if q["job"] not in JOBS:
                raise Problem("That export is over.")
            return self.reply({k: v for k, v in JOBS[q["job"]].items() if k != "stop"})
        page = "index.html" if url.path == "/" else url.path[1:]
        if page not in FILES:
            raise FileNotFoundError
        body = FILES[page]
        if page == "index.html":  # "<" could end the script it is written into
            body = body.replace(b"SETTINGS = {}", b"SETTINGS = " + json.dumps(settings()).replace("<", "\\u003c").encode())
        self.reply(body, TYPES[Path(page).suffix])

    def post(self):
        size = int(self.headers.get("Content-Length", 0))
        if size > 300_000_000:
            self.close_connection = True
            raise Problem("That file is too large.")
        body = self.rfile.read(size)
        url = urlparse(self.path)
        if url.path == "/api/import":
            name = parse_qs(url.query)["name"][0]
            got = midi.read_file(name, body)
            for part in got["parts"]:
                part["instrument"] = instruments.for_program(part["program"])
            got["drums"] = any(p["instrument"] is None for p in got["parts"])
            got["parts"] = [p for p in got["parts"] if p["instrument"]]
            if not got["parts"]:
                raise Problem("There are only drums in that file, and no drum kit from Muse Hub is installed here.")
            return self.reply(got)
        if url.path == "/api/ambience":
            given = Path(parse_qs(url.query)["name"][0])
            if given.suffix.lower() not in ambience.KINDS:
                raise Problem("Use a WAV, MP3, OGG, FLAC or M4A recording.")
            stem = filename(given.stem)
            while stem in ambience.recordings() or stem == ambience.HISS:
                stem += " 2"
            ambience.OWN.mkdir(exist_ok=True)
            path = ambience.OWN / (stem + given.suffix.lower())
            path.write_bytes(body)
            try:
                with sound.AudioFile(str(path)) as f:
                    if f.frames < 3 * f.samplerate:
                        raise Problem("Use a recording of at least three seconds.")
            except Exception as error:
                path.unlink()
                raise error if isinstance(error, Problem) else Problem("Continuum could not read that recording.")
            return self.reply({"name": stem})
        if url.path == "/api/unpack":
            return self.reply(unpack(body))
        data = json.loads(body)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/api/settings":
            if not isinstance(data, dict) or len(body) > 100_000:
                raise Problem("Those settings make no sense.")
            write(SETTINGS, json.dumps({**settings(), **data}).encode())
            return self.reply({})
        if url.path == "/api/keep":  # as it is, even if it could not be played or saved
            write(kept_file(data["id"]), body)
            return self.reply({})
        if url.path == "/api/unkeep":
            kept_file(data["id"]).unlink(missing_ok=True)
            return self.reply({})
        if url.path == "/api/recover":
            return self.reply(json.loads(kept_file(data["id"]).read_text(encoding="utf-8")))
        if url.path in ("/api/rename", "/api/copy"):
            was, path = opened(data["name"]), song_file(data["to"])
            if path.exists() and filename(str(data["to"])).casefold() != filename(str(data["name"])).casefold():
                raise Problem(f"There is already a song called {path.stem}.")
            write(path, json.dumps({**was, "name": str(data["to"])[:80]}).encode())
            if url.path == "/api/rename" and path.name.casefold() != song_file(data["name"]).name.casefold():
                song_file(data["name"]).unlink()
            return self.reply({"name": path.stem})
        if url.path == "/api/stop":
            if data["job"] in JOBS:
                JOBS[data["job"]]["stop"] = True
            return self.reply({})
        if url.path == "/api/note":  # one key, as this track would play it
            t = {"id": "key", "kind": "notes", "name": "Key", "volume": 1, "pan": 0, "mute": False, "solo": False, "regions": [], **data["track"]}
            t = clean({"bpm": 60, "sig": [4, 4], "beats": 4, "key": 0, "scale": "warm", "loop": False, "tracks": [t]})["tracks"][0]
            got, borrowed, only = sound.preview(t, int(_between(data["pitch"], 0, 127, "Pitch")), _between(data["loud"], 0, 1, "Loudness"), bool(data.get("wait")), _between(data.get("bpm", 60), 20, 240, "Tempo"))
            return self.reply(got, RAW, Borrowed="1" if borrowed else "", Only="-".join(map(str, only)))
        if url.path == "/api/balance":
            return self.reply(sound.balance(clean(data["song"]), data["roles"]))
        if url.path == "/api/idea":
            if data["scale"] not in compose.SCALES:
                raise Problem("Unknown scale.")
            beats = _between(data["beats"], .25, 4000, "Length")
            return self.reply(compose.idea(data["scale"], int(data["key"]) % 12, beats, int(data["seed"]), data["sig"]))
        if url.path == "/api/remove":  # kept in songs/removed, in case it was a mistake
            path = song_file(data["name"])
            (SONGS / "removed").mkdir(exist_ok=True)
            path.replace(SONGS / "removed" / f"{path.stem} {time.strftime('%Y-%m-%d %H.%M.%S')}.json")
            return self.reply({})
        if url.path == "/api/strings":
            beats, bar = _between(data["beats"], .25, 1e5, "Length"), _between(data["bar"], .25, 32, "Bar")
            return self.reply(polish.follow(_notes(data["notes"]), beats, bar))
        if url.path == "/api/plugin":
            return self.reply({"state": vst.edit(data)})
        if url.path == "/api/update":
            # Try the new version first: if it cannot start, this one keeps running.
            tried = subprocess.run([sys.executable, "-c", "import continuum.server"], cwd=HOME, capture_output=True, timeout=60,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            if tried.returncode:
                raise Problem("The new version does not start yet, so this one stays. Your song is untouched.")
            REOPEN.parent.mkdir(parents=True, exist_ok=True)
            REOPEN.write_text(json.dumps(data), encoding="utf-8")
            self.close_connection = True
            self.reply(True)
            threading.Thread(target=restart, args=(self.server,)).start()
            return
        song = clean(data)
        if url.path == "/api/plan":
            return self.reply({"frames": sound.frames(sound.section(song)), "keys": sound.plan(song), "missing": sound.missing(song)})
        if url.path == "/api/save":
            path = song_file(song["name"])
            if path.exists() and "replace" not in q and path.stem.casefold() != filename(q.get("was", "")).casefold():
                return self.reply({"exists": path.stem})
            # As the page has it, not as the engine understood it, so nothing it knows can get lost on the way.
            write(path, json.dumps({**data, "format": FORMAT}).encode())
            return self.reply({"path": str(path), "name": path.stem})
        if url.path == "/api/export":
            kinds = [k for k in data.get("kinds", ["wav"]) if k in ("wav", "ogg", "flac", "mp3")]
            rate, bits = int(data.get("rate", 44100)), int(data.get("bits", 16))
            if rate not in (44100, 48000, 96000) or bits not in (16, 24, 32) or not (kinds or data.get("midi")):
                raise Problem("Choose at least one kind of file.")
            if "mp3" in kinds and rate > 48000:
                raise Problem("MP3 goes up to 48 kHz.")
            if (OUT / filename(song["name"])).exists() and not data.get("replace"):
                return self.reply({"exists": str(OUT / filename(song["name"]))})
            for old in [k for k, j in JOBS.items() if j["finished"]][:-5]:
                del JOBS[old]
            name = uuid.uuid4().hex
            JOBS[name] = job = {"stop": False, "say": "Starting", "done": 0, "of": 1, "finished": False}
            want = {"kinds": kinds, "rate": rate, "bits": bits, "layers": bool(data.get("layers")), "midi": bool(data.get("midi", True))}
            threading.Thread(target=export, args=(job, song, want), daemon=True).start()
            return self.reply({"job": name})
        raise FileNotFoundError

    def alive(self, who):
        """Held open by the page, so the program can close when its window does."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.close_connection = True
        Handler.watchers += 1
        Handler.open[who] = Handler.open.get(who, 0) + 1
        try:
            while True:
                self.wfile.write(b": here\n\n")
                self.wfile.flush()
                time.sleep(2)
        finally:
            Handler.watchers -= 1
            Handler.open[who] -= 1
            if not Handler.open[who]:
                del Handler.open[who]
            Handler.last_seen = time.monotonic()


def restart(server):
    port = server.server_port
    server.shutdown()
    server.server_close()
    subprocess.Popen([sys.executable, "-m", "continuum", "--again", "--port", str(port), *(["--try", str(SONGS.parent)] if SONGS.parent != HOME else [])], cwd=HOME)
    vst.stop()


def start(port=0):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def stop_when_abandoned(patience=20):
    while Handler.watchers or time.monotonic() - Handler.last_seen < patience:
        time.sleep(1)
    vst.stop()
