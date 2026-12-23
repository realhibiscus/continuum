"""Every built-in instrument, and how each one is played.

plucked  rings and fades by itself, so it gets a pianist's touch and pedal
held     sounds for as long as the note is drawn
"""
from dataclasses import dataclass

from . import muse


@dataclass(frozen=True)
class Instrument:
    group: str
    name: str
    engine: str            # kawai, section (strings and organ), font, or muse (MuseScore plays it)
    source: str = ""       # for muse: the number MuseScore knows it by
    held: bool = False
    program: int = 0       # General MIDI number, for scores
    bright: int = 7000     # low-pass with the Soft knob at 0 and at 1, Hz
    dark: int = 1500
    wet: float = .9        # room
    dry: float = 1
    attack: float = .003
    release: float = 1.6
    drift: float = 0       # tape wobble always present, cents
    gain: float = 1
    soft_only: bool = False
    pack: str = ""         # for muse: the set in Muse Hub it comes from
    like: str = ""         # for muse: the built-in instrument heard until MuseScore has played its keys
    kind: str = ""         # where the Library shows it, if not by its group


I = Instrument
ALL = {
    "kawai": I("Piano", "Kawai Grand", "kawai", bright=13000, dark=3000),
    "soft": I("Piano", "Soft Piano", "kawai"),
    "felt": I("Piano", "Felt Piano", "kawai", bright=2600, dark=800, wet=.6, attack=.012, soft_only=True, gain=1.25),
    "distant": I("Piano", "Distant Piano", "kawai", bright=4000, dark=1100, wet=2.6, dry=.22, soft_only=True, gain=.8),
    "worn": I("Piano", "Worn Tape Piano", "kawai", bright=3400, dark=1200, drift=13, gain=1.05),
    "grand": I("Piano", "Studio Grand", "font", "grand", bright=12000, dark=2500),
    "epiano": I("Piano", "Electric Piano", "font", "electric_piano", program=4, gain=.8),
    "harpsichord": I("Piano", "Harpsichord", "font", "harpsichord", program=6, gain=.7),
    "slow": I("Strings", "Slow Strings", "section", "strings", True, 48, 5000, 1300, 1.0, attack=1.3, release=2.2),
    "tremolo": I("Strings", "Trembling Strings", "font", "tremolo_strings", True, 44, 5000, 1300, 1.0, attack=.8, release=1.8),
    "violins": I("Strings", "Violins", "section", "strings:violins", True, 48, 6000, 1500, 1.0, attack=.7, release=1.6),
    "violas": I("Strings", "Violas", "section", "strings:violas", True, 48, 5000, 1300, 1.0, attack=.7, release=1.6),
    "celli": I("Strings", "Cellos", "section", "strings:celli", True, 48, 4500, 1100, 1.0, attack=.7, release=1.6),
    "basses": I("Strings", "Basses", "section", "strings:basses", True, 48, 3500, 900, .8, attack=.6, release=1.4, gain=1.2),
    "violin": I("Strings", "Solo Violin", "font", "violin", True, 40, 6000, 1700, 1.1, attack=.18, release=.8),
    "cello": I("Strings", "Solo Cello", "font", "cello", True, 42, 5000, 1400, 1.1, attack=.18, release=.8),
    "harp": I("Strings", "Harp", "font", "harp", program=46, release=2.5),
    "guitar": I("Strings", "Nylon Guitar", "font", "nylon_guitar", program=24, release=1, gain=.7),
    "bass": I("Strings", "Upright Bass", "font", "acoustic_bass", program=32, wet=.4, release=.5),
    "organ": I("Organ", "Pipe Organ", "section", "organ", True, 19, 4500, 900, 1.1, attack=.35, release=1.6),
    "organswell": I("Organ", "Slow Organ", "section", "organ", True, 19, 3200, 600, 1.4, attack=2, release=3),
    "choir": I("Voices and winds", "Choir", "font", "choir", True, 52, 5000, 1200, 1.2, attack=.6, release=1.8),
    "voices": I("Voices and winds", "Soft Voices", "font", "voices", True, 53, 4000, 1000, 1.2, attack=.6, release=1.8),
    "horn": I("Voices and winds", "French Horns", "font", "horn", True, 60, 4000, 1000, 1.1, attack=.25, release=1),
    "flute": I("Voices and winds", "Flute", "font", "flute", True, 73, 6000, 1800, 1.1, attack=.1, release=.6),
    "clarinet": I("Voices and winds", "Clarinet", "font", "clarinet", True, 71, 5000, 1500, 1.0, attack=.12, release=.6),
    "warm": I("Pads", "Warm Pad", "font", "warm_pad", True, 89, 4000, 900, .9, attack=1.2, release=3),
    "halo": I("Pads", "Halo Pad", "font", "halo_pad", True, 94, 5000, 1100, 1.1, attack=1, release=3),
    "musicbox": I("Bells and mallets", "Music Box", "font", "music_box", program=10, bright=9000, dark=2500, release=2.5),
    "celesta": I("Bells and mallets", "Celesta", "font", "celesta", program=8, bright=9000, dark=2500, release=1.7),
    "glockenspiel": I("Bells and mallets", "Glockenspiel", "font", "glockenspiel", program=9, bright=9000, dark=2500, release=3, gain=.7),
    "vibraphone": I("Bells and mallets", "Vibraphone", "font", "vibraphone", program=11, release=1.5),
    "marimba": I("Bells and mallets", "Marimba", "font", "marimba", program=12, release=1.5),
    "kalimba": I("Bells and mallets", "Kalimba", "font", "kalimba", program=108, release=2.5),
    "tubular": I("Bells and mallets", "Church Bells", "font", "bells", program=14, release=5, gain=.8),
}


