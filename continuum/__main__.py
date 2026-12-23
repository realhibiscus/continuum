import argparse
import os
from pathlib import Path
import subprocess
import threading
import webbrowser

from . import server, sound, vst


def open_window(url):
    for root in ("PROGRAMFILES(X86)", "PROGRAMFILES"):
        edge = Path(os.environ.get(root, "")) / "Microsoft/Edge/Application/msedge.exe"
        if edge.exists():
            subprocess.Popen([edge, f"--app={url}", "--window-size=1360,860"])
            return
    webbrowser.open(url)


def main():
    p = argparse.ArgumentParser(prog="continuum", description="A simple piano roll that makes soft music.")
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--no-window", action="store_true", help="only run the server")
    p.add_argument("--again", action="store_true", help="started by the Update button; the window is already open")
    p.add_argument("--try", dest="apart", nargs="?", const=server.HOME / ".cache" / "try", type=Path, metavar="FOLDER", help="keep songs, settings and exports in another folder, for testing")
    a = p.parse_args()
    if a.apart:
        server.SONGS, server.OUT = a.apart / "songs", a.apart / "out"
        for name in ("REOPEN", "SETTINGS", "KEPT"):
            setattr(server, name, a.apart / getattr(server, name).name)
    url = f"http://127.0.0.1:{server.start(a.port).server_port}/"
    print("Continuum is running at", url, flush=True)
    threading.Thread(target=sound.kawai, daemon=True).start()  # have the piano ready
    if not a.no_window:
        if not a.again:
            open_window(url)
        threading.Thread(target=server.stop_when_abandoned, daemon=True).start()
    vst.serve_forever()  # the main thread belongs to the plugins


main()
