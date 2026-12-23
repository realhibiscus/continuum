"""Copies chosen instruments out of MuseScore's MS Basic.sf3 (MIT licence) into samples/font.

    python tools/extract_instruments.py "C:/Program Files/MuseScore 4/sound/MS Basic.sf3"
"""
import json
from pathlib import Path
import re
import struct
import sys

WANTED = {"grand": 0, "bright_piano": 1, "electric_piano": 4, "harpsichord": 6, "celesta": 8, "glockenspiel": 9,
          "music_box": 10, "vibraphone": 11, "marimba": 12, "bells": 14, "nylon_guitar": 24, "acoustic_bass": 32,
          "violin": 40, "cello": 42, "tremolo_strings": 44, "harp": 46, "choir": 52, "voices": 53, "horn": 60,
          "clarinet": 71, "flute": 73, "warm_pad": 89, "halo_pad": 94, "kalimba": 108}
OUT = Path(__file__).resolve().parent.parent / "samples" / "font"
LOUDNESS = 70  # which velocity layer to take

data = Path(sys.argv[1]).read_bytes()
parts = {}


def walk(p, end):
    while p + 8 <= end:
        n = struct.unpack("<I", data[p + 4:p + 8])[0]
        yield data[p:p + 4], p + 8, n
        p += 8 + n + (n & 1)


for _, p, n in walk(12, len(data)):
    for name, q, m in walk(p + 4, p + n):
        parts[name] = q, m


def table(name, form):
    q, m = parts[name]
    return list(struct.iter_unpack(form, data[q:q + m]))


presets, pbag, pgen = table(b"phdr", "<20sHHHIII"), table(b"pbag", "<HH"), table(b"pgen", "<HH")
insts, ibag, igen = table(b"inst", "<20sH"), table(b"ibag", "<HH"), table(b"igen", "<HH")
samples, smpl = table(b"shdr", "<20sIIIIIBbHH"), parts[b"smpl"][0]
signed = lambda v: v - 65536 if v > 32767 else v
seconds = lambda v: round(2 ** (signed(v) / 1200), 4)


def zones(bags, gens, first, last, link):
    common = {}
    for k in range(first, last):
        g = dict(gens[bags[k][0]:bags[k + 1][0]])
        if link in g:
            yield {**common, **g}
        elif k == first:
            common = g


def inside(g, which, value):
    r = g.get(which, 0x7F00)
    return (r & 255) <= value <= (r >> 8)


for folder, program in WANTED.items():
    found = []
    i = next(i for i, p in enumerate(presets) if p[1] == program and p[2] == 0)
    for pz in zones(pbag, pgen, presets[i][3], presets[i + 1][3], 41):
        if not inside(pz, 44, LOUDNESS):
            continue
        inst = pz[41]
        for z in zones(ibag, igen, insts[inst][1], insts[inst + 1][1], 53):
            if not inside(z, 44, LOUDNESS):
                continue
            total = lambda k, d=0: signed(z.get(k, d)) + signed(pz.get(k, 0))
            low = max(z.get(43, 0x7F00) & 255, pz.get(43, 0x7F00) & 255)
            high = min(z.get(43, 0x7F00) >> 8, pz.get(43, 0x7F00) >> 8)
            if low > high:
                continue
            s = samples[z[53]]
            name = re.sub(r"[^\w#]", "_", s[0].split(b"\0")[0].decode("latin1")) + ".ogg"
            (OUT / folder).mkdir(parents=True, exist_ok=True)
            (OUT / folder / name).write_bytes(data[smpl + s[1]:smpl + s[2]])
            root = signed(z.get(58, 65535))
            found.append({"file": name, "low": low, "high": high, "root": root if root >= 0 else s[6],
                          "cents": s[7] + total(52) + 100 * total(51), "scale": z.get(56, 100),
                          "loop": [s[3], s[4]] if z.get(54, 0) & 1 else None,
                          "pan": max(-1, min(1, total(17) / 500)), "quiet": max(0, total(48)) * .04,
                          "attack": seconds(total(34, 53536)), "hold": seconds(total(35, 53536)),
                          "decay": seconds(total(36, 53536)), "sustain": max(0, total(37)) / 10,
                          "release": seconds(total(38, 53536)), "filter": min(13500, total(8, 13500))})
    (OUT / folder / "zones.json").write_text(json.dumps(found, indent=0))
    size = sum(f.stat().st_size for f in (OUT / folder).iterdir()) / 1e6
    print(f"{folder:16} {presets[i][0].split(bytes(1))[0].decode():20} {len(found):3} zones {size:5.1f} MB",
          {k: found[len(found) // 2][k] for k in ("loop", "attack", "decay", "sustain", "release", "quiet", "filter", "pan")})