# Where to look for a sound in the Library.
TYPES = ("Piano and keys", "Strings", "Harp and guitars", "Woodwinds", "Brass", "Voices", "Bells and mallets", "Drums and percussion", "Organ", "Pads")
KIND = {"harp": "Harp and guitars", "guitar": "Harp and guitars", "choir": "Voices", "voices": "Voices", "horn": "Brass", "flute": "Woodwinds", "clarinet": "Woodwinds"}


def kind(key, i):
    return i.kind or KIND.get(key) or {"Piano": "Piano and keys"}.get(i.group, i.group)


# Muse Sounds by pack: type | group | the built-in instrument that stands in | General MIDI, 128 for a drum kit | names. An ! holds as long as the note.
SETS = """
Muse Strings | Strings | Strings | violins! | 48 | Violins 1, Violins 2
Muse Strings | Strings | Strings | violas! | 48 | Violas
Muse Strings | Strings | Strings | celli! | 48 | Cellos
Muse Strings | Strings | Strings | basses! | 48 | Contrabasses
Muse Strings | Strings | Strings | violin! | 40 | Violin 1 Solo, Violin 2 Solo
Muse Strings | Strings | Strings | violin! | 41 | Viola Solo
Muse Strings | Strings | Strings | cello! | 42 | Cello Solo
Muse Keys | Piano and keys | Piano | grand | 0 | Piano, Dream Piano
Muse Keys | Piano and keys | Piano | felt | 0 | Soft Piano, Upright Piano
Muse Keys | Piano and keys | Piano | epiano | 4 | Suitcase Piano, Wurly 200A
Muse Keys | Piano and keys | Piano | harpsichord | 6 | Harpsichord
Muse Keys | Organ | Organ | organ! | 16 | Hammond Organ
Muse Keys | Bells and mallets | Bells and mallets | celesta | 8 | Celesta
Muse Harp | Harp and guitars | Strings | harp | 46 | Harp
Muse Guitars Vol 1 | Harp and guitars | Strings | guitar | 24 | Acoustic Nylon
Muse Guitars Vol 1 | Harp and guitars | Strings | guitar | 25 | Acoustic Steel Picked, Acoustic Steel Plucked
Muse Guitars Vol 1 | Harp and guitars | Strings | guitar | 27 | Electric LP - Clean, Electric SC - Clean
Muse Guitars Vol 1 | Harp and guitars | Strings | guitar | 29 | Electric LP - Heavy, Electric LP - Lead, Electric SC - Heavy, Electric SC - Lead
Muse Guitars Vol 1 | Harp and guitars | Strings | bass | 33 | Electric Bass
Muse Woodwinds | Woodwinds | Voices and winds | flute! | 73 | Flute 1, Flute 2, Alto Flute, Bass Flute, Contrabass Flute
Muse Woodwinds | Woodwinds | Voices and winds | flute! | 72 | Piccolo
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 71 | Clarinet in Bb, Clarinet in Eb, Bass Clarinet
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 68 | Oboe
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 69 | English Horn
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 70 | Bassoon, Contrabassoon
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 64 | Soprano Saxophone
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 65 | Alto Saxophone
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 66 | Tenor Saxophone
Muse Woodwinds | Woodwinds | Voices and winds | clarinet! | 67 | Baritone Saxophone
Muse Brass | Brass | Voices and winds | horn! | 60 | French Horn, French Horns a6
Muse Brass | Brass | Voices and winds | horn! | 56 | Trumpet, Trumpets a4
Muse Brass | Brass | Voices and winds | horn! | 57 | Trombone, Trombones a3, Bass Trombone
Muse Brass | Brass | Voices and winds | horn! | 58 | Euphonium, Cimbasso, Tuba
VSL Bass Trombones | Brass | Voices and winds | horn! | 57 | Bass Trombones a9
Muse Choir | Voices | Voices and winds | choir! | 52 | Sopranos, Women, Full Choir
Muse Choir | Voices | Voices and winds | voices! | 53 | Altos, Tenors, Basses, Men
Muse Handbells | Bells and mallets | Bells and mallets | glockenspiel | 14 | Handbells, Handchimes
Muse Music Box | Bells and mallets | Bells and mallets | musicbox | 10 | Jewellery Music Box, Joana's Music Box
Muse Percussion | Bells and mallets | Bells and mallets | glockenspiel | 9 | Glockenspiel, Crotales
Muse Percussion | Bells and mallets | Bells and mallets | vibraphone | 11 | Vibraphone
Muse Percussion | Bells and mallets | Bells and mallets | marimba | 12 | Marimba
Muse Percussion | Bells and mallets | Bells and mallets | marimba | 13 | Xylophone
Muse Percussion | Bells and mallets | Bells and mallets | tubular | 14 | Tubular Bells
Muse Percussion | Drums and percussion | Bells and mallets | marimba | 47 | Timpani
Muse Percussion | Drums and percussion | Bells and mallets | marimba | 128 | GM Kit, Big Kit, Trap Kit, Drum Kit, Concert Combo
Muse Percussion | Drums and percussion | Bells and mallets | marimba | 118 | *
Muse Drumline | Drums and percussion | Bells and mallets | marimba | 118 | *
"""
FROM = {}
for line in SETS.strip().splitlines():
    pack, *rest, names = (part.strip() for part in line.split("|"))
    for name in names.split(","):
        FROM[pack, name.strip()] = rest

