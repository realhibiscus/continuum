"""VST3 plugins. All of them live on the program's main thread, because plugin
windows only work there; other threads ask for work and wait."""
import base64
import concurrent.futures
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading

import numpy as np
import pedalboard

from .problem import Problem

CACHE = Path(__file__).resolve().parent.parent / ".cache" / "plugins.json"
FOLDERS = [Path(os.environ.get("COMMONPROGRAMFILES", "C:/Program Files/Common Files")) / "VST3",
           Path(os.environ.get("LOCALAPPDATA", "")) / "Programs/Common/VST3"]
_jobs = queue.Queue()
_loaded = {}
_scan_lock = threading.Lock()


def on_main(work, *args):
    if threading.current_thread() is threading.main_thread():
        return work(*args)
    done = concurrent.futures.Future()
    _jobs.put((done, work, args))
    return done.result()


def serve_forever():
    while (job := _jobs.get()) is not None:
        done, work, args = job
        try:
            done.set_result(work(*args))
        except Exception as error:
            done.set_exception(error)


def stop():
    _jobs.put(None)


def _files():
    for folder in FOLDERS:
        for path in folder.rglob("*.vst3"):
            if not any(p.suffix == ".vst3" for p in path.parents):  # skip insides of bundles
                yield path


def _probe(path):
    """Looks at a plugin in a separate process, so a crashing one cannot take us down."""
    try:
        run = subprocess.run([sys.executable, "-m", "continuum.vst", str(path)], timeout=30,
                             capture_output=True, text=True, cwd=CACHE.parent.parent,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return json.loads(run.stdout.strip().splitlines()[-1])
    except (subprocess.TimeoutExpired, IndexError, ValueError):
        return []


def scan():
    """Every plugin that loads: [{path, name, kind}]. Remembers what it has seen."""
    with _scan_lock:
        known = json.loads(CACHE.read_text()) if CACHE.exists() else {}
        now = {f"{p}|{p.stat().st_mtime}": p for p in _files()}
        new = [k for k in now if k not in known]
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            for k, found in zip(new, pool.map(lambda k: _probe(now[k]), new)):
                known[k] = found
        if new:
            CACHE.parent.mkdir(exist_ok=True)
            CACHE.write_text(json.dumps(known, indent=1))
        return sorted((p for k in now for p in known[k]), key=lambda p: p["name"].lower())


def _get(choice):
    path = Path(choice["path"]).resolve()
    if not any(path.is_relative_to(f.resolve()) for f in FOLDERS if f.exists()):
        raise Problem("That plugin is not in a VST3 folder.")
    key = choice["id"]
    if key not in _loaded:
        plugin = pedalboard.VST3Plugin(str(path), plugin_name=choice["name"])
        if choice.get("state"):
            plugin.raw_state = base64.b64decode(choice["state"])
        _loaded[key] = [plugin, choice.get("state")]
    plugin, state = _loaded[key]
    if choice.get("state") and choice["state"] != state:
        plugin.raw_state = base64.b64decode(choice["state"])
        _loaded[key][1] = choice["state"]
    return plugin


def play(choice, notes, seconds, rate):
    def work():
        events = []
        for start, length, pitch, loud in notes:
            velocity = max(1, min(127, round(loud * 127)))
            events.append((bytes((0x90, pitch, velocity)), start))
            events.append((bytes((0x80, pitch, 0)), start + length))
        events.sort(key=lambda e: (e[1], e[0][0]))
        return _get(choice)(events, duration=seconds, sample_rate=rate, num_channels=2)
    return _stereo(on_main(work))


def treat(choice, x, rate, loop):
    """Runs sound through an effect. A loop goes round twice and we keep the second,
    where echoes from the end are already in place at the start."""
    def work():
        source = np.concatenate([x, x]) if loop else x
        return _get(choice)(source.T.astype("f4"), rate)
    y = _stereo(on_main(work))[-len(x):]
    return np.concatenate([np.zeros((len(x) - len(y), 2), "f4"), y])


def _stereo(x):
    x = np.nan_to_num(np.asarray(x, "f4"))
    return (np.repeat(x, 2, axis=0) if len(x) == 1 else x[:2]).T


def edit(choice):
    """Opens the plugin's own window, waits for it to close, returns its settings."""
    def work():
        plugin = _get(choice)
        plugin.show_editor()
        _loaded[choice["id"]][1] = state = base64.b64encode(plugin.raw_state).decode()
        return state
    return on_main(work)


if __name__ == "__main__":
    file, result = sys.argv[1], []
    for name in pedalboard.VST3Plugin.get_plugin_names_for_file(file):
        plugin = pedalboard.VST3Plugin(file, plugin_name=name)
        result.append({"path": file, "name": name, "kind": "instrument" if plugin.is_instrument else "effect"})
    print(json.dumps(result), flush=True)
    os._exit(0)  # some plugins hang while closing
