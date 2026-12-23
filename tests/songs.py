"""Small songs for the tests."""
import numpy as np

FS = 44100


def region(notes, start=0, length=16, span=None, **more):
    return {"id": f"r{start}", "start": start, "length": length, "span": span or length, "notes": notes, **more}


def track(notes=(), name="Piano", instrument="soft", length=16, **more):
    return {"id": name, "kind": "notes", "name": name, "instrument": instrument, "file": None, "plugin": None, "effect": None, "volume": 1, "pan": 0, "mute": False, "solo": False,
            "knobs": {"soft": .3, "space": 0, "swell": 0, "tape": 0}, "eq": {"by": "off", "bands": []}, "regions": [region([list(n) for n in notes], length=length)], **more}


def song(*tracks, **more):
    return {"name": "Test", "bpm": 60, "sig": [4, 4], "beats": 16, "key": 2, "scale": "warm", "loop": False, "tracks": list(tracks), **more}


def db(x):
    return 20 * np.log10(np.sqrt(np.mean(np.square(x, dtype="f8"))) + 1e-12)


def key(instrument, **more):
    """A track as it is when one key is asked for."""
    return {**track(instrument=instrument), "bands": [], "dyn": [], "auto": {"pan": [], "space": [], "soft": []},
            "knobs": {"soft": .5, "space": .5, "swell": 0, "tape": .1, "echo": 0, "chorus": 0, "warmth": 0, "attack": 0, "release": .5}, **more}


def heard(data):
    return np.frombuffer(data, "f4").reshape(2, -1).T