# The names of the first sounds Continuum could ask MuseScore for. Songs use them, so they keep working.
OLD = {"violins-muse": 92, "violas-muse": 93, "celli-muse": 94, "basses-muse": 95, "violin-muse": 103, "cello-muse": 106, "grand-muse": 167, "felt-muse": 170, "celesta-muse": 166, "harp-muse": 165,
       "guitar-muse": 13010, "flute-muse": 118, "choir-muse": 19, "voices-muse": 20, "glockenspiel-muse": 205, "vibraphone-muse": 160, "marimba-muse": 146}
NEW = {number: key for key, number in OLD.items()}
SOFTER = {"Bells and mallets": .6, "Drums and percussion": .7, "Harp and guitars": .7, "Piano and keys": .8, "Brass": .8}


def _from_muse(number, name, pack):
    """How a sound of the user's MuseScore is played. One from a set nobody has seen yet is taken for a held sound."""
    where, group, like, program = FROM.get((pack, name)) or FROM.get((pack, "*")) or (pack, "Voices and winds", "voices!", "52")
    held, like = like.endswith("!"), like.strip("!")
    name = f"Marching {name.removeprefix('Show Style ')}{' 2' * name.startswith('Show')}" if pack == "Muse Drumline" else name
    return I(group, f"Muse {name}", "muse", str(number), held, int(program), 16000, 3500, .7, gain=SOFTER.get(where, 1), pack=pack, like=like, kind=where)


def find(key):
    """The instrument with this name, or None. A sound of MuseScore is muse:<its number>."""
    key = str(key)
    if key in ALL:
        return ALL[key]
    number = OLD.get(key) or int(key[5:] if key.startswith("muse:") and key[5:].isdigit() else -1)
    there = muse.catalogue().get(number)
    return _from_muse(number, *there) if there else None


def stand_in(key):
    """What plays a sound that is not on this computer."""
    return ALL.get(str(key).removesuffix("-muse"), ALL["soft"])


def for_program(program):
    """The closest instrument to one named in a score, or None for drums when there is no kit here."""
    if program == 128:
        return next((f"muse:{n}" for n, (name, _) in muse.catalogue().items() if name == "GM Kit"), None)
    exact = {0: "soft", 1: "soft", 2: "soft", 3: "soft", 5: "epiano", 7: "harpsichord", 13: "marimba", 15: "guitar",
             41: "violin", 43: "bass", 45: "harp", 47: "bass", 49: "slow", 50: "slow", 51: "slow", 54: "voices"}
    for key, i in ALL.items():
        exact.setdefault(i.program, key)
    if program in exact:
        return exact[program]
    for last, key in ((15, "celesta"), (23, "organ"), (31, "guitar"), (39, "bass"), (55, "slow"), (63, "horn"),
                      (71, "clarinet"), (79, "flute"), (103, "warm")):
        if program <= last:
            return key
    return "guitar"


def listing():
    """Everything there is to choose from, by type, with MuseScore's sounds first."""
    muses = {NEW.get(n, f"muse:{n}"): _from_muse(n, *there) for n, there in muse.catalogue().items()}
    out = [{"id": k, "name": i.name, "group": i.group, "type": kind(k, i), "held": i.held, "muse": i.engine == "muse", "pack": i.pack} for k, i in [*muses.items(), *ALL.items()]]
    order = [*TYPES, *sorted({o["type"] for o in out} - set(TYPES))]
    return sorted(out, key=lambda o: order.index(o["type"]))
